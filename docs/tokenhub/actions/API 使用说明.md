# API 使用说明

## 概述

大模型服务平台 TokenHub 兼容 **OpenAI API、Anthropic API 协议**，可直接使用 OpenAI SDK 快速接入。

## 接口域名

针对不同的地域，平台提供了不同的接入地址，以便于为您提供最稳定的接入。默认接入地址如下：

**注意：**

请根据服务开通的地域选择对应的接口地址，不支持跨地域、跨站点调用服务。

|  |  |  |
| --- | --- | --- |
| 地域 | 接口地址 | 资源调度范围 |
| 广州 | `https://tokenhub.tencentmaas.com` | 中国大陆 |
| 新加坡 | `https://tokenhub-intl.tencentmaas.com` | 全球 |

同时平台提供了备用接入地址以确保异常情况下用户能顺利接入，当默认地址不可用时，您可以尝试切换为以下接入地址：

|  |  |  |
| --- | --- | --- |
| 地域 | 接口地址 | 资源调度范围 |
| 广州 | `https://tokenhub.tencentmaas.cn` | 中国大陆 |
| 新加坡 | `https://tokenhub-intl.tencentmaas.cn` | 全球 |

## 鉴权方式

根据不同的协议，使用 [API KEY](https://console.cloud.tencent.com/tokenhub/apikey) 进行鉴权：

OpenAI Chat / Responses 路径：`Authorization: Bearer YOUR_API_KEY`

Anthropic Messages 路径：`x-api-key: YOUR_API_KEY`

## 查询模型列表

您可以通过 `GET /v1/models` 接口查询当前平台支持的模型范围。该接口兼容 OpenAI API 协议，返回平台当前可调用的全部模型列表及其状态，模型 ID 即为调用推理接口时 `model` 参数需传入的值。

**注意：**

调用 `/v1/models` 需在请求头中传入 API KEY 进行鉴权（`Authorization: Bearer <API KEY>`）；未携带认证信息或 API KEY 无效时，接口将返回 HTTP 401 错误。

### 请求示例

```
curl https://tokenhub.tencentmaas.com/v1/models \\

-H "Authorization: Bearer $TOKENHUB_API_KEY"
```

### 响应示例

```
{

"object": "list",

"data": [

{

"id": "hy4",

"object": "model",

"name": "hy4",

"created": 1783267200,

"status": "online"

},

{

"id": "deepseek-v4-pro",

"object": "model",

"name": "DeepSeek-V4-Pro",

"created": 1776960000,

"status": "online"

}

]

}
```

### 响应参数说明

|  |  |  |
| --- | --- | --- |
| 参数 | 类型 | 说明 |
| object | String | 固定为 `list`，表示返回的是模型列表。 |
| data | Array | 模型对象数组，每个元素代表一个可用模型。 |
| data[].id | String | 模型 ID，调用推理接口时 `model` 参数需传入该值。 |
| data[].object | String | 对象类型，固定为 `model`。 |
| data[].name | String | 模型展示名称。 |
| data[].created | Integer | 模型创建时间（Unix 时间戳，单位：秒）。 |
| data[].status | String | 模型状态，如 `online`（在线）、`pre-offline`（即将下线）。 |

## 模型调用方式

|  |  |  |
| --- | --- | --- |
| 模型名称 | model 参数值 | API 调用指引 |
| Hy4.1 flash | hy4-flash | 详细调用参数可参见 [语言模型调用概览](/document/product/1823/130079)。 |
| Hy4 | hy4 | ﻿ |
| Hy3 | hy3 | ﻿ |
| Hy-MT3-Pro | hy-mt3-pro  hy-mt2-pro | ﻿ |
| Hy-MT3-Plus | hy-mt3-plus  hy-mt2-plus | ﻿ |
| Hy-MT3-Lite | hy-mt3-lite  hy-mt2-lite | ﻿ |
| Hy-Role-Latest | hunyuan-role-latest | ﻿ |
| Hy-Role | hy-role | ﻿ |
| DeepSeek-V4.1-Flash-1017 原厂直供 | deepseek/deepseek-flash | ﻿ |
| DeepSeek-V4-Pro 0813 正式版 原厂直供 | deepseek-v4-pro-202606  deepseek/deepseek-v4-pro-0813  deepseek/deepseek-v4-pro | ﻿ |
| DeepSeek-V4.1-Flash-1017 | deepseek-v4.1-flash-1017 | ﻿ |
| DeepSeek-V4.1-Flash | deepseek-v4.1-flash | ﻿ |
| DeepSeek-V4-Pro 0813 正式版 | deepseek-v4-pro-0813 | ﻿ |
| DeepSeek-V4-Pro | deepseek-v4-pro | ﻿ |
| GLM-5.4 | glm-5.4 | ﻿ |
| GLM-5.3 | glm-5.3 | ﻿ |
| GLM-5.3-Flash | glm-5.3-flash | ﻿ |
| GLM-5.3-FlashX | glm-5.3-flashx | ﻿ |
| GLM-5.2 | glm-5.2 | ﻿ |
| Kimi K3.1 Pro HighSpeed | kimi-k3.1-pro-highspeed | ﻿ |
| Kimi K3.1 Pro | kimi-k3.1-pro | ﻿ |
| Kimi K3 | kimi-k3 | ﻿ |
| Kimi K2.8 Preview | kimi-k2.8-preview | ﻿ |
| Kimi K2.7 Code HighSpeed | kimi-k2.7-code-highspeed | ﻿ |
| Kimi K2.7 Code | kimi-k2.7-code | ﻿ |
| Kimi-K2.6 | kimi-k2.6 | ﻿ |
| MiniMax-M4-Highspeed | minimax-m4-highspeed | ﻿ |
| MiniMax-M4 | minimax-m4 | ﻿ |
| MiniMax-M3.1-Flash | minimax-m3.1-flash | ﻿ |
| MiniMax-M3 | minimax-m3 | ﻿ |
| MiMo-V2.6-Pro | mimo-v2.6-pro | ﻿ |
| MiMo-V2.6-Flash | mimo-v2.6-flash | ﻿ |
| Step 5 | step-5 | ﻿ |
| Step 5 Preview | step-5-preview | ﻿ |
| Hy-Image-3.5 | hy-image-v3.5 | 详细调用参数可参见 [图像生成模型调用概览](/document/product/1823/135744)。 |
| Hy-Image-3.0 | hy-image-v3 | ﻿ |
| Vidu-Image-q2 | vidu-image-q2 | ﻿ |
| Hy-Video-v1.5 | hy-video-v1.5 | 详细调用参数可参见 [视频生成模型调用概览](/document/product/1823/135738)。 |
| PixVerse-Video-v6 | pixverse-video-v6.0 | ﻿ |
| Kling-Video-V3 | kling-video-v3 | ﻿ |
| MiniMax-Video-H3 | minimax-video-h3 | ﻿ |
| Hy3D 3.6 | hy-3d-3.6 | 详细调用参数可参见 [混元生3D 调用指南](/document/product/1823/130082)。 |
| Hy3D 3.6 flash | hy-3d-3.6-flash | ﻿ |
| Hy3D 3.1 | hy-3d-3.1 | ﻿ |
| Hy3D 3.0 | hy-3d-3.0 | ﻿ |
| Hy3D Express | hy-3d-express | ﻿ |
| Hy3D Component | hy-3d-component | ﻿ |
| Hy3D Format | hy-3d-format | ﻿ |
| Hy3D Motion | hy-3d-motion | ﻿ |
| Hy3D Retopology | hy-3d-retopology | ﻿ |
| Hy3D Rigging | hy-3d-rigging | ﻿ |
| Hy3D Texture | hy-3d-texture | ﻿ |
| Hy3D Texture 3.6 | hy-3d-texture-3.6 | hy-3d-texture-3.6 |
| Hy3D Texture 3.6 flash | hy-3d-texture-3.6-flash | ﻿ |
| Hy3D UV | hy-3d-uv | ﻿ |
| Hy3D UV 3.0 | hy-3d-uv-3.0 | hy-3d-uv-3.0 |
| Hy3D UV 4.0 | hy-3d-uv-4.0 | ﻿ |
| Hy3D Polygen Mesh | hy-3d-polygen-mesh | ﻿ |
| Hy3D Polygen Image | hy-3d-polygen-image | ﻿ |
| Hy3D Polygen Mesh 3.0 | hy-3d-polygen-mesh-3.0 | ﻿ |
| Hy3D Polygen Image 3.0 | hy-3d-polygen-image-3.0 | ﻿ |
| Hy3D Polygen Mesh 3.0 flash | hy-3d-polygen-flash-mesh-3.0 | ﻿ |
| Hy3D Polygen Image 3.0 flash | hy-3d-polygen-flash-image-3.0 | ﻿ |
| YT-VITA | youtu-vita | 详细调用参数可参见 [多模态理解](/document/product/1823/130988)。 |
| HY-Vision-2.0-Instruct | hy-vision-2.0-instruct | ﻿ |
| HY-Vision-1.5-Thinking | hunyuan-t1-vision-20250916 | ﻿ |
| HY-Vision-Video | hunyuan-turbos-vision-video-20250728 | ﻿ |
| Kinfra-Text-Embedding-0.6b | kinfra-text-embedding-0.6b | 详细调用参数可参见 [向量模型](/document/product/1823/133515)。 |
| Kinfra-Text-Embedding-4b | kinfra-text-embedding-4b | ﻿ |
| Kinfra-VL-Embedding-2b | kinfra-vl-embedding-2b | ﻿ |
| Kinfra-VL-Embedding-8b | kinfra-vl-embedding-8b | ﻿ |

## 异常处理

API 报错请参见 [API 错误码说明](/document/product/1823/131595)。

﻿