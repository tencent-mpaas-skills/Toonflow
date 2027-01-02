# MAGI 生视频调用指南

## 概述

MAGI v2 是一款多模态视频生成模型，支持**文生视频、参考图生视频、参考视频生视频、参考音频生视频**，可在同一次任务中组合文本提示词与参考图片、参考视频、参考音频，生成带音频的视频。本文介绍如何通过 TokenHub 调用 MAGI v2 模型：`magi-video-v2`。

### 模型列表

|  |  |  |  |  |  |
| --- | --- | --- | --- | --- | --- |
| 模型名称 | model 参数值 | 支持能力 | 视频时长 | 清晰度 | 画面宽高比 |
| MAGI-Video-v2 | `magi-video-v2` | 文生视频 / 参考图 / 参考视频 / 参考音频（多模态组合） | 正整数秒 | 1080p | 自定义 `宽:高` |

## 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

在[控制台-在线推理-视觉模型](https://console.cloud.tencent.com/tokenhub/inference?regionId=1&serviceType=VISION) 处开启对应模型的后付费。

**说明：**

下文所有示例中的 YOUR\_API\_KEY 均需替换为您自己的 API Key，鉴权方式为请求头 Authorization: Bearer YOUR\_API\_KEY。

## 调用流程

视频生成为耗时任务，接口采用**异步调用**模式，统一分两步：

1. **提交任务**：调用生成接口，成功返回 `id`（任务 ID）。

2. **轮询结果**：携带任务 ID 调用查询接口，直至 `status = succeeded`，从 `output.videoUrl` 获取视频地址。

## 创建生成任务

### 1. 接口描述

提交一次视频生成任务。请求体采用 `parts` 数组承载多模态输入：必须包含且仅包含一条非空文本，其余为参考图片 / 参考视频 / 参考音频。

**接口：**

国内站广州：`POST https://tokenhub.tencentmaas.com/v1/wand/magi-video/generation`

国内站新加坡：`POST https://tokenhub-intl.tencentmaas.com/v1/wand/magi-video/generation`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 模型版本。取值：`magi-video-v2`。 |
| parts | 是 | array | 多模态输入数组，1 ~ 21 项。必须包含且仅包含一条非空 `text`，其余为参考媒体。 |
| duration | 是 | integer | 输出视频时长，单位秒，正整数。支持 4 ~ 30 秒。 |
| aspectRatio | 是 | string | 画面宽高比，格式 `宽:高`，两侧各 1 ~ 5 位数字且不含前导零，例如 `16:9`、`9:16`、`1:1`。 |
| resolution | 否 | string | 清晰度。当前仅支持 `1080p`，省略时默认 `1080p`。 |
| enhancePrompt | 否 | boolean | 是否开启提示词增强。`true` 开启，`false` 关闭；不传时使用模型默认配置。 |
| generateAudio | 否 | boolean | 是否生成音频，默认 `true`。为 `false` 时仍可传入参考音频。 |
| seed | 否 | integer | 随机种子。不传或传 `-1` 表示随机；传 `0 ~ 4294967295` 表示固定种子。 |

**parts 数组元素：**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| type | 是 | string | 素材类型。枚举：`text`（文本）/ `reference_image`（参考图）/ `reference_video`（参考视频）/ `reference_audio`（参考音频）。 |
| text | 条件必选 | string | 文本提示词，`type=text` 时必填；单条 ≤ 15000 字符。整个 `parts` 中有且仅有一条非空文本。 |
| image | 条件必选 | object | 参考图对象，`type=reference_image` 时必填。结构：`{"url":"..."}`。 |
| video | 条件必选 | object | 参考视频对象，`type=reference_video` 时必填。结构同上。 |
| audio | 条件必选 | object | 参考音频对象，`type=reference_audio` 时必填。结构同上。 |

**媒体引用说明：**

|  |  |  |
| --- | --- | --- |
| 参数名 | 类型 | 描述 |
| url | string | 公网 HTTPS 下载地址（≤ 8192 字符），需公网可直接访问，不能依赖 Cookie 或额外请求头。 |

**说明：**

参考素材使用公网 HTTPS URL 传入。

`parts` 中媒体按数组顺序保留，参考图最多 10 张、参考视频最多 5 段、参考音频最多 5 段。

当前仅支持 `reference_image` / `reference_video` / `reference_audio` 参考素材，暂不支持首帧 / 尾帧参数。

### 3. 请求示例

```
# 提交生成任务

curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/magi-video/generation' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "magi-video-v2",

"parts": [

{

"type": "text",

"text": "参考图中的人物在温暖阳光下的海边漫步，沿用参考视频的运镜节奏，配乐贴合参考音频，写实电影质感。"

},

{

"type": "reference_image",

"image": {

"url": "https://example.com/reference.png"

}

},

{

"type": "reference_video",

"video": {

"url": "https://example.com/motion.mp4"

}

},

{

"type": "reference_audio",

"audio": {

"url": "https://example.com/bgm.mp3"

}

}

],

"duration": 10,

"aspectRatio": "16:9",

"resolution": "1080p",

"generateAudio": true

}'

﻿

# 查询任务结果

curl -X GET 'https://tokenhub.tencentmaas.com/v1/wand/magi-video/tasks/YOUR_TASK_ID' \\

-H 'Authorization: Bearer YOUR_API_KEY'
```

**说明：**

示例为文本 + 参考图 + 参考视频 + 参考音频的完整组合；`parts` 只保留 `text` 一项即为文生视频，参考图 / 参考视频 / 参考音频可按需删减、任意组合。

查询命令中的 `YOUR_TASK_ID` 替换为提交任务返回的 `id`。

### 4. 输出参数

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| id | string | 任务 ID，用于后续轮询查询。 |
| request\_id | string | 请求 ID，由系统生成，用于问题追踪与排查。 |

### 5. 响应示例

```
{

"id": "987654321",

"request_id": "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4"

}
```

### 6. 状态码

提交成功后返回任务 ID，生成阶段状态通过查询接口获取：

|  |  |  |
| --- | --- | --- |
| status | 含义 | 处理建议 |
| queued | 排队中 | 继续轮询。 |
| processing | 生成 / 审核中 | 继续轮询。 |
| succeeded | 生成成功 | 从 `output.videoUrl` 获取视频地址。 |
| failed | 生成或审核失败 | 查看 `error.code` / `error.message`，修改后重新提交。 |
| canceled | 任务已取消 | 需重新发起。 |

## 查询任务结果

### 1. 接口描述

携带提交任务返回的 `id` 轮询任务状态与结果。

**接口：**

国内站广州：`GET https://tokenhub.tencentmaas.com/v1/wand/magi-video/tasks/{task_id}`

国内站新加坡：`GET https://tokenhub-intl.tencentmaas.com/v1/wand/magi-video/tasks/{task_id}`

**说明：**

路径中的 `{task_id}` 即提交任务时返回的 `id`。视频生成通常需要数分钟，建议每 5 ~ 10 秒轮询一次。

查询须与提交使用同一接入地域的网关和 API Key。

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| task\_id | 是 | string | 任务 ID（路径参数），即提交任务时返回的 `id`。 |

### 3. 请求示例

```
# 查询任务结果

curl -X GET 'https://tokenhub.tencentmaas.com/v1/wand/magi-video/tasks/YOUR_TASK_ID' \\

-H 'Authorization: Bearer YOUR_API_KEY'
```

### 4. 输出参数

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| id | string | 任务 ID。 |
| status | string | 任务状态：`queued` / `processing` / `succeeded` / `failed` / `canceled`。 |
| output | object / null | 生成成功时的结果对象，其它状态为 `null`。 |
| output.videoUrl | string / null | 视频下载地址。 |
| output.urlExpiresAt | string / null | 视频地址过期时间，RFC 3339 UTC。 |
| error | object / null | 失败信息，`status=failed` 时有值，否则为 `null`。 |
| error.code | string | 失败错误码。 |
| error.message | string | 失败原因描述。 |
| createdAt | string | 任务创建时间，RFC 3339 UTC。 |
| request\_id | string | 平台请求 ID，用于问题追踪。 |
| tokenhub\_usage | object | 用量信息。 |
| tokenhub\_usage.total\_tokens | integer | 本次任务消耗的 token 数，用于计费 / 对账。 |

**说明：**

`output.videoUrl` 为临时地址，有效期约 60 分钟；下载不需要 API Key。地址过期后重新调用查询接口可获取新的下载地址。

### 5. 响应示例

**生成成功：**

```
{

"id": "987654321",

"status": "succeeded",

"output": {

"videoUrl": "https://files.example.com/video.mp4?signature=example",

"urlExpiresAt": "2026-11-02T03:00:00.000Z"

},

"error": null,

"createdAt": "2026-11-02T01:55:00.000Z",

"request_id": "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",

"tokenhub_usage": {

"total_tokens": 250000

}

}
```

**生成失败：**

```
{

"id": "987654321",

"status": "failed",

"output": null,

"error": {

"code": "content_policy_violation",

"message": "Input or output did not pass moderation."

},

"createdAt": "2026-11-02T01:55:00.000Z",

"request_id": "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4"

}
```

### 6. 状态码

|  |  |  |
| --- | --- | --- |
| status | 含义 | 处理建议 |
| queued | 排队中 | 继续轮询。 |
| processing | 准备、生成或审核中 | 继续轮询。 |
| succeeded | 生成完成 | 检查 `output.videoUrl` 并下载视频。 |
| failed | 生成或审核失败 | 停止轮询，查看 `error`。 |
| canceled | 任务已取消 | 停止轮询，需重新发起。 |

## 附录

### 统一错误码

|  |  |  |  |
| --- | --- | --- | --- |
| HTTP 状态码 | 业务码 | 错误信息 | 说明 |
| 200 | 0 | success | 请求成功 |
| 401 | 1000 | Authentication failed | Authorization 缺失或 apikey 非法 |
| 401 | 1001 | Authorization is empty | 未携带 Authorization 头 |
| 401 | 1002 | Authorization is invalid | apikey 无效或已失效 |
| 401 | 1003 | Authorization is not yet valid | apikey 尚未生效 |
| 401 | 1004 | Authorization has expired | apikey 已过期 |
| 429 | 1100 | Account exception | 账号异常（可能欠费、被封禁或被暂停） |
| 429 | 1101 | Account in arrears (postpaid) | 后付费账号欠费 |
| 429 | 1102 | Resource pack depleted or expired | 资源包已用完或已过期 |
| 403 | 1103 | Access denied for the requested resource | 请求资源无访问权限（未订阅对应模型 / 能力） |
| 400 | 1200 | Invalid request parameters | 请求参数非法（缺失必选项、类型错误、枚举越界等） |
| 400 | 1201 | Invalid parameters | 参数值不合法，请对照文档参数取值范围检查 |
| 404 | 1202 | The requested method is invalid | HTTP 方法错误 |
| 404 | 1203 | The requested resource does not exist | 端点路径错误或资源不存在 |
| 400 | 1300 | Trigger the platform strategy | 触发平台策略（如内容审核不通过、违规输入） |
| 400 | 1301 | Trigger platform sensitive word list | 命中敏感词或违规提示词 |
| 429 | 1302 | Too frequent API calls | 调用过于频繁，触发限流 |
| 429 | 1303 | Concurrency or QPS exceeds the limit | 并发或 QPS 超过预设配额 |
| 400 | 1304 | Trigger IP strategy | 触发 IP 策略拦截 |
| 500 | 5000 | Internal server error | 服务器内部错误 |
| 503 | 5001 | Server is temporarily unavailable | 服务暂不可用（多为忙碌或维护中） |

### 素材约束

|  |  |  |  |  |
| --- | --- | --- | --- | --- |
| 素材类型 | 格式 | 单文件大小 | 时长 | 单任务数量 |
| 参考图 | JPEG / PNG / WebP / BMP / TIFF / GIF / HEIC / HEIF | < 30,000,000 字节 | - | ≤ 10 张 |
| 参考视频 | MP4 / MOV（H.264 / H.265） | ≤ 200,000,000 字节 | 2 ~ 30 秒 | ≤ 5 段，合计 ≤ 30 秒 |
| 参考音频 | WAV / MP3 | ≤ 15,000,000 字节 | 2 ~ 30 秒 | ≤ 5 段，合计 ≤ 30 秒 |

**参考图尺寸约束：** 每边 16 ~ 10000 像素，总像素 ≤ 16,000,000，长边不超过短边的 100 倍。

### 常见问题

#### 1. 如何控制生成视频的画面比例和时长？

通过请求体顶层的 `aspectRatio`（如 `16:9`、`9:16`、`1:1`）和 `duration`（正整数秒）控制。当前清晰度仅支持 `1080p`。

#### 2. 参考图片 / 视频 / 音频如何传入？

在 `parts` 数组中追加对应 `type` 的对象，例如 `{"type":"reference_image","image":{"url":"https://..."}}`。媒体地址使用公网 HTTPS URL。

#### 3. 可以不传参考素材、只传文本吗？

可以。仅包含一条 `text` 的 `parts` 即为文生视频。

#### 4. 支持首帧 / 尾帧吗？

当前仅支持 `reference_image` / `reference_video` / `reference_audio` 参考素材，暂不支持首帧 / 尾帧参数。

#### 5. 视频地址多久过期？

`output.videoUrl` 为临时地址，有效期约 60 分钟。过期后重新调用查询接口即可获取新的地址。

﻿

﻿