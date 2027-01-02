# MiniMax 流式语音合成（Websocket）

## 概述

TokenHub 提供的流式语音合成（TTS）WebSocket 接口。客户端使用 API Key 鉴权，按模型名建立连接后发送文本，即可流式接收合成音频。

## 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

已在 [控制台-在线推理-语音模型](https://console.cloud.tencent.com/tokenhub/inference?serviceType=SPEECH) 开启对应模型的后付费，并确认 API Key 有权访问目标模型。

## 1. 连接建立

### 1.1 环境

|  |  |
| --- | --- |
| 接入节点 | 域名 |
| 国内 | `tokenhub.tencentmaas.com` |
| 海外 | `tokenhub-intl.tencentmaas.com` |

### 1.2 URL 格式

```
wss://tokenhub.tencentmaas.com/v1/wand/ws/{model}?voiceId=male-qn-qingse

&format=mp3

&sampleRate=24000

&language=zh

&timeoutSec=60

&speed=1.0

&vol=1.0
```

路径 `/v1/wand/ws/{model}` 中的 `{model}` 为模型 ID，支持模型请参见 [模型列表](/document/product/1823/141634#23a5dd72-88c3-4473-9741-afed20db0133)。

一条 WebSocket 连接即一个会话；重连是新建会话，重新计量。

### 1.3 鉴权

通过 **HTTP 请求头** 携带 API Key，以下两种方式任选其一：

```
Authorization: Bearer sk-xxxxxxxx
```

```
X-Api-Key: sk-xxxxxxxx
```

API Key 请在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 申请，操作详情请参见 [创建 API Key](/document/product/1823/130090)。

**不要**把 API Key 放在 URL query 或消息体里；也不需要 `secretId` / `signature` 等签名参数。

鉴权失败（Key 无效、欠费、未开通模型）在连接建立前返回 `401` / `402` / `403`。

**浏览器限制**：浏览器 `WebSocket` API 不能设置自定义请求头，请在自有后端或 SDK（Python / Go 等）中发起连接，不要在网页里直连。

### 1.4 模型列表

模型**完全由路径中的模型名决定**，URL query 里的 `engine` / `model` 参数无效。

|  |  |
| --- | --- |
| 模型名 `{model}` | 说明 |
| `minimax-speech-2.8-hd` | MiniMax Speech 2.8 HD |
| `minimax-speech-2.8-turbo` | MiniMax Speech 2.8 Turbo |
| `minimax-speech-2.6-hd` | MiniMax Speech 2.6 HD |
| `minimax-speech-2.6-turbo` | MiniMax Speech 2.6 Turbo |
| `minimax-speech-02-hd` | MiniMax Speech 02 HD |
| `minimax-speech-02-turbo` | MiniMax Speech 02 Turbo |

模型名不存在时连接返回 `404`；模型未开通或不可用时返回 `400` / `403`。

### 1.5 URL query 参数

|  |  |  |  |  |
| --- | --- | --- | --- | --- |
| 参数 | 类型 | 必填 | 默认 | 说明 |
| `voiceId` | string | 是 | - | 音色 ID（如 MiniMax `male-qn-qingse`）。透传模式下部分模型可不传，见 §3。 |
| `format` | string | 否 | `pcm` | 音频格式：`pcm` / `mp3` / `wav` / `flac` / `opus` / `ulaw` / `alaw`。**最终生效值以握手返回为准**。 |
| `sampleRate` | uint32 | 否 | `16000` | 采样率（Hz），常用 8000 / 16000 / 24000 / 44100 / 48000。**超出模型支持范围时握手返回 400 并列出合法取值**，不会静默降级。 |
| `language` | string | 否 | 空 | 语言提示，如 `zh` / `en` / `ja` / `auto`。 |
| `timeoutSec` | int64 | 否 | `30` | 会话空闲超时秒数，最大 `120`，超出截断。 |
| `speed` | float64 | 否 | `0` | 语速，`0` 为默认。 |
| `vol` | float64 | 否 | `0` | 音量，`0` 为默认。 |
| `pitch` | int | 否 | 未传 | 音高，[-100, 100]。仅部分模型支持，不支持时忽略。 |
| `intensity` | int | 否 | 未传 | 强度，[-100, 100]。限制同 `pitch`。 |
| `timbre` | int | 否 | 未传 | 音色，[-100, 100]。限制同 `pitch`。 |
| `soundEffect` | string | 否 | 空 | 音效四选一：`spacious_echo` / `auditorium_echo` / `lofi_telephone` / `robotic`。 |
| `emotion` | string | 否 | 空 | 情绪七选一：`happy` / `sad` / `angry` / `fearful` / `disgusted` / `surprised` / `neutral`。仅部分模型支持。 |
| `waitConfig` | string | 否 | 空 | `1` 时先发送一条 `Config` 消息（发音字典），见 §2.2。当前仅 minimax 有效 |
| `appendText` | string | 否 | 空 | `1` 开启追加文本模式：任意粒度追加文本，由合成侧攒句出音频；`Final=true` 结束。仅部分模型支持，不支持时握手返回 `4001`。当模型为 minimax 系列时走双向流式接口。 |
| `isProxy` | string | 否 | 空 | `1` 开启原厂协议透传模式，见 §3。 |
| `withTimestamp` | string | 否 | 空 | 仅 `isProxy=1` 特定模型才有效：下行 `audio` 事件带词级时间戳。 |

**不需要的参数**（传了也会被忽略）：`engine` / `model`（由路径决定）、`secretId` / `signature` / `nonce` / `timeStamp` / `expired`（签名参数，本接口用 API Key 鉴权）、`resId`。

### 1.6 握手结果

**连接建立（101）之前的失败**以 **HTTP 状态码 + JSON 错误体** 返回：

```
{

"error": { "code": "invalid_model", "message": "unsupported model", "type": "invalid_request_error" },

"request_id": "..."

}
```

|  |  |
| --- | --- |
| HTTP | 含义 |
| 400 | 参数非法 / 采样率超范围 / 模型不可用 |
| 401 / 402 / 403 | 鉴权失败 / 欠费 / 未开通 |
| 404 | 模型名不存在 |
| 429 | 账号并发连接数超限 |

**连接建立之后**，下发一条 `Handshake` 消息：

```
{

"NotificationType": "Handshake",

"TaskId": "<request_id>",

"HandshakeResult": { "Code": 0, "Message": "success", "Format": "mp3", "SampleRate": 24000 }

}
```

`TaskId` 为本次会话的 `request_id`，排查问题时请提供。

`Code = 0` 表示成功，`Format` / `SampleRate` 为最终生效值，**请以此初始化播放器**。

**必须等本消息且** `Code = 0` **后再发业务消息**（例外：`waitConfig=1` 时先发送 `Config`，详情请参见 [会话配置（Config / 发音字典）](/document/product/1823/141634#2037b203-3986-49c0-8bb9-1a17b6f4eda5)。

失败时 `Code` 为 `4xxx` / `5xxx`，连接随后关闭；不要在同一连接重试。

## 2. 业务交互

### 2.1 上行：合成请求

握手成功后，通过 WebSocket **文本消息** 发送 JSON：

```
{ "Text": "你好，世界", "Final": false }
```

|  |  |  |  |
| --- | --- | --- | --- |
| 字段 | 类型 | 必填 | 说明 |
| `Text` | string | 是 | 待合成文本，单条最大 5000 字符（按 Unicode rune 计）。 |
| `Final` | bool | 否 | 是否最后一段。`true` 时 `Text` 可为空，表示无更多文本。 |
| `Flush` | bool | 否 | 强制立即合成已缓冲文本，不结束会话。主要用于 `appendText=1`；`Final=true` 已隐含刷新。 |

同一会话可发多段，建议按句送达以降低首包延迟。

`appendText=1` 时可逐字 / 逐 token 追加；结束务必发 `Final=true`，中途需要立即出音频发 `{"Text":"","Flush":true}`。

上行仅接受文本 + JSON，二进制消息被忽略；`Type` 缺省或 `Text` 为合成请求，`Config` 为会话配置。

### 2.2 会话配置（Config / 发音字典）

发音字典体积大、含特殊字符，放在首条 WebSocket 消息而不是 URL 上：

1. URL 带 `waitConfig=1`。

2. 连接打开后**立即**发送 `Config`（不必等 Handshake）。

3. 随后收到 Handshake 即可开始发送文本。

```
{

"Type": "Config",

"PronunciationDict": ["处理/(chu3)(li3)", "危险/dangerous", "omg/oh my god"]

}
```

每条规则为 `原文/替换内容`，替换内容支持纯文本、带声调拼音 `(chu3)`、IPA `(riːd)`、日语假名，可混用。

仅接受第一条 `Config`；10 秒内未收到则 Handshake 返回 `4002`。

仅部分模型支持，不支持时静默忽略。

### 2.3 下行：双通道协议

|  |  |  |
| --- | --- | --- |
| 帧类型 | 用途 | 内容 |
| **Text** | 控制信令 | JSON，`NotificationType` 为 `Handshake` / `ProcessEof` |
| **Binary** | 音频数据 | 与握手返回格式一致的**裸音频字节**，无 JSON 包装、无 Base64。 |

`mp3` / `wav` / `flac` / `opus` 已含容器，可直接解码播放；`pcm` 为 s16le 单声道，需自行包 WAV 头。

超大 PCM 按 200ms 自动拆帧，按到达顺序拼接即可；单帧无“最后一帧”标志，结束语义由 `ProcessEof` 表达。

浏览器转发场景建议 `binaryType = 'arraybuffer'`。

### 2.4 ProcessEof（会话结束）

```
{

"NotificationType": "ProcessEof",

"TaskId": "<request_id>",

"ProcessEofInfo": {

"Code": 0,

"Message": "finished normally",

"Characters": 128,

"AudioDurationMs": 5230,

"TotalTokens": 4480

}

}
```

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| `Code` | int | 结束码：0 正常；4002 空闲超时；4001 / 4003 上行不合法；5000 服务异常。 |
| `Characters` | int64 | 计费单位数（当前模型输入的字符数）。 |
| `AudioDurationMs` | int64 | 已合成音频总时长（毫秒）。 |
| `TotalTokens` | int64 | **本次会话消耗的 token 总数。** |

用量为截至下发时刻的统计值，异常结束同样携带；最终出账以账单为准。

`ProcessEof` 严格排在所有音频帧之后；收到后请主动 close，不要再发送消息。

## 3. 原厂协议透传模式（isProxy=1）

适用于已按原厂 SDK / 协议接入、希望保持原厂消息格式不变的场景。URL 带 `isProxy=1` 后：

鉴权、模型选择、并发限流与普通模式一致；之后客户端与合成服务之间的消息**按原帧类型原样双向转发**，不下发 `Handshake` / `ProcessEof`。

客户端按原厂协议交互；超限以 close `1008` 断开。

无需也不应在消息中携带任何密钥。

各模型约束（模型已由路径固定，**不能**通过消息改写）：

|  |  |  |
| --- | --- | --- |
| 模型 | 原厂协议 | 约束 |
| `minimax-speech-2.8-hd` | MiniMax T2A WebSocket（`appendText=1` 为 bidi） | `task_start.model` **必须显式等于对应的上游模型名**（如 `minimax-speech-2.8-hd` → `speech-2.8-hd`，其余类推），否则 close `1008`；`voiceId` 可不传。 |
| `minimax-speech-2.8-turbo` | ﻿ | ﻿ |
| `minimax-speech-2.6-hd` | ﻿ | ﻿ |
| `minimax-speech-2.6-turbo` | ﻿ | ﻿ |
| `minimax-speech-02-hd` | ﻿ | ﻿ |
| `minimax-speech-02-turbo` | ﻿ | ﻿ |

结束与错误：

上游关闭时按其 close 状态码关闭（异常断链为 `1011`）；违反上述约束为 `1008`；空闲超时为 `1000`。

鉴权 / 限流 / 连接失败仍按 §1.6 处理。

客户端断开且任务未结束时，会代发结束信令（MiniMax `task_finish`），最多等待 10 秒收尾。

计费与普通模式同口径。`waitConfig` 在透传模式下无效。

## 4. 超时与限流

|  |  |
| --- | --- |
| 场景 | 行为 |
| `timeoutSec` 秒无上下行数据 | 普通模式 `ProcessEof Code=4002`；透传模式 close `1000` |
| 非 JSON / 空文本 / 超长文本 | `ProcessEof Code=4003` 或 `4001` |
| 服务异常 | `ProcessEof Code=5000` |
| 账号并发连接数超限 | 握手 HTTP `429`（默认并发 2，可联系服务方调整） |
| 单会话最长时长 | 2 小时，到期断连。 |

建议：空闲心跳间隔 `< timeoutSec / 2`；`ProcessEof` 即终态，不在同连接重试；重连用指数退避；鉴权 / 配额错误不要无限重试。

## 5. 一次完整会话示例

```
wss://tokenhub.tencentmaas.com/v1/wand/ws/minimax-speech-2.8-hd?voiceId=male-qn-qingse&format=mp3&sampleRate=24000&language=zh&timeoutSec=60

X-Api-Key: sk-xxxxxxxx
```

|  |  |  |  |
| --- | --- | --- | --- |
| # | 方向 | 帧类型 | 内容（节选） |
| 1 | 收到 | Text | `{"NotificationType":"Handshake","TaskId":"<request_id>","HandshakeResult":{"Code":0,"Format":"mp3","SampleRate":24000}}` |
| 2 | 发送 | Text | `{"Text":"真正的危险不是计算机开始像人一样思考。","Final":false}` |
| 3 | 收到 | Binary | `<mp3 bytes>` |
| 4 | 发送 | Text | `{"Text":"","Final":true}` |
| 5 | 收到 | Binary | `<mp3 bytes>` |
| 6 | 收到 | Text | `{"NotificationType":"ProcessEof","ProcessEofInfo":{"Code":0,"Characters":24,"AudioDurationMs":4800,"TotalTokens":840}}` |
| 7 | - | - | 客户端 / 服务依次 close |

## 6. Python 示例

依赖：`pip install websockets`

```
import asyncio

import json

﻿

import websockets

﻿

API_KEY = "sk-xxxxxxxx"

URL = (

"wss://tokenhub.tencentmaas.com/v1/wand/ws/minimax-speech-2.8-hd"

"?voiceId=male-qn-qingse&format=mp3&sampleRate=24000&language=zh&timeoutSec=60"

)

﻿

﻿

async def main():

async with websockets.connect(URL, extra_headers={"X-Api-Key": API_KEY}) as ws:

# 1. 等待握手结果

ack = json.loads(await ws.recv())

result = ack["HandshakeResult"]

assert result["Code"] == 0, result

print("handshake ok:", result)

﻿

# 2. 发送文本并结束输入

await ws.send(json.dumps({"Text": "你好，世界。", "Final": False}, ensure_ascii=False))

await ws.send(json.dumps({"Text": "", "Final": True}))

﻿

# 3. 收音频直到 ProcessEof

audio = bytearray()

while True:

msg = await ws.recv()

if isinstance(msg, bytes):

audio.extend(msg)

continue

obj = json.loads(msg)

if obj.get("NotificationType") == "ProcessEof":

print("eof:", obj["ProcessEofInfo"])

break

﻿

with open("out.mp3", "wb") as f:

f.write(audio)

﻿

﻿

asyncio.run(main())
```

## 7. 接入 Checklist

用模型名拼路径 `/v1/wand/ws/{model}`，**不要**在 query 里传 `engine` / `model` / 签名参数 / `resId`。

API Key 放在 `Authorization: Bearer <key>` 或 `X-Api-Key` 请求头；浏览器无法自定义 WS 请求头，需在后端 / SDK 发起连接。

连接建立前的失败按 HTTP 状态码与错误体处理；建立后先等 `Handshake` 且 `Code = 0`，以返回的 `Format` / `SampleRate` 初始化播放器。

上行 `Text` / `Final`（可选 `Flush`），单条 ≤ 5000 字符；`appendText=1` 结束必须发 `Final=true`。

下行按帧类型分发：Binary = 裸音频，Text = 控制信令；`pcm` 自行包 WAV 头。

以 `ProcessEof` 为终态并主动 close，读取 `TotalTokens` 了解本次消耗；重试新建连接。

透传模式下遵守各模型约束（尤其 MiniMax `task_start.model` 必须等于上游模型名），不要在消息里携带密钥。

## **﻿**

﻿