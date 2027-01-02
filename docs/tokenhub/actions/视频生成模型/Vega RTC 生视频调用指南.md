# Vega RTC 生视频调用指南

## 概述

Vega RTC 是 TokenHub 提供的视频生成接口，支持**同步生成**与**异步任务**两种调用方式，支持文生视频、首帧、首尾帧、参考图、参考视频、参考音频等生成场景。

本文介绍通过 TokenHub PaaS 接口调用 Vega RTC 视频生成模型。接口请求体采用 `content` 数组承载文本提示词与图片、视频、音频素材，素材通过 `role` 区分首帧、尾帧和参考类型。

### 模型列表

|  |  |  |  |  |  |
| --- | --- | --- | --- | --- | --- |
| 模型名称 | model 参数值 | 支持能力 | 视频时长 | 清晰度 | 画面宽高比 |
| Vega RTC | `wand-vega-video-1.0-rtc` | 文生视频 / 首帧 / 首尾帧 / 参考图 / 参考视频 / 参考音频 | 4 ~ 15 秒（整数） | 480P / 720P / 1080P | 21:9 / 16:9 / 4:3 / 1:1 / 3:4 / 9:16 / adaptive |

### 接入地址

|  |  |
| --- | --- |
| 地域 | Base URL |
| 中国站 | `https://tokenhub.tencentmaas.com` |
| 国际站 | `https://tokenhub-intl.tencentcloudmaas.com` |

**说明：**

同步生成、异步提交、任务查询均在 Base URL 后拼接对应路径。

查询任务须与提交任务使用同一地域的网关和同一个 API Key。

## 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

在 [控制台-在线推理-视觉模型](https://console.cloud.tencent.com/tokenhub/inference?regionId=1&serviceType=VISION) 处开启对应模型的后付费。

**说明：**

下文所有示例中的 `YOUR_TOKENHUB_KEY` 均需替换为您自己的 API Key，鉴权方式为请求头 `Authorization: Bearer YOUR_TOKENHUB_KEY`。

## 调用流程

Vega RTC 提供两种调用模式：

### 同步调用

1. **提交生成请求**：调用 `generation/sync` 接口，服务端阻塞等待生成完成。

2. **直接获取结果**：请求成功后，响应体中的 `task.content.url` 即视频地址。

### 异步调用

1. **提交任务**：调用 `generation/async` 接口，成功返回 `task_id`。

2. **轮询结果**：携带 `task_id` 调用查询接口，直至 `task.status = succeeded`，从 `task.content.url` 获取视频地址。

## 创建生成任务

同步生成与异步提交共用同一套请求参数与请求体结构。

### 1. 接口描述

**同步生成接口：**

中国站：`POST https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/sync`

国际站：`POST https://tokenhub-intl.tencentcloudmaas.com/v1/wand/vega-videos-rtc/generation/sync`

**异步提交接口：**

中国站：`POST https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/async`

国际站：`POST https://tokenhub-intl.tencentcloudmaas.com/v1/wand/vega-videos-rtc/generation/async`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 模型参数值。取值：`wand-vega-video-1.0-rtc`。 |
| content | 是 | array | 多模态输入数组，至少包含一条非空 `text` 项。文本项用于描述生成内容；图片项用于指定首帧、尾帧或参考图；视频、音频项用于指定参考视频和参考音频。 |
| duration | 是 | integer | 输出视频时长，单位秒，支持 `4 ~ 15` 的整数。 |
| resolution | 是 | string | 清晰度。支持 `480P`、`720P`、`1080P`。 |
| ratio | 否 | string | 画面宽高比，可选值：`21:9`、`16:9`、`4:3`、`1:1`、`3:4`、`9:16`、`adaptive`。不传时，纯文生视频默认 `16:9`，包含图片等素材时默认 `adaptive`。存在多个素材时，`adaptive` 将按 `16:9` 处理。 |
| enable\_ir | 否 | integer | 提示词优化策略。取值：`0` 关闭提示词优化，`1` 标准优化（默认），`2` 高级优化。 |

**content 数组元素：**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| type | 是 | string | 素材类型。文本使用 `text`，图片使用 `image_url`，视频使用 `video_url`，音频使用 `audio_url`。 |
| text | 条件必选 | string | 文本提示词，`type = text` 时必填。`content` 中至少需要一条非空 `text` 项。 |
| image\_url | 条件必选 | object | 图片对象，`type = image_url` 时必填。结构：`{"url":"https://..."}`。 |
| `video_url` | 条件必选 | object | 视频对象，`type = video_url` 时必填。结构：`{"url":"https://..."}`。 |
| `audio_url` | 条件必选 | object | 音频对象，`type = audio_url` 时必填。结构：`{"url":"https://..."}`。 |
| role | 条件必选 | string | 素材用途，配合 `type = image_url / video_url / audio_url` 使用。可选值：`first_frame`（首帧，图片）、`last_frame`（尾帧，图片）、`reference_image`（参考图）、`reference_video`（参考视频）、`reference_audio`（参考音频）。 |

**素材说明：**

`image_url.url`、`video_url.url`、`audio_url.url` 传入可公网访问的素材地址。

文生视频：`content` 仅包含 `text` 项。

首帧生视频：在 `text` 项外增加 `role = first_frame` 的图片项。

首尾帧生视频：在 `text` 项外同时增加 `role = first_frame` 与 `role = last_frame` 的图片项。

参考图生视频：在 `text` 项外增加 `role = reference_image` 的图片项。

参考视频/音频生视频：在 `text` 项外增加 `role = reference_video` 的 `video_url` 项，或 `role = reference_audio` 的 `audio_url` 项，可同时传入参考图、参考视频和参考音频。

**素材组合约束：**

`first_frame` / `last_frame` 不能与 `reference_*`（参考图、参考视频、参考音频）混用。

`last_frame` 必须搭配 `first_frame` 使用。

参考图最多 `9` 张、参考视频最多 `3` 个、参考音频最多 `3` 个。

参考音频必须搭配参考图或参考视频使用。

**素材要求：**

素材地址需可公网访问，且服务端可直接下载。

单个图片 ≤ 30 MB，视频 ≤ 50 MB，音频 ≤ 15 MB。

图片需完整可解码；视频、音频需能正常解码，截断或空文件会被拒绝。

`reference_image` 的宽高比需在 `1:4 ~ 4:1` 之间；`first_frame` / `last_frame` 不受此限制。

不满足上述要求时任务失败，具体原因见 `task.error`。素材下载耗时会计入任务耗时，照片类图片建议使用 JPG 格式。

### 3. 请求示例

#### 中国站

**同步文生视频：**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/sync' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_TOKENHUB_KEY' \\

-d '{

"model": "wand-vega-video-1.0-rtc",

"content": [

{"type": "text", "text": "一只猫在花园里散步，镜头缓慢推近"}

],

"resolution": "720P",

"duration": 5,

"ratio": "16:9",

"enable_ir": 2

}'
```

**异步文生视频：**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/async' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_TOKENHUB_KEY' \\

-d '{

"model": "wand-vega-video-1.0-rtc",

"content": [

{"type": "text", "text": "一只猫在花园里散步，镜头缓慢推近"}

],

"resolution": "720P",

"duration": 5,

"ratio": "16:9",

"enable_ir": 2

}'
```

**异步首帧：**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/async' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_TOKENHUB_KEY' \\

-d '{

"model": "wand-vega-video-1.0-rtc",

"content": [

{"type": "text", "text": "让图片里的主体自然动起来，镜头缓慢推进"},

{"type": "image_url", "image_url": {"url": "https://example.com/input.jpg"}, "role": "first_frame"}

],

"resolution": "720P",

"duration": 5,

"ratio": "adaptive",

"enable_ir": 1

}'
```

**异步首尾帧：**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/async' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_TOKENHUB_KEY' \\

-d '{

"model": "wand-vega-video-1.0-rtc",

"content": [

{"type": "text", "text": "镜头从首帧自然过渡到尾帧，保持光影连续"},

{"type": "image_url", "image_url": {"url": "https://example.com/input.jpg"}, "role": "first_frame"},

{"type": "image_url", "image_url": {"url": "https://example.com/last.jpg"}, "role": "last_frame"}

],

"resolution": "720P",

"duration": 5,

"ratio": "adaptive",

"enable_ir": 1

}'
```

**异步参考图：**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/async' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_TOKENHUB_KEY' \\

-d '{

"model": "wand-vega-video-1.0-rtc",

"content": [

{"type": "text", "text": "参考图中的角色在场景里自然运动，镜头缓慢跟随"},

{"type": "image_url", "image_url": {"url": "https://example.com/input.jpg"}, "role": "reference_image"}

],

"resolution": "720P",

"duration": 5,

"ratio": "adaptive",

"enable_ir": 1

}'
```

**异步参考视频与参考音频：**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/generation/async' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_TOKENHUB_KEY' \\

-d '{

"model": "wand-vega-video-1.0-rtc",

"content": [

{"type": "text", "text": "参考视频中的角色动作和参考音频的节奏生成新的视频"},

{"type": "video_url", "video_url": {"url": "https://example.com/input.mp4"}, "role": "reference_video"},

{"type": "audio_url", "audio_url": {"url": "https://example.com/input.mp3"}, "role": "reference_audio"}

],

"resolution": "720P",

"duration": 5,

"ratio": "adaptive",

"enable_ir": 1

}'
```

#### 国际站

国际站路径与请求体完全一致，将域名替换为 `https://tokenhub-intl.tencentcloudmaas.com` 即可，例如：

```
curl -X POST 'https://tokenhub-intl.tencentcloudmaas.com/v1/wand/vega-videos-rtc/generation/async' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_TOKENHUB_KEY' \\

-d '{

"model": "wand-vega-video-1.0-rtc",

"content": [

{"type": "text", "text": "让图片里的主体自然动起来，镜头缓慢推进"},

{"type": "image_url", "image_url": {"url": "https://example.com/input.jpg"}, "role": "first_frame"}

],

"resolution": "720P",

"duration": 5,

"ratio": "adaptive",

"enable_ir": 1

}'
```

### 4. 输出参数

#### 同步生成响应

响应体为 `{"task": {...}}`，`task` 字段如下：

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| task.id | string | 任务 ID，可用于后续查询或问题排查。 |
| task.model | string | 对客模型名。 |
| task.status | string | 任务状态。同步成功时固定为 `succeeded`。 |
| task.created\_at | integer | 任务创建时间，Unix 秒级时间戳。 |
| task.updated\_at | integer | 任务完成时间，Unix 秒级时间戳。 |
| task.resolution | string | 清晰度回显。 |
| task.duration | integer | 输出视频时长（秒）。 |
| task.ratio | string | 实际使用的画面宽高比；未显式传入时为补全后的默认值。 |
| task.content.url | string | 生成视频的访问地址。 |
| task.usage | object | 用量信息。 |
| task.usage.total\_seconds | number | 总有效秒数，等于 `output_seconds + input_seconds`。 |
| task.usage.input\_seconds | number | 输入侧有效秒数，无输入素材时为 `0`。 |
| task.usage.output\_seconds | number | 有效出片秒数，优先取模型实际产出时长，缺省为请求的 `duration`。 |
| task.usage.input\_image\_count | integer | 输入图片数量。 |
| task.usage.total\_tokens | integer | 本次任务折算的归一 token 数，用于计费与对账，按向上取整的有效出片秒数乘以档位费率计算。 |
| task.usage.prompt\_tokens | integer | 固定为 `0`。 |
| task.usage.completion\_tokens | integer | 与 `total_tokens` 相同。 |
| task.error | string | 失败原因。仅在失败时出现，成功时省略。 |

#### 异步提交响应

响应体为：

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| task\_id | string | 任务 ID，用于后续调用查询接口轮询结果。 |

### 5. 响应示例

**同步生成成功：**

```
{

"task": {

"id": "1234567890-AigcVideo-0123456789abcdef0123456789abcdef",

"model": "wand-vega-video-1.0-rtc",

"status": "succeeded",

"created_at": 1762031234,

"updated_at": 1762031280,

"resolution": "720P",

"duration": 5,

"ratio": "16:9",

"content": {

"url": "https://example.cos.ap-guangzhou.myqcloud.com/vega_videogen/1234567890/20261102/xxx.mp4?signature=example"

},

"usage": {

"total_seconds": 5,

"input_seconds": 0,

"output_seconds": 5,

"input_image_count": 0,

"total_tokens": 50000,

"prompt_tokens": 0,

"completion_tokens": 50000

}

}

}
```

**异步提交成功：**

```
{

"task_id": "1234567890-AigcVideo-0123456789abcdef0123456789abcdef"

}
```

**错误响应：**

```
{

"error": {

"message": "invalid 'duration': 3 (must be 4~15 seconds)",

"type": "video_generation_user_error",

"code": "InvalidParameter"

}

}
```

## 查询任务结果

### 1. 接口描述

携带异步提交返回的 `task_id` 轮询任务状态与结果。

**接口：**

中国站：`GET https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/tasks/{task_id}`

国际站：`GET https://tokenhub-intl.tencentcloudmaas.com/v1/wand/vega-videos-rtc/tasks/{task_id}`

**说明：**

路径中的 `{task_id}` 即异步提交返回的 `task_id`。

查询任务须与提交任务使用同一地域的网关和同一个 API Key。

建议每 5 ~ 10 秒轮询一次，直到状态变为 `succeeded` 或 `failed`。

任务归属校验按 AppId 隔离；查询其他账号的任务会按任务不存在处理。

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| task\_id | 是 | string | 任务 ID（路径参数），即异步提交时返回的 `task_id`。 |

### 3. 请求示例

```
curl -X GET 'https://tokenhub.tencentmaas.com/v1/wand/vega-videos-rtc/tasks/YOUR_TASK_ID' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_TOKENHUB_KEY'
```

### 4. 输出参数

响应体为 `{"task": {...}}`，字段与同步生成响应中的 `task` 一致：

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| task.id | string | 任务 ID。 |
| task.model | string | 对客模型名。 |
| task.status | string | 任务状态：`running` / `succeeded` / `failed`。 |
| task.created\_at | integer | 任务创建时间，Unix 秒级时间戳。 |
| task.updated\_at | integer | 任务完成时间，Unix 秒级时间戳；未完成时可能为 `0`。 |
| task.resolution | string | 清晰度回显。 |
| task.duration | integer | 请求的视频时长（秒）。 |
| task.ratio | string | 实际使用的画面宽高比。 |
| task.content.url | string | 视频地址。仅 `status = succeeded` 时有效，其它状态为空字符串。 |
| task.usage | object | 用量信息。仅成功终态有值，运行中或失败时为零值。 |
| task.usage.total\_seconds | number | 总有效秒数。 |
| task.usage.input\_seconds | number | 输入侧有效秒数。 |
| task.usage.output\_seconds | number | 有效出片秒数。 |
| task.usage.input\_image\_count | integer | 输入图片数量。 |
| task.usage.total\_tokens | integer | 归一 token 数。 |
| task.usage.prompt\_tokens | integer | 固定为 `0`。 |
| task.usage.completion\_tokens | integer | 与 `total_tokens` 相同。 |
| task.error | string | 失败原因，仅 `status = failed` 时出现。 |

### 5. 响应示例

**生成中：**

```
{

"task": {

"id": "1234567890-AigcVideo-0123456789abcdef0123456789abcdef",

"model": "wand-vega-video-1.0-rtc",

"status": "running",

"created_at": 1762031234,

"updated_at": 0,

"resolution": "720P",

"duration": 5,

"ratio": "16:9",

"content": {

"url": ""

},

"usage": {

"total_seconds": 0,

"input_seconds": 0,

"output_seconds": 0,

"input_image_count": 0,

"total_tokens": 0,

"prompt_tokens": 0,

"completion_tokens": 0

}

}

}
```

**生成成功：**

```
{

"task": {

"id": "1234567890-AigcVideo-0123456789abcdef0123456789abcdef",

"model": "wand-vega-video-1.0-rtc",

"status": "succeeded",

"created_at": 1762031234,

"updated_at": 1762031280,

"resolution": "720P",

"duration": 5,

"ratio": "16:9",

"content": {

"url": "https://example.cos.ap-guangzhou.myqcloud.com/vega_videogen/1234567890/20261102/xxx.mp4?signature=example"

},

"usage": {

"total_seconds": 5,

"input_seconds": 0,

"output_seconds": 5,

"input_image_count": 0,

"total_tokens": 50000,

"prompt_tokens": 0,

"completion_tokens": 50000

}

}

}
```

**查询任务结果：异步任务生成失败（HTTP 200）：**

```
{

"task": {

"id": "1234567890-AigcVideo-0123456789abcdef0123456789abcdef",

"model": "wand-vega-video-1.0-rtc",

"status": "failed",

"created_at": 1762031234,

"updated_at": 1762031280,

"resolution": "720P",

"duration": 5,

"ratio": "16:9",

"content": {

"url": ""

},

"usage": {

"total_seconds": 0,

"input_seconds": 0,

"output_seconds": 0,

"input_image_count": 0,

"total_tokens": 0,

"prompt_tokens": 0,

"completion_tokens": 0

},

"error": "video generation failed"

}

}
```

**说明：**

当前版本中，异步任务在后台生成失败后，查询接口返回 HTTP 200 的 `task` 对象，通过 `task.status = failed` 表示失败，`task.error` 为字符串类型的失败原因；该场景不返回 `{"error":{...}}` 错误信封。请求级错误（提交失败、参数错误、同步生成失败、查询请求本身失败等）才返回非 2xx 的 `{"error":{...}}` 错误信封。

## 任务状态

|  |  |  |
| --- | --- | --- |
| status | 含义 | 处理建议 |
| running | 已受理，排队中或生成中 | 继续轮询。 |
| succeeded | 生成成功 | 从 `task.content.url` 获取视频地址。 |
| failed | 生成失败 | 停止轮询，查看 `task.error`，确认参数后重新提交。 |

**说明：**

同步接口成功时直接返回 `status = succeeded` 的完整 `task`；生成失败时同步接口直接返回 HTTP 错误响应，不会返回 `failed` 任务。

异步提交接口只负责受理并返回 `task_id`；后续生成失败体现在查询响应的 `status = failed` 与 `task.error` 中。

## 附录

### HTTP 错误响应

请求级错误（HTTP 非 2xx）统一采用扁平错误信封：

```
{

"error": {

"message": "错误原因",

"type": "video_generation_user_error",

"code": "InvalidParameter"

}

}
```

|  |  |  |
| --- | --- | --- |
| HTTP 状态码 | 错误码 code | 说明 |
| 400 | InvalidParameter | 请求参数非法：JSON 解析失败、缺少 `model` / `content` / `resolution`、`content` 中无非空 `text`、`duration` 不在 4 ~ 15、`enable_ir` 取值非法、或下游返回参数类 4xx 错误。 |
| 400 | InvalidParameter.UnsupportedFeature | 请求了暂不支持的功能。 |
| 401 | AuthFailure.MissingAuthorization | 未携带 Authorization 头。 |
| 401 | AuthFailure.InvalidAuthorization | API Key 无效或 TokenHub 身份信息缺失。 |
| 404 | ResourceNotFound.TaskId | 任务不存在，或任务不属于当前账号。 |
| 404 | InvalidParameter.UnsupportedFeature | 请求路径不受支持。 |
| 429 | LimitExceeded | 并发超限、排队已满或限流服务不可用。 |
| 502 | FailedOperation.VendorError | 模型服务生成失败、后处理失败或产物转存失败。 |
| 502 | FailedOperation.VendorTimeout | 模型服务生成超时。 |
| 503 | ResourceUnavailable.NoAvailableAccount | 当前无可用生成服务或账号不可用。 |
| 500 | InternalError | 服务内部错误，例如任务创建失败或响应序列化失败。 |

**说明：**

部分下游参数类 4xx 错误会保留下游真实 HTTP 状态码，同时错误码归一为 `InvalidParameter`。

下游错误原因会透出到 `error.message`，便于定位具体参数问题。

### 常见问题

#### 1. 同步接口和异步接口如何选择？

同步接口 `generation/sync` 会阻塞等待视频生成完成并直接返回完整 `task`，适合调用方能接受较长等待、希望一次拿到结果的场景。

异步接口 `generation/async` 立即返回 `task_id`，适合不能长时间保持 HTTP 连接、需要后续轮询结果的场景。

#### 2. 如何控制视频时长、清晰度和画面比例？

时长通过 `duration` 控制，支持 `4 ~ 15` 的整数秒。

清晰度通过 `resolution` 控制，支持 `480P`、`720P`、`1080P`。

画面比例通过 `ratio` 控制；不传时纯文生视频默认 `16:9`，携带图片素材时默认 `adaptive`。

#### 3. 首帧、尾帧和参考素材如何传入？

在 `content` 数组中增加对应 `type` 的对象，并通过 `role` 指定用途：

首帧：`"role": "first_frame"`

尾帧：`"role": "last_frame"`

参考图：`"role": "reference_image"`

参考视频：`"role": "reference_video"`（`type = video_url`）

参考音频：`"role": "reference_audio"`（`type = audio_url`）

#### 4. `enable_ir` 怎么设置？

`enable_ir` 控制提示词优化策略：

`0`：关闭提示词优化。

`1`：标准优化，默认值。

`2`：高级优化。

#### 5. 视频地址有效期多久？

视频地址为临时签名地址，默认有效期约 1 小时，具体以实际返回的签名地址为准。请生成成功后及时下载并转存。

#### 6. 查询任务返回 404 是什么原因？

请检查：

`task_id` 是否与提交接口返回的一致。

查询是否与提交使用同一地域的网关。

查询是否与提交使用同一 API Key 或同一账号。

任务是否存在或已过期。

#### 7. 参考视频和参考音频有哪些限制？

`first_frame` / `last_frame` 不能与 `reference_*` 混用。

参考图最多 9 张、参考视频最多 3 个、参考音频最多 3 个；`last_frame` 必须搭配 `first_frame`，参考音频必须搭配参考图或视频。

单个图片 ≤ 30 MB、视频 ≤ 50 MB、音频 ≤ 15 MB；素材需可公网访问并可正常解码；`reference_image` 宽高比需在 1:4 ~ 4:1 之间。

不满足要求时任务失败，具体原因见 `task.error`。

﻿

﻿

﻿

﻿

﻿