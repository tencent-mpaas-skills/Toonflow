# AI 扩图调用指南

## 概述

﻿[**Tencent Cloud WAND（腾讯云音视频 AI）**](https://cloud.tencent.com/product/wand)是腾讯云音视频 AI 品牌，模型底座汇聚自研垂直 AI 模型与主流 SOTA 模型，叠加深度工程优化，已沉淀 100+ AI 应用与行业方案，覆盖多模态生成、理解、音频、编解码、画质增强与擦除等能力。**AI 扩图**基于 WAND-Vega-Image，以原图作为参考图，理解画面内容与风格，生成与原图自然衔接的扩展区域，并保持细节纹理的像素级还原，按指定宽高比或输出尺寸输出高清结果。支持 1:1、3:2、4:3、16:9、21:9 等常用画幅，灵活适配不同平台的尺寸要求。适用于电商主图、广告海报与社交媒体封面等场景。

**说明：**

本接口为**异步调用**：提交任务后立即返回 task\_id，需轮询查询接口获取处理结果。

### 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

**说明：**

下文所有示例中的 YOUR\_API\_KEY 均需替换为您自己的 API Key，鉴权方式为请求头 Authorization: Bearer YOUR\_API\_KEY。

### 调用流程

1. 提交任务：调用“发起 AI 扩图任务”接口，成功返回 `task_id`。

2. 查询结果：携带 `task_id` 调用“查询任务结果”接口，直至 `status` 为 `completed`，从 `output.file_url` 获取结果图片地址。

## 发起 AI 扩图任务

### 1. 接口描述

按目标宽高比与尺寸把输入图向外扩展并补全边缘。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/tool/image-outpainting`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| `image_url` | 是 | string | 输入图片地址，支持 http(s) 公网 URL 或 `data:image/...;base64,...` 形态。示例：`https://example.com/a.png` |
| `aspect_ratio` | 否 | string | 目标宽高比：`1:1`、`3:2`、`2:3`、`3:4`、`4:3`、`4:5`、`5:4`、`9:16`、`16:9`、`21:9`。 |
| `width` | 否 | integer | 输出宽度（像素），与 `height` 二选一或同时传入。有效范围：128-4096，宽高中的短边不能超过2048（最大4096x2048） |
| `height` | 否 | integer | 输出高度（像素），与 `width` 二选一或同时传入。有效范围：128-4096，宽高中的短边不能超过2048（最大4096x2048） |

### 3. 请求示例

#### 3.1 指定 aspect\_ratio + width（高度自动计算）

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/tool/image-outpainting' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"image_url": "https://example.com/a.png",

"aspect_ratio": "16:9",

"width": 1920

}'
```

#### 3.2 指定 aspect\_ratio + height（宽度自动计算）

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/tool/image-outpainting' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"image_url": "https://example.com/a.png",

"aspect_ratio": "16:9",

"height": 1080

}'
```

#### 3.3 指定 width + height（固定尺寸）

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/tool/image-outpainting' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"image_url": "https://example.com/a.png",

"width": 1920,

"height": 1080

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

"task_id": "1400000001-ProcessImageAsync-xxxxxxxx",

"status": "queued",

"request_id": "9f1c0b7e-e024-426a-bb00-839553cb58c9"

}
```

## 查询任务结果

### 1. 接口描述

查询 AI 扩图任务的执行状态与结果产物。提交后通过本接口轮询，直至 `status` 为 `completed` 或 `failed`。

**接口：** `GET https://tokenhub.tencentmaas.com/v1/wand/tool/image-outpainting/tasks/{task_id}`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| `task_id` | 是 | string | 路径参数。提交接口返回的任务 ID，需原样传入。 |

### 3. 请求示例

```
curl -X GET 'https://tokenhub.tencentmaas.com/v1/wand/tool/image-outpainting/tasks/1400000001-ProcessImageAsync-xxxxxxxx' \\

-H 'Authorization: Bearer YOUR_API_KEY'
```

### 4. 输出参数

|  |  |  |
| --- | --- | --- |
| 参数名 | 类型 | 描述 |
| `task_id` | string | 任务唯一标识。 |
| `status` | string | 任务状态：`queued` / `in_progress` / `completed` / `failed`。 |
| `progress` | integer | 处理进度，0~100。 |
| `output` | object | 结果产物，仅 `completed` 时返回。 |
| `output.file_url` | string | 结果图片地址，可直接下载或访问。 |
| `error` | object | 失败详情，仅 `failed` 时返回。 |
| `error.code` | string | 错误码，见“统一错误码”。 |
| `error.message` | string | 错误描述，用于排查，不建议用于程序逻辑判断。 |
| `request_id` | string | 唯一请求标识，排查问题时请携带。 |

### 5. 响应示例

**成功：**

```
{

"task_id": "1400000001-ProcessImageAsync-xxxxxxxx",

"status": "completed",

"progress": 100,

"output": {

"file_url": "https://XXXXXXX.png"

},

"request_id": "5c93e410-e024-426a-bb00-839553cb58c9"

}
```

**失败：**

```
{

"task_id": "1400000001-ProcessImageAsync-xxxxxxxx",

"status": "failed",

"progress": 100,

"error": {

"code": "InternalError",

"message": "internal error"

},

"request_id": "5c93e410-e024-426a-bb00-839553cb58c9"

}
```

## 附录

### 统一错误码

错误体统一为：

```
{"request_id": "9f1c0b7e-e024-426a-bb00-839553cb58c9", "error": {"message": "...", "type": "..."}}
```

|  |  |  |
| --- | --- | --- |
| HTTP | type | 含义 |
| 400 | `invalid_request_error` | 参数错误：`image_url` 缺失或格式非法、`aspect_ratio` / 宽高非法、JSON 解码失败、`task_id` 格式非法、任务不存在。按 `message` 修正请求后重试。 |
| 401 | `invalid_api_key` | API Key 缺失或无效，请检查请求头 `Authorization`。 |
| 404 | `not_found` | 请求路径不存在，请检查路径拼写。 |
| 405 | `method_not_allowed` | 请求方法不允许（提交需 POST、查询需 GET）。 |
| 429 | `rate_limit_exceeded` | 触发 QPS 限频（提交默认 20 QPS、查询默认 100 QPS），请降低频率后重试。 |
| 429 | `quota_exceeded` | 配额用尽，请稍后重试或申请提升配额。 |
| 500 | `server_error` | 服务内部错误，可重试；持续出现请携带 Request ID 提工单排查。 |

任务执行失败时，查询接口返回 `status: failed`，`error.code` 取值如下：

|  |  |
| --- | --- |
| 错误码 | 含义 |
| `InvalidParameterValue` | 参数不合法，请检查入参。 |
| `InternalError` | 服务内部错误，可重试；持续出现请携带 Request ID 提工单排查。 |

## 常见问题

#### **1. 提交返回 400，提示缺少 image\_url？**

`image_url` 为必填字段，请确认字段名拼写为 `image_url` 且值为非空字符串。

#### **2. aspect\_ratio 支持哪些取值？**

`1:1`、`3:2`、`2:3`、`3:4`、`4:3`、`4:5`、`5:4`、`9:16`、`16:9`、`21:9`。传入其它取值会返回 400。

#### **3. width 和 height 必须同时传吗？**

不必，二选一或同时传入均可；未传时会结合 `aspect_ratio` 计算输出尺寸。

#### **4. 扩图会裁掉原图内容吗？**

不会。扩图只向外补全边缘画面，原图内容保留。

#### **5. 生成结果图片链接会过期吗？**

会过期。结果链接为临时地址，有效期 24 小时。请务必在任务成功后 24 小时内完成下载或转存，超时链接将失效。

#### **6. 可以用同一个 task\_id 重复查询吗？**

可以。查询接口无副作用。

﻿