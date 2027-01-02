# 大模型图像美颜 Agent 调用指南

## 概述

﻿[**Tencent Cloud WAND（腾讯云音视频 AI）**](https://cloud.tencent.com/product/wand)是腾讯云音视频 AI 品牌，模型底座汇聚自研垂直 AI 模型与主流 SOTA 模型，叠加深度工程优化，已沉淀 100+ AI 应用与行业方案，覆盖多模态生成、理解、音频、编解码、画质增强与擦除等能力。大模型驱动的美颜 Agent，自动规划处理并保持五官、构图不变，按处理难度分档计费。

**说明：**

本接口为**异步调用**：提交任务后立即返回 task\_id，需轮询查询接口获取处理结果。

### 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

**说明：**

下文所有示例中的 YOUR\_API\_KEY 均需替换为您自己的 API Key，鉴权方式为请求头 Authorization: Bearer YOUR\_API\_KEY。

### 调用流程

1. 提交任务：调用 [发起图像美颜任务](/document/product/1823/142198#.E5.8F.91.E8.B5.B7.E5.9B.BE.E5.83.8F.E7.BE.8E.E9.A2.9C.E4.BB.BB.E5.8A.A1) 接口，成功返回 `task_id`。

2. 查询结果：携带 `task_id` 调用 [查询任务结果](/document/product/1823/142198#.E6.9F.A5.E8.AF.A2.E4.BB.BB.E5.8A.A1.E7.BB.93.E6.9E.9C) 接口，直至 `status` 为 `completed`，从 `output.file_url` 获取结果图片地址。

## 发起**大模型图像美颜 Agent** 任务

### 1. 接口描述

用自然语言描述美颜诉求，由 AI 执行。`prompt` 为必填。

**接口：** `POST https://tokenhub.tencentmaas.com/v1/wand/tool/image-beauty-1.0`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| `image_url` | 是 | string | 待美颜图片地址，支持 http(s) 公网 URL 或 `data:image/...;base64,...` 形态。  示例：`https://example.com/a.png` |
| `prompt` | 是 | string | 美颜诉求的自然语言描述，不能为空。示例：`皮肤磨平一些，整体提亮`。 |

### 3. 请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/tool/image-beauty-1.0' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"image_url": "https://example.com/a.png",

"prompt": "皮肤磨平一些，整体提亮"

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

查询图像美颜任务的执行状态与结果产物。提交后通过本接口轮询，直至 `status` 为 `completed` 或 `failed`。

**接口：** `GET https://tokenhub.tencentmaas.com/v1/wand/tool/image-beauty-1.0/tasks/{task_id}`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| `task_id` | 是 | string | 路径参数。提交接口返回的任务 ID，需原样传入。 |

### 3. 请求示例

```
curl -X GET 'https://tokenhub.tencentmaas.com/v1/wand/tool/image-beauty-1.0/tasks/1400000001-ProcessImageAsync-xxxxxxxx' \\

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
| `error.code` | string | 错误码，见 [统一错误码](/document/product/1823/142198#.E7.BB.9F.E4.B8.80.E9.94.99.E8.AF.AF.E7.A0.81)。 |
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
| 400 | `invalid_request_error` | 参数错误：`image_url` 缺失或格式非法、`prompt` 缺失、JSON 解码失败、`task_id` 格式非法、任务不存在。按 `message` 修正请求后重试。 |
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
| `InvalidParameterValue` | 参数不合法（如 `prompt` 无法识别美颜诉求），请检查入参。 |
| `InternalError` | 服务内部错误，可重试；持续出现请携带 Request ID 提工单排查。 |

## 常见问题

#### **1. 需要传具体的美颜参数吗？**

不需要。用 `prompt` 以自然语言描述诉求即可（如“皮肤磨平一些，整体提亮”），无需指定磨皮强度、滤镜等数值参数。

#### **2. 提交返回 400，提示缺少 prompt？**

`prompt` 为必填字段，请传入非空的美颜诉求描述。

#### **3. 对非人像图片调用会怎样？**

本能力面向人像场景，画面中无明显人像时处理效果有限。

#### **4. 生成结果图片链接会过期吗？**

会过期。结果链接为临时地址，有效期 24 小时。请务必在任务成功后 24 小时内完成下载或转存，超时链接将失效。

#### **5. 可以用同一个 task\_id 重复查询吗？**

可以。查询接口无副作用。

﻿