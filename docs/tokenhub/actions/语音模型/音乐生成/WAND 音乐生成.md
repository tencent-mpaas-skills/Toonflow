# WAND 音乐生成

## 概述

WAND-Vega-Music-1.0 是 WAND 提供的音乐 / 音效生成模型（model 参数值：`wand-vega-music-1.0`）。本文介绍如何通过 TokenHub 调用该模型，一套模型覆盖 7 种能力：歌词生曲、提示词生曲、纯音乐、音效、视频配乐、翻唱 / 混音 / 改编、定长配乐，每次请求产出 1 首 mp3 音频。

### 调用方式

音乐生成为异步调用：先调用对应能力的生成接口提交任务，再轮询查询任务接口获取结果。7 种能力共用同一个查询接口。

1. **提交任务**：调用对应功能的生成接口，成功返回任务 `id`。

2. **轮询结果**：携带任务 ID 调用「查询任务」接口，直至 `status` 为 `succeeded` 或 `failed`。建议创建后 5 秒起、每 5 秒轮询一次，轮询总超时不少于 5 分钟。

**注意：**

创建接口**非幂等**。客户端超时不要自动重提，否则可能产生两个计费任务。

参考耗时：音效 / 定长配乐 10~30 秒；视频配乐 20~40 秒；歌词生曲、提示词生曲、翻唱 / 混音 / 改编 70~90 秒。

### 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

已在 [控制台 - 在线推理 - 语音模型](https://console.cloud.tencent.com/tokenhub/inference?serviceType=SPEECH) 处开启本模型的后付费。

**说明：**

下文所有示例中的 YOUR\_API\_KEY 需替换为您自己的 API Key，鉴权方式为请求头 `Authorization: Bearer YOUR_API_KEY`。

### 能力列表

|  |  |  |
| --- | --- | --- |
| 功能 | 端点（POST） | 计价方式 |
| 歌词生曲 | `/v1/wand/vega-music/lyrics_to_song` | 按首 |
| 提示词生曲 | `/v1/wand/vega-music/prompt_to_song` | 按首 |
| 纯音乐 | `/v1/wand/vega-music/instrumental` | 按首 |
| 音效 | `/v1/wand/vega-music/sound_effect` | 按首 |
| 视频配乐 | `/v1/wand/vega-music/video_to_music` | 按首 |
| 翻唱 / 混音 / 改编 | `/v1/wand/vega-music/remake` | 按首 |
| 定长配乐 | `/v1/wand/vega-music/timed_music` | 按秒 |

7 个功能的 `model` 取值相同，均为 `wand-vega-music-1.0`，**必填且无默认值**。每次产出固定为 1 首音频，返回的 URL 为临时签名链接（有效期约 12 小时），请及时转存。

## 歌词生曲

### 1. 接口描述

以自备歌词为主输入，配合风格描述、人声性别、音色参考，异步生成一首完整歌曲。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/vega-music/lyrics_to_song`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 固定 `wand-vega-music-1.0` |
| lyrics | 是 | string | 歌词原文，可含 [Verse] / [Chorus] 段落标记（是否生效随模型）；不设统一长度上限，由平台按长度选模型 |
| prompt | 否 | string | 风格描述（曲风 / 情绪 / 乐器 / 人声），≤ 2000 字符 |
| gender | 否 | string | 人声性别，可选 `male` / `female`；指定后只调度支持该能力的模型，失败不跨厂商顺延 |
| reference\_audios | 否 | array | 参考音色，最多 1 项，格式 `[{ "url": "https://..." }]`，平台自动克隆；与 gender 同属能力收窄参数 |

### 3. 请求示例

```
# 歌词生曲

curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-music/lyrics_to_song' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-music-1.0",

"lyrics": "[Verse]\\n晚风吹过旧街口\\n灯火慢慢亮起来\\n[Chorus]\\n我在原地等你回头",

"prompt": "温柔女声，民谣，原声吉他，慢速"

}'
```

提交成功后返回任务 `id`，输出参数与响应示例见下文「查询任务」。

## 提示词生曲

### 1. 接口描述

仅用一段自然语言描述生成带人声的完整歌曲，歌词由模型自动创作。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/vega-music/prompt_to_song`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 固定 `wand-vega-music-1.0` |
| prompt | 是 | string | 主题与风格描述，≤ 2000 字符；模型自动写词 |

### 3. 请求示例

```
# 提示词生曲

curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-music/prompt_to_song' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-music-1.0",

"prompt": "一首关于夏夜海边散步的轻快流行歌，女声，钢琴与合成器"

}'
```

提交成功后返回任务 `id`，输出参数与响应示例见下文「查询任务」。

## 纯音乐

### 1. 接口描述

生成无人声的纯器乐作品，时长由模型自行决定。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/vega-music/instrumental`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 固定 `wand-vega-music-1.0` |
| prompt | 是 | string | 风格 / 情绪 / 场景描述，≤ 2000 字符 |

### 3. 请求示例

```
# 纯音乐

curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-music/instrumental' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-music-1.0",

"prompt": "Lo-fi 学习背景音乐，钢琴 + 黑胶底噪，舒缓"

}'
```

提交成功后返回任务 `id`，输出参数与响应示例见下文「查询任务」。

## 音效

### 1. 接口描述

按文字描述生成音效片段，可指定时长。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/vega-music/sound_effect`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 固定 `wand-vega-music-1.0` |
| prompt | 是 | string | 音效描述，≤ 2000 字符 |
| duration | 否 | integer | 时长（秒），**整数**，取值 1 ~ 30；不传由模型自动决定 |

### 3. 请求示例

```
# 音效

curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-music/sound_effect' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-music-1.0",

"prompt": "雨点密集打在铁皮屋顶上，远处有闷雷",

"duration": 8

}'
```

提交成功后返回任务 `id`，输出参数与响应示例见下文「查询任务」。

## 视频配乐

### 1. 接口描述

根据一段或多段视频的画面内容生成配乐，可选风格引导。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/vega-music/video_to_music`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 固定 `wand-vega-music-1.0` |
| videos | 是 | array | 1 ~ 10 项，每项 `{ "url": "https://..." }`；总时长 ≤ 50 秒 |
| prompt | 否 | string | 风格引导，如「紧张悬疑，渐强」，≤ 2000 字符 |

### 3. 请求示例

```
# 视频配乐

curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-music/video_to_music' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-music-1.0",

"videos": [

{ "url": "https://example.com/clip1.mp4" },

{ "url": "https://example.com/clip2.mp4" }

],

"prompt": "紧张悬疑，渐强"

}'
```

提交成功后返回任务 `id`，输出参数与响应示例见下文「查询任务」。

## 翻唱 / 混音 / 改编

### 1. 接口描述

以一段源音频为基础进行翻唱、再创作或改编，可选目标风格与改词。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/vega-music/remake`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 固定 `wand-vega-music-1.0` |
| audios | 是 | array | 参考音频 `{ "url": "https://..." }`；  参考音色`{ "vocal_url": "https://..." }`；  参考旋律`{ "melody_url": "https://..." }`；  参考音色和参考旋律仅在 `type` 为 `edit` 时支持。 |
| prompt | 是 | string | 目标风格 / 演唱要求，≤ 2000 字符 |
| type | 否 | string | `cover` 翻唱 / `remix` 混音 / `adapt` 改编；不传则全池调度；传了会收窄候选，**价格不变** |
| lyrics | 否 | string | 改词，仅 `remix` / `adapt` 可用；`type=cover` 时传入返回 400 |

不同 `type` 的限制：

|  |  |
| --- | --- |
| type | 限制 |
| cover | 单首；不支持 lyrics |
| remix | 不支持纯音乐源；可改词、改风格 |
| adapt | 旋律更贴原曲；支持纯人声 / 纯伴奏 / 纯音乐；音频 ≤ 8 分钟 |
| edit | 支持参考音色和参考旋律 |

### 3. 请求示例

```
# 翻唱 / 混音 / 改编

curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-music/remake' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-music-1.0",

"type": "cover",

"audios": [{ "url": "https://example.com/song.mp3" }],

"prompt": "女声翻唱，情绪更克制"

}'
```

提交成功后返回任务 `id`，输出参数与响应示例见下文「查询任务」。

## 定长配乐

### 1. 接口描述

按指定时长生成音乐，是唯一**按秒计价**的功能。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/vega-music/timed_music`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 固定 `wand-vega-music-1.0` |
| prompt | 否 | string | 音乐描述，≤ 2000 字符 |
| duration | 否 | integer | 时长（秒），**整数**，取值 3 ~ 600；越界返回 `400 InvalidParameter` |
| instrumental | 否 | boolean | 默认 `false`；`true` 强制无人声 |

### 3. 请求示例

```
# 定长配乐

curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-music/timed_music' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-music-1.0",

"prompt": "史诗管弦配乐，逐渐推进到高潮",

"duration": 30,

"instrumental": true

}'
```

提交成功后返回任务 `id`，输出参数与响应示例见下文「查询任务」。

## 查询任务

### 1. 接口描述

7 个功能共用同一查询接口。提交任务拿到 `id` 后，通过本接口轮询，直至 `status` 为 `succeeded` 或 `failed`。

**接口：** `GET https://tokenhub.tencentmaas.com/v1/wand/vega-music/tasks/{task_id}`

### 2. 请求示例

```
# 查询任务

curl -X GET 'https://tokenhub.tencentmaas.com/v1/wand/vega-music/tasks/YOUR_TASK_ID' \\

-H 'Authorization: Bearer YOUR_API_KEY'
```

### 3. 输出参数

|  |  |  |
| --- | --- | --- |
| 参数名 | 类型 | 描述 |
| id | string | 任务 ID |
| model | string | 模型名，固定 `wand-vega-music` |
| model\_version | string | 具体版本，形如 `lyrics_to_song-1.0`，等于 `<function>-<版本号>` |
| function | string | 功能名，7 个取值之一 |
| status | string | 任务状态，见下表 |
| created\_at | integer | 任务创建时间，Unix 时间戳，单位秒 |
| completed\_at | integer | 任务完成时间，Unix 时间戳，单位秒；仅终态返回 |
| output.audios | array | 生成结果列表，仅 `succeeded` 返回；当前固定 1 项 |
| output.audios[].index | integer | 序号，从 0 开始 |
| output.audios[].url | string | 音频下载地址，临时签名链接，请及时转存 |
| output.audios[].duration\_sec | integer | 音频时长，单位秒 |
| output.audios[].format | string | 音频格式，当前固定 `mp3` |
| error | object | 失败信息，仅 `failed` 返回，含 `code` / `type` / `message` |
| tokenhub\_usage.total\_tokens | integer | 本次消耗 token，用于计费对账；失败时为 0 |
| request\_id | string | 本次请求的唯一标识，用于排查问题 |

任务状态 `status` 取值：

|  |  |
| --- | --- |
| status | 说明 |
| queued | 已提交 / 排队等待调度 |
| running | 生成中 / 后处理中 |
| succeeded | 成功，返回 output |
| failed | 失败，**不收费**（total\_tokens 为 0） |

### 4. 响应示例

成功终态响应示例：

```
{

"id": "251435731-wand_vega_music_1_0-51081581cc7641e78e1d65c2003eaa9d",

"model": "wand-vega-music",

"model_version": "lyrics_to_song-1.0",

"function": "lyrics_to_song",

"status": "succeeded",

"created_at": 1796367218,

"completed_at": 1796367287,

"output": {

"audios": [

{

"index": 0,

"url": "https://example.com/result.mp3",

"duration_sec": 218,

"format": "mp3"

}

]

},

"tokenhub_usage": {

"total_tokens": 100000

},

"request_id": "88ebf3bb-a817-4498-9c03-709b458b7ec2"

}
```

失败终态响应示例：

```
{

"id": "251435731-wand_vega_music_1_0-...",

"model": "wand-vega-music",

"model_version": "video_to_music-1.0",

"function": "video_to_music",

"status": "failed",

"created_at": 1796367826,

"completed_at": 1796367845,

"error": {

"code": "InternalError",

"type": "server_error",

"message": "下载视频失败: internal error"

},

"tokenhub_usage": {

"total_tokens": 0

},

"request_id": "..."

}
```

## 计费说明

|  |  |  |
| --- | --- | --- |
| 功能 | 单价 | token 用量 |
| 歌词生曲 | 1 元/首 | 100,000 tokens/首 |
| 提示词生曲 | 3 元/首 | 300,000 tokens/首 |
| 纯音乐 | 1 元/首 | 100,000 tokens/首 |
| 音效 | 1 元/首 | 100,000 tokens/首 |
| 翻唱 / 混音 / 改编 | 3 元/首 | 300,000 tokens/首 |
| 视频配乐 | 1 元/首 | 100,000 tokens/首 |
| 定长配乐 | 0.1875 元/秒 | 18,750 tokens/秒 |

除定长配乐外，其余功能均按首计费，与输出音频实际时长无关。

定长配乐按秒计费，费用 = 0.1875 元 × 生成时长（秒）。

任务失败（`status=failed`）不收费，`tokenhub_usage.total_tokens` 为 0。

## 附录

### 错误码说明

|  |  |  |
| --- | --- | --- |
| HTTP | error.code | 场景 |
| 400 | InvalidParameter | 参数越界，如 sound\_effect 的 duration > 30、timed\_music 的 duration > 600 |
| 400 | invalid\_parameter | 请求体字段类型非法，如 duration 传小数或字符串 |
| 400 | 401006 / gateway\_error | 未传 model，或 model 与服务不匹配 |
| 400 | 400004 / gateway\_error | model 取值不存在 |
| 401 / 403 | authentication\_error | API Key 无效或无权限 |
| 429 | rate\_limit\_exceeded | 并发或频率超限 |
| 500 / 503 | internal\_error | 服务异常 |

任务态失败（HTTP 200 + `status=failed`）不返回 HTTP 错误码，需读回包的 `error` 字段，常见值：

|  |  |  |
| --- | --- | --- |
| error.code | error.type | 场景 |
| InvalidParameter | client\_error | 素材时长不足 15 秒、文件格式不支持 |
| ModelGenerateFailed | server\_error | 上游生成失败，如 seed 与 prompt 冲突 |
| InternalError | server\_error | 素材下载失败 |

## 常见问题

#### **1. model 可以不传吗？**

不可以。model 必填且无默认值，7 个功能统一传 `wand-vega-music-1.0`。不传返回 `400 / 401006`，填错值返回 `400 / 400004`。

#### **2. 音效的 duration 能用小数吗？**

不能。sound\_effect 的 duration 按整数秒处理，取值 1 ~ 30；timed\_music 的 duration 取值 3 ~ 600，同样是整数。

#### **3. 生成结果链接会过期吗？**

会过期。结果为临时签名地址，有效期约 12 小时，请在任务成功后及时下载转存。

#### **4. 一次请求会生成几首？**

固定 1 首。需要多首请发起多次请求，每次独立计费。注意创建接口非幂等，超时不要自动重提。

﻿

﻿