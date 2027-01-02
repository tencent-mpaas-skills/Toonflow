#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
腾讯云 TokenHub（product/1823）文档下载工具
=============================================

从 https://cloud.tencent.com/document/product/1823 的侧边栏目录树中，
定位"调用指南"节点（id=130077），下载其下所有文档的 Markdown 内容，
按目录层级保存到 tools/actions/ 目录。

实现要点：
- 解析页面 __staticRouterHydrationData 中的 sidebar.catalogue 目录树
- 提取 SSR 数据中的正文 HTML（article -> content -> body）
- 使用 markdownify 将 HTML 转为 Markdown
- 用 .manifest.json 记录各文档正文的 SHA-256，据此判断平台侧是否更新：
  内容变化时覆盖写盘，未变化则不写盘（保留 mtime，避免无意义的 git diff）

用法:
  python download_tokenhub_docs.py              # 同步（仅内容变化的文件才写盘）
  python download_tokenhub_docs.py --list       # 仅列出所有文档，不下载
  python download_tokenhub_docs.py --force      # 无论内容是否变化都重新写盘
                                                # （用于恢复被本地改动的文件）
  python download_tokenhub_docs.py -o <DIR>     # 指定输出目录
  python download_tokenhub_docs.py --delay 2    # 调整请求间隔（秒）

说明：
  判断是否变化需要拿到正文，因此每次运行都会请求全部文档（默认间隔 1s）。
  .manifest.json 是工具元数据，文件名以点开头，不会被打包进分发包。

依赖:
  pip install requests markdownify
"""

import os
import sys
import re
import json
import time
import hashlib

try:
    import requests
except ImportError:
    print("错误: 请先安装 requests: pip install requests", file=sys.stderr)
    sys.exit(1)

try:
    from markdownify import markdownify as html_to_md
except ImportError:
    print("错误: 请先安装 markdownify: pip install markdownify", file=sys.stderr)
    sys.exit(1)


# =============================================================================
# 配置
# =============================================================================

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
# 输出目录：脚本同级的 actions/（tools/actions/）
DEFAULT_OUTPUT_DIR = os.path.join(SCRIPT_DIR, "actions")

PRODUCT_ID = "1823"
GUIDE_ID = "130077"
GUIDE_TITLE = "调用指南"
BASE_URL = f"https://cloud.tencent.com/document/product/{PRODUCT_ID}"

# 请求间隔（秒），避免被限流
DEFAULT_DELAY = 1.0

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    "Accept-Encoding": "gzip, deflate, br",
}


# =============================================================================
# 提取侧边栏目录树
# =============================================================================

def extract_hydration_data(html):
    """从 HTML 中提取 __staticRouterHydrationData 并解析为 Python 对象。"""
    start_marker = 'JSON.parse("'
    idx = html.find(start_marker)
    if idx == -1:
        raise ValueError("未找到页面数据 (JSON.parse)")

    start = idx + len(start_marker)

    # 手动遍历找到匹配的 "); —— 不能用正则 (.*?)";
    # 因为 JSON 内容中可能包含 \"); 导致非贪婪正则提前截断。
    pos = start
    while pos < len(html):
        if html[pos] == '\\':
            pos += 2       # 跳过转义字符（如 \"、\\、\n 等）
        elif (html[pos] == '"'
              and pos + 1 < len(html) and html[pos + 1] == ')'
              and pos + 2 < len(html) and html[pos + 2] == ';'):
            break          # 找到真正的闭合 ");
        else:
            pos += 1
    else:
        raise ValueError("未找到 JSON.parse 的闭合 \");")

    raw = html[start:pos]

    # Step 1: 解码 unicode escape 序列
    encoded = raw.encode("utf-8")
    unescaped = encoded.decode("unicode_escape")

    # Step 2: 修复可能的 double-encoding（latin1 -> utf-8）
    try:
        fixed = unescaped.encode("latin1").decode("utf-8")
    except (UnicodeDecodeError, UnicodeEncodeError):
        fixed = unescaped

    return json.loads(fixed)


def fetch_catalogue_tree():
    """从 TokenHub 文档首页提取侧边栏目录树。"""
    resp = requests.get(BASE_URL, headers=HEADERS, timeout=30)
    resp.raise_for_status()
    obj = extract_hydration_data(resp.text)
    sidebar = obj["loaderData"]["product"]["data"]["sidebar"]
    catalogue = sidebar.get("catalogue", {})
    return catalogue


# =============================================================================
# 定位"调用指南"节点并展平所有文档
# =============================================================================

def find_guide_node(tree_list):
    """在目录树顶层 list 中查找"调用指南"节点。"""
    for node in tree_list:
        if str(node.get("id", "")) == GUIDE_ID:
            return node
    # 兜底：按标题匹配
    for node in tree_list:
        if node.get("title", "") == GUIDE_TITLE:
            return node
    return None


def flatten_pages(node, path_parts=None):
    """
    递归展平目录树，只产出 page 类型的文档条目。

    Yields:
        dict: {"title": str, "link": str, "id": str, "dir_path": [str]}
    """
    if path_parts is None:
        path_parts = []

    if not isinstance(node, dict):
        return

    title = node.get("title", "")
    link = node.get("link", "")
    item_type = node.get("type", "")
    doc_id = str(node.get("id", ""))
    children = node.get("children", [])

    if item_type == "page" and link:
        yield {
            "id": doc_id,
            "title": title,
            "link": link,
            "dir_path": list(path_parts),
        }

    for child in children:
        child_path = path_parts + [title] if title else path_parts
        yield from flatten_pages(child, child_path)


# =============================================================================
# 下载单个文档的 Markdown 内容
# =============================================================================

def fetch_document_markdown(url):
    """
    从腾讯云文档页面提取正文并转为 Markdown。

    原理：
        腾讯云文档使用 SSR，正文数据嵌入在 HTML 的
        window.__staticRouterHydrationData = JSON.parse("...") 中，
        JSON 路径为：
          loaderData -> product-article -> data -> article -> content -> body (HTML)

    返回:
        (title: str, markdown: str)
    """
    resp = requests.get(url, headers=HEADERS, timeout=30)
    resp.raise_for_status()
    obj = extract_hydration_data(resp.text)

    pa_data = obj["loaderData"]["product-article"].get("data")
    if pa_data is None:
        raise ValueError("product-article.data 为空（可能是目录索引页）")

    article = pa_data.get("article", {})
    content = article.get("content", {})
    title = content.get("title", "")
    body_html = content.get("body", "")

    if not body_html:
        raise ValueError("文档 body 为空")

    # HTML 转 Markdown
    markdown = html_to_md(
        body_html,
        heading_style="ATX",
        strip=["img", "script", "style"],
    )

    # 清理多余空行
    markdown = re.sub(r"\n{3,}", "\n\n", markdown)

    # 添加标题
    if title:
        markdown = f"# {title}\n\n{markdown}"

    return title, markdown


# =============================================================================
# 工具函数
# =============================================================================

def safe_filename(title):
    """将标题转为安全的文件名，移除不安全的字符。"""
    safe = re.sub(r'[\\/:*?"<>|]', "-", title)
    safe = safe.strip().strip(".")
    if not safe:
        safe = "untitled"
    return safe


# =============================================================================
# Manifest：记录已下载文档的内容哈希
# =============================================================================
#
# 存在意义：
#     仅凭"文件是否存在"无法判断云端文档有没有更新——平台修订文档后，本地文件
#     依然在，旧逻辑会直接跳过，导致本地长期停留在旧版本。因此改为记录正文哈希，
#     每次运行都重新拉取并与哈希比对，从而既能发现更新，又只在内容真的变化时才
#     写盘（不改动未变化文件的 mtime，避免产生无意义的 git diff）。
#
# 代价：
#     判断是否变化必须拿到内容，因此每次运行仍会请求全部文档。若平台支持且日后
#     需要省流量，可改用 If-None-Match / If-Modified-Since 做条件请求。
#
# 该文件是工具元数据：文件名以点开头，便于打包时排除。

MANIFEST_FILENAME = ".manifest.json"


def manifest_path(output_dir):
    return os.path.join(output_dir, MANIFEST_FILENAME)


def content_hash(text):
    """计算正文的 SHA-256，用于判断云端文档是否发生变化。"""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def load_manifest(output_dir):
    """
    读取已有的 manifest。

    缺失或损坏时返回空字典并按全新下载处理——manifest 只是加速与比对用的缓存，
    不应阻断下载。
    """
    path = manifest_path(output_dir)
    if not os.path.exists(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            return data
        print(f"  !! manifest 格式异常，将按全新下载处理: {path}", file=sys.stderr)
    except (ValueError, OSError) as e:
        print(f"  !! manifest 读取失败，将按全新下载处理: {e}", file=sys.stderr)
    return {}


def save_manifest(output_dir, manifest):
    """写回 manifest。写入失败不影响已下载的文档，仅提示。"""
    path = manifest_path(output_dir)
    try:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2, sort_keys=True)
            f.write("\n")
    except OSError as e:
        print(f"  !! manifest 写入失败（已下载的文档不受影响）: {e}", file=sys.stderr)


def parse_args(argv):
    """
    解析命令行参数。

    刻意不用 argparse：本脚本参数极少，且要保持与既有调用方式兼容。
    """
    args = {
        "list_only": "--list" in argv,
        "force": "--force" in argv,
        "output_dir": DEFAULT_OUTPUT_DIR,
        "delay": DEFAULT_DELAY,
    }

    for flag, key, cast in (("-o", "output_dir", str), ("--output", "output_dir", str),
                            ("--delay", "delay", float)):
        if flag in argv:
            idx = argv.index(flag)
            if idx + 1 >= len(argv):
                print(f"错误: {flag} 需要一个参数值", file=sys.stderr)
                sys.exit(2)
            try:
                args[key] = cast(argv[idx + 1])
            except ValueError:
                print(f"错误: {flag} 的值无效: {argv[idx + 1]}", file=sys.stderr)
                sys.exit(2)

    args["output_dir"] = os.path.abspath(os.path.expanduser(args["output_dir"]))
    if args["delay"] < 0:
        print("错误: --delay 不能为负数", file=sys.stderr)
        sys.exit(2)
    return args


# =============================================================================
# 主逻辑
# =============================================================================

def main():
    args = parse_args(sys.argv[1:])
    output_dir = args["output_dir"]
    delay = args["delay"]
    force = args["force"]

    print("=" * 60)
    print("  腾讯云 TokenHub 文档下载工具（调用指南）")
    print(f"  来源: {BASE_URL}")
    print(f"  节点: {GUIDE_TITLE} (id={GUIDE_ID})")
    print(f"  输出: {output_dir}/")
    print("=" * 60)
    print()

    # ── 第一步：获取目录树并定位"调用指南" ──
    print("[1/2] 获取文档目录树 ...")
    try:
        catalogue = fetch_catalogue_tree()
    except Exception as e:
        print(f"  !! 获取目录树失败: {e}", file=sys.stderr)
        sys.exit(1)

    tree_list = catalogue.get("list", [])
    guide = find_guide_node(tree_list)
    if guide is None:
        print("  !! 未找到'调用指南'节点", file=sys.stderr)
        sys.exit(1)

    # 从"调用指南"的子节点开始展平，不把"调用指南"本身加入路径
    entries = []
    for child in guide.get("children", []):
        entries.extend(flatten_pages(child))
    print(f"      发现 {len(entries)} 个文档")
    print()

    # ── 列表模式 ──
    if args["list_only"]:
        for entry in entries:
            full_path = "/".join(entry["dir_path"] + [entry["title"]])
            print(f"- {full_path}")
            print(f"  https://cloud.tencent.com{entry['link']}")
        return

    # ── 第二步：下载文档 ──
    print(f"[2/2] 开始下载文档 (间隔 {delay}s) ...")
    print("      " + ("--force 模式：强制重新下载所有文件" if force
                      else "增量模式：已存在的文件自动跳过"))

    os.makedirs(output_dir, exist_ok=True)

    manifest = load_manifest(output_dir)

    created = 0    # 首次下载（manifest 无记录）
    updated = 0    # 云端有更新，已覆盖写盘
    unchanged = 0  # 内容未变，未写盘
    rewritten = 0  # --force 下内容虽未变但仍重写
    indexes = []   # 目录索引页：无正文，属预期情况而非失败
    diverged = []  # 本地与云端不一致（本地有改动），未覆盖
    failed = []

    for i, entry in enumerate(entries, 1):
        # 按目录层级组织输出路径
        if entry["dir_path"]:
            dir_path = os.path.join(
                output_dir, *[safe_filename(p) for p in entry["dir_path"]]
            )
        else:
            dir_path = output_dir

        filename = safe_filename(entry["title"]) + ".md"
        filepath = os.path.join(dir_path, filename)
        url = "https://cloud.tencent.com" + entry["link"]

        print(f"[{i:>3}/{len(entries)}] {entry['title']}")

        # manifest 的键用相对路径（统一为正斜杠），便于跨系统复用
        rel = os.path.relpath(filepath, output_dir)
        rel_key = rel.replace(os.sep, "/")

        # 注意：这里不再"已存在就跳过"。判断云端是否更新必须拿到正文，因此总是
        # 请求，再按内容哈希决定是否落盘。
        try:
            _, markdown = fetch_document_markdown(url)

            digest = content_hash(markdown)
            prev = manifest.get(rel_key)
            changed = prev is None or prev.get("hash") != digest

            if not force and not changed:
                # 云端没变，但本地文件可能被人改过（或已损坏）。这里只提示、不覆盖：
                # 本地若是有价值的修正就应当保留，需要还原时用 --force。
                if os.path.exists(filepath):
                    try:
                        with open(filepath, "r", encoding="utf-8") as f:
                            local_hash = content_hash(f.read())
                    except OSError:
                        local_hash = None
                    if local_hash is not None and local_hash != digest:
                        print("          -> 内容与云端不一致（本地有改动），未覆盖"
                              "；需还原请加 --force")
                        diverged.append(rel)
                        unchanged += 1
                        if i < len(entries):
                            time.sleep(delay)
                        continue
                print("          -> 内容未变化，跳过写盘")
                unchanged += 1
                manifest[rel_key] = prev  # 原样保留，维持键序稳定
                if i < len(entries):
                    time.sleep(delay)
                continue

            os.makedirs(dir_path, exist_ok=True)
            with open(filepath, "w", encoding="utf-8") as f:
                f.write(markdown)

            manifest[rel_key] = {"hash": digest, "title": entry["title"]}
            if changed:
                if prev is None:
                    created += 1
                    print(f"          -> {rel} ({len(markdown)} 字符) [新建]")
                else:
                    updated += 1
                    print(f"          -> {rel} ({len(markdown)} 字符) [已更新]")
            else:
                rewritten += 1
                print(f"          -> {rel} ({len(markdown)} 字符) [强制重写]")

        except ValueError as e:
            # 目录索引页没有正文，是预期情况，不计入失败
            msg = str(e)
            if "目录索引页" in msg or "body 为空" in msg:
                print("          -> 目录索引页（无正文），跳过")
                indexes.append(entry["title"])
            else:
                print(f"          !! 失败: {msg}")
                failed.append((entry["title"], url, msg))

        except Exception as e:
            print(f"          !! 失败: {e}")
            failed.append((entry["title"], url, str(e)))

        if i < len(entries):
            time.sleep(delay)

    # 仅在无失败时写回 manifest：失败的条目保留旧记录，下次运行仍会重试并比对
    if not failed:
        save_manifest(output_dir, manifest)
    else:
        print("  !! 存在失败项，本次不更新 manifest（保留旧记录以便下次重试）")

    print()
    print("=" * 60)
    print("  完成！")
    print(f"    新建: {created} 个")
    print(f"    更新: {updated} 个")
    if rewritten:
        print(f"    强制重写: {rewritten} 个")
    print(f"    未变化: {unchanged} 个")
    if indexes:
        print(f"    目录索引页: {len(indexes)} 个（无正文，正常）")
    if diverged:
        print(f"    本地有改动: {len(diverged)} 个（已保留，未覆盖）")
    if failed:
        print(f"    失败: {len(failed)} 个")
    print(f"    文档目录: {output_dir}/")
    print("=" * 60)

    if failed:
        print(f"\n  失败列表 ({len(failed)}):")
        for name, _, err in failed:
            print(f"    - {name}: {err}")

    print()
    # 有真实失败时返回非零，便于脚本化调用判断
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
