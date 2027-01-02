# 视频 AI 翻译配音调用指南

## 概述

﻿[**Tencent Cloud WAND（腾讯云音视频 AI）**](https://cloud.tencent.com/product/wand)是腾讯云音视频 AI 品牌，模型底座汇聚自研垂直 AI 模型与主流 SOTA 模型，叠加深度工程优化，已沉淀 100+ AI 应用与行业方案，覆盖多模态生成、理解、音频、编解码、画质增强与擦除等能力。**视频 AI 翻译配音**基于 WAND-Vega-Audio，识别视频中的语音并翻译为多种语言，结合音色克隆生成目标语种配音，还原说话人的声音特征，一站式完成视频本地化。适用于短剧、影视剧集与在线课程等内容出海。

**说明：**

本接口为**异步调用**：提交任务后立即返回 task\_id，需轮询查询接口获取处理结果。译制包含识别、翻译、音色克隆与合成多个阶段，耗时较长。

### 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

**说明：**

下文所有示例中的 YOUR\_API\_KEY 均需替换为您自己的 API Key，鉴权方式为请求头 Authorization: Bearer YOUR\_API\_KEY。

### 调用流程

1. 提交任务：调用“发起视频 AI 翻译配音任务”接口，成功返回 `task_id`。

2. 查询结果：携带 `task_id` 调用“查询任务结果”接口，直至 `status` 为 `completed`，从 `output.file_url` 获取结果视频地址。

## 发起视频 AI 翻译配音任务

### 1. 接口描述

将源视频语音翻译为目标语言，并以原说话人音色重新配音，输出译制后的新视频。

源语言：自动检测，无需传入。

翻译与配音模型：由服务端按最优配置自动选择，无需传入。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/tool/dubbing`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| `video_url` | 是 | string | 输入视频地址，支持 http(s) 公网 URL 或 `data:video/...;base64,...` 形态，Base64 解码后不超过 20 MB。示例：`https://example.com/input.mp4` |
| `dst_language` | 是 | string | 译制目标语言（译文与配音使用的语言）。当前支持 `zh`（中文）、`en`（英文）；其它语言支持范围请提交工单确认。 |

### 3. 请求示例

**译制为英文：**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/tool/dubbing' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"video_url": "https://example.com/input_zh.mp4",

"dst_language": "en"

}'
```

**译制为中文：**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/tool/dubbing' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"video_url": "https://example.com/input_en.mp4",

"dst_language": "zh"

}'
```

### 4. 输出参数

|  |  |  |
| --- | --- | --- |
| 参数名 | 类型 | 描述 |
| `task_id` | string | 任务唯一标识，用于调用查询接口轮询。 |
| `status` | string | 任务状态。 |
| `request_id` | string | 唯一请求标识，排查问题时请携带。 |

### 5. 响应示例

```
{

"task_id": "1400000001-DubbingAsync-xxxxxxxx",

"status": "queued",

"request_id": "9f1c0b7e-e024-426a-bb00-839553cb58c9"

}
```

## 查询任务结果

### 1. 接口描述

查询视频译制任务的执行状态与结果产物。提交后通过本接口轮询，直至 `status` 为 `completed` 或 `failed`。

**接口：** `GET https://tokenhub.tencentmaas.com/v1/wand/tool/dubbing/tasks/{task_id}`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| `task_id` | 是 | string | 路径参数。提交接口返回的任务 ID，需原样传入。 |

### 3. 请求示例

```
curl -X GET 'https://tokenhub.tencentmaas.com/v1/wand/tool/dubbing/tasks/1400000001-DubbingAsync-xxxxxxxx' \\

-H 'Authorization: Bearer YOUR_API_KEY'
```

### 4. 输出参数

|  |  |  |
| --- | --- | --- |
| 参数名 | 类型 | 描述 |
| `task_id` | string | 任务唯一标识。 |
| `status` | string | 任务状态：`queued` / `in_progress` / `completed` / `failed`。 |
| `progress` | integer | 处理进度，0~100。译制任务处理中可能长时间保持 0 或变化较慢。 |
| `output` | object | 结果产物，仅 `completed` 时返回。 |
| `output.file_url` | string | 译制后的视频地址，可直接下载或播放。 |
| `error` | object | 失败详情，仅 `failed` 时返回。 |
| `error.code` | string | 错误码，见“统一错误码”。 |
| `error.message` | string | 错误描述，用于排查，不建议用于程序逻辑判断。 |
| `request_id` | string | 唯一请求标识，排查问题时请携带。 |

### 5. 响应示例

**处理中：**

```
{

"task_id": "1400000001-DubbingAsync-xxxxxxxx",

"status": "in_progress",

"progress": 0,

"request_id": "0a7d2c31-e024-426a-bb00-839553cb58c9"

}
```

**成功：**

```
{

"task_id": "1400000001-DubbingAsync-xxxxxxxx",

"status": "completed",

"progress": 100,

"output": {

"file_url": "https://xxxxxxx.mp4"

},

"request_id": "5c93e410-e024-426a-bb00-839553cb58c9"

}
```

**失败：**

```
{

"task_id": "1400000001-DubbingAsync-xxxxxxxx",

"status": "failed",

"progress": 0,

"error": {

"code": "FailedOperation",

"message": "Operation failed."

},

"request_id": "5c93e410-e024-426a-bb00-839553cb58c9"

}
```

## 附录

### 统一错误码

**提交接口错误**（HTTP 层）与**任务级错误**（查询接口 `error.code`）统一如下：

|  |  |  |
| --- | --- | --- |
| 错误码 | 错误信息 | 说明 |
| InvalidParameter | One or more parameters specified in the request are not valid. | 请求中存在一个或多个非法参数（含 `video_url` 缺失、`dst_language` 缺失、URL 格式非法、媒体类型不支持等）。请对照文档核对参数名、类型、取值范围后重试。 |
| MissingParameter | The request failed because it is missing %s parameter. | 请求缺少必填参数 %s（如 `dst_language`）。请补齐后重试。 |
| InvalidParameterValue.DstLanguage | The value of dst\_language is not supported. | `dst_language` 取值不受支持，请使用受支持的语言取值。 |
| SourceFileError | The source file could not be downloaded or decoded. | 源文件无法下载或解码：URL 不可访问、已过期、内容损坏、格式不支持或缺少可用音轨。请检查源地址与文件后重新提交。 |
| FailedOperation | Operation failed. | 译制处理失败（如语音识别或合成失败）。可重试；持续失败时请携带 Request ID 提工单排查。 |
| InternalError | The service encountered an unexpected internal error. Please retry later. | 服务内部出现未预期错误。可重试；持续复现时请携带 Request ID 提工单排查。 |
| Unauthorized | The API key is missing or invalid. | API Key 缺失或无效，请检查请求头 `Authorization`。 |
| InsufficientQuota | The account balance is insufficient. | 账号欠费或无有效套餐，请检查计费状态。 |
| Forbidden | The account is forbidden, frozen or recycled. | 账号被禁用、冻结或已回收，请联系客服。 |
| ResourceNotFound | The requested resource does not exist. | 请求路径或任务不存在，请检查路径与 `task_id` 拼写。 |
| RequestTooLarge | The request entity is larger than the limit allowed. | 请求体或内联 Base64 素材超过上限，请改用公网 URL 输入。 |
| TooManyRequests | The request rate limit has been exceeded. | 触发 QPS 限频或配额用尽，请降低频率后重试。 |

## 常见问题

#### **1. 需要指定源语言吗？**

不需要。源语言由服务端自动检测。若源视频为多语种混杂或人声极弱，识别与翻译效果可能下降。

#### **2. 输出视频的时长和画面会变吗？**

分辨率与时长保持与源视频一致，替换的是音轨（译制配音）。

#### **3. 任务耗时很久正常吗？**

译制包含语音识别、翻译、音色克隆与音频合成多个阶段，单任务通常数分钟起步，长视频更久。建议轮询总时长不少于 60 分钟；若超时仍非终态，请携带 `task_id` 与 `request_id` 提交工单。

#### **4. 源视频没有音轨会怎样？**

任务会失败。译制依赖源视频的语音轨，请确保输入包含可识别的人声。

#### **5. 生成结果视频链接会过期吗？**

会过期。结果链接为临时地址，有效期 24 小时。请务必在任务成功后 24 小时内完成下载或转存，超时链接将失效。

#### **6. 可以用同一个 task\_id 重复查询吗？**

可以。查询接口无副作用。

﻿