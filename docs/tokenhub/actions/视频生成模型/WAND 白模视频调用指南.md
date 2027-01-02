# WAND 白模视频调用指南

﻿[Tencent Cloud WAND（腾讯云音视频 AI）](https://cloud.tencent.com/product/wand)是腾讯云面向音视频场景打造的 AI 能力品牌，WAND-Vega-Previs是面向视频生成提供的垂直场景化生成能力，提供两种生成模式：**文生白模**与**视频转白模**。

﻿

### 生成模式

白模视频生成支持**文生白模**与**视频转白模**两种模式：

|  |  |  |  |
| --- | --- | --- | --- |
| 模式 | 输入 | 适用场景 | 创建接口 |
| 文生白模 | 文本提示词、参考图片（如有）、Blender 工程文件（可选） | 先出白模确认站位与运镜，再参考生成成片，适用于短剧、漫剧等创作场景。 | `POST /v1/wand/videos/previs` |
| 视频转白模 | 源视频（必填）、文本提示词、骨架 Blender 文件（可选） | 将已有影视片段转成与原片逐帧对齐的白模视频，可作为训练数据，适用于视频模型训练场景。 | `POST /v1/wand/videos/previs/reconstruct` |

**说明：**

文生白模支持 pro / flash / lite 三个档位；视频转白模仅 pro 档位支持。

## 文生白模

在提供剧本或分镜后，生成纯几何体搭建的真实 3D 白模预演视频，主要作用于确定视频场景、人物站位、景别、结构比例与物体大小、运镜走向；确认效果后，再将白模视频作为参考视频生成成片。白模元素大多用简洁的几何体制作，例如人物用人偶或圆柱体代替，场景只保留墙体、楼梯、门、桌椅等主要结构，整体不做材质和光影。

#### 优势与适用场景

﻿

**人物站位明确：**人物位置、物体大小和拍摄角度稳定，避免站位漂移。

**空间关系稳定：**前后位置、距离和遮挡都有参考，防止场景偏移。

**可精准修改错误位置：**位置或镜头错误时，可精准修改对应白模细节。

**多镜头一致：**同个场景下不同机位输出的视频，仍可保持空间一致性。

﻿

**复杂空间：**如通过楼梯串联多楼层、通过走廊走向房间等场景。

**多人或多物体站位：**隔桌对坐、多人围站、人物被遮挡场景。

**需确定起点和终点：**上楼、穿门、绕柱，需先确定起点、终点和路线。

**运镜变化较大：**绕拍、跟拍、或从门外进入室内镜头。

**多镜头共用布局：**同一场景内需用到全景、近景和反打等拍摄镜头。

#### 创作流程

**提示词输入：**输入**剧本 / 分镜、参考图（如有），**进行白模视频生成（由云端渲染完成）。

**输出白模视频文件：**输出**白模视频、3D 文件、白模、白模交接文档，**如需再次编辑，可在多轮对话中直接描述调整内容，编辑修改 3D 文件。

**参考提示词扩写：**使用 **LLM 模型**或 **Agent** 进行参考视频提示词扩写。

**参考白模视频生成：**使用扩写后的参考视频提示词和白模视频提交至视频生成模型进行视频生成（仅支持可参考视频生成的视频生成模型）。

﻿

## 视频转白模

以一段已有影视片段为输入，将原片转为与原片时间同步、空间对应、镜头对应的白模视频与 Blender 工程，逐帧还原人物动作、运镜与场景，可直接作为视频模型的训练数据，也可在此白模基础上继续编辑 Blender 工程。适用于视频模型训练数据制作场景。

#### 模型优势

﻿

**逐帧镜头对齐：**起止帧、帧率、切镜时间点与原片对齐，逐帧对齐人物动作、运镜、场景。

**运镜动作还原：**还原推拉、环绕、跟拍、升降等运镜类型与加减速节奏，人物姿势、步态、朝向与前后遮挡与原片对应。

**空间结构完整：**简单还原前中后景与地面支撑，门窗、墙面、家具等关键物体在尺寸、位置、轮廓上与原片对应。

**批量任务并行：**白模在云端渲染，不占用本地算力，可多个任务同时提交、并行生成，批量产出白模视频与 Blender 工程，大幅缩短训练数据的制作周期、降低人力成本。

#### 创作流程

**上传参考视频：**上传一段实拍片段或样片，并输入还原要求的提示词；可选传入骨架 Blender 文件，不传则使用默认骨架。

**按原片还原白模：**模型按原片重建运镜、布景、遮挡、人物走位与表演，由云端渲染完成。

**视频模型训练：**白模视频可对齐原片人物动作、场景、运镜，作为视频模型的训练数据。

﻿

### 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

进入**在线推理 > 视觉模型**页面，搜索 wand-vega-previs-1.0 的 pro / flash / lite 并开启对应版本的后付费（视频转白模需开通 pro）。

**说明：**

下文所有示例中的 YOUR\_API\_KEY 均需替换为您自己的 API Key，鉴权方式为请求头 Authorization: Bearer YOUR\_API\_KEY。

### 调用流程

白模视频生成为耗时任务，接口采用异步调用模式，步骤如下：

1. **提交任务：**调用 `POST /v1/wand/videos/previs`（视频转白模调用 `POST /v1/wand/videos/previs/reconstruct`），成功返回 `task_id`。

2. **轮询结果：**携带 `task_id` 调用 `POST /v1/wand/videos/previs/query`，直至 `status` 为 `success` 或 `failed`，成功后从 `video_url` 获取视频地址、从 `blender_url` 获取 Blender 工程文件地址。

3. **多轮编辑：**如需在上一轮结果基础上继续修改，将上一轮的 `task_id` 填入下一次提交的 `settings.previous_task_id` 即可。

### 模型列表

|  |  |  |  |  |  |
| --- | --- | --- | --- | --- | --- |
| 模型名称 | model 参数值 | 支持输入 | 视频时长（秒） | 适用场景 | 输出产物 |
| WAND-Vega-Previs-1.0-pro | wand-vega-previs-1.0-pro | 文本、参考图片、Blender 工程文件、源视频（视频转白模） | 60s | 适合电影级、复杂场景的高质量视频生成，精细化打磨。 | MP4 视频、Blender 工程文件、预演描述（brief.md） |
| WAND-Vega-Previs-1.0-flash | wand-vega-previs-1.0-flash | 文本、参考图片、Blender 工程文件 | 60s | 适合短视频、短剧等简单场景生成，主打快速与空间/角色定位。 | MP4 视频、Blender 工程文件、预演描述（brief.md） |
| WAND-Vega-Previs-1.0-lite | wand-vega-previs-1.0-lite | 文本、参考图片 | 60s | 适合小空间对话、人物较少的场景，主打性价比和轻量化使用，Lite 版本输出仅提供白模视频。 | MP4 视频、预演描述（brief.md） |

**说明：**

视频时长、比例、分辨率均可在输入中用自然语言自定义，若不填则统一由服务智能生成。源视频输入仅 pro 档位支持，请参见 [视频转白模](/document/product/1823/141292#.E8.A7.86.E9.A2.91.E8.BD.AC.E7.99.BD.E6.A8.A1) 接口。

## 视频生成

### 1. 接口描述

提交一个白模视频生成任务。文生视频、参考生视频（参考图片 / Blender 工程）与多轮追问共用本接口，通过 contents 数组中元素的 type 以及 settings.previous\_task\_id 区分。

**接口：**`POST https://tokenhub.tencentmaas.com/v1/wand/videos/previs`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 模型名称。取值：wand-vega-previs-1.0-pro、wand-vega-previs-1.0-flash、wand-vega-previs-1.0-lite。 |
| contents | 是 | array[object] | 多模态输入数组，必须包含至少 1 个 type=text 元素（生成需要文本提示词）。详细见下方 contents 数组元素参数。 |
| settings | 否 | object | 生成设置。整体可缺省；未传等价于：首轮生成 + PRO 档位 + 默认画面比例。详细见下方 settings 对象字段。 |

#### contents 数组元素参数

`contents` 是一个按 `type` 区分的数组，每个元素结构如下：

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| type | 是 | string | 元素类型。取值：text、image\_url、blender\_url，传入其他值将返回 400。 |
| text | 是 | string | 文本提示词，必填，存在多个 text 元素时按数组顺序拼接为完整提示词，拼接后最大 100000 个字符。 |
| image\_url | 否 | string | 参考图地址，最多可传入 30 张图片，地址最多支持 2048 个字符。 |
| blender\_url | 否 | string | Blender 文件地址，最多传入一个，且仅支持在首次创建任务时传入，不支持在多轮编辑中传入，地址最多支持 2048 个字符。 |

#### settings 对象字段

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| settings.aspect\_ratio | 否 | string | 画面宽高比，建议取值形如 16:9、9:16、1:1。不传时按默认比例生成。最大 16 个字符，不可包含空格或控制字符，否则返回 400；不受支持的比例将按默认比例生成。 |
| settings.previous\_task\_id | 否 | string | 多轮追问时传入上一轮任务的 task\_id；不传表示首轮生成。最大 64 个字符。上一轮任务须为当前账号创建且已生成成功（status=success）。 |

**说明：**

多轮追问不继承上一轮的画面比例，如需保持一致，请在本轮重新传入 settings.aspect\_ratio。

### 3. 文生视频请求示例

仅凭文本提示词生成白模视频。`contents` 数组只包含 `type=text` 元素，未传 `settings` 时按默认画面比例生成。

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/videos/previs' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-d '{

"model": "wand-vega-previs-1.0-pro",

"contents": [

{

"type": "text",

"text": "一个机器人在雨夜街头慢慢走向镜头，镜头缓慢推近"

}

],

"settings": {

"aspect_ratio": "16:9"

}

}'
```

### 4. 参考生视频请求示例

以文本 + 参考图片 / Blender 工程文件的组合生成白模视频。在 `contents` 中传入 `type=image_url` 或 `type=blender_url` 元素。

**说明：**

至少包含 1 个 `type=text` 元素，用于描述镜头运动、人物动作等预演意图；素材地址需为公网可访问的 URL，暂不支持 Base64 内联。

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/videos/previs' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-d '{

"model": "wand-vega-previs-1.0-pro",

"contents": [

{

"type": "text",

"text": "参考图片的人物造型，在 Blender 场景中从门口走到窗边，镜头缓慢推近"

},

{

"type": "image_url",

"url": "https://example.com/character.png"

},

{

"type": "blender_url",

"url": "https://example.com/scene.blend"

}

],

"settings": {

"aspect_ratio": "9:16"

}

}'
```

### 5. 多轮追问请求示例

在上一轮生成结果的基础上继续修改。将上一轮提交返回的 `task_id` 填入 `settings.previous_task_id`，并在 `contents` 中描述本轮的修改要求。

**说明：**

上一轮任务须已生成成功（`status=success`），仍在生成中或已失败时返回 409；多轮追问返回新的 `task_id`，后续查询新 ID，不会覆盖原任务。

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/videos/previs' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-d '{

"model": "wand-vega-previs-1.0-pro",

"contents": [

{

"type": "text",

"text": "人物走快一点，镜头改成侧向跟拍"

}

],

"settings": {

"previous_task_id": "上一轮生成的task_id"

}

}'
```

### 6. 输出参数

创建接口为异步接口，仅返回任务标识，不含生成结果。

|  |  |  |
| --- | --- | --- |
| 参数名 | 类型 | 描述 |
| task\_id | string | 任务 ID，用于查询任务状态与多轮追问。 |
| request\_id | string | 本次请求 ID，用于跨系统日志关联。 |

### 7. 响应示例

```
{

"task_id": "1256342408-wand_vega_previs_1_0_pro-871172c43c0ae76a910b347b8ec",

"request_id": "ec7ba810-608d-4865-bd8c-e800ab4f585c"

}
```

**说明：**

task\_id 原样保存与传递即可，接入时不要依赖 ID 前缀或固定格式做校验。

## 视频转白模

### 1. 接口描述

提交一个视频转白模任务。将已有视频片段逐帧还原为与原片时间同步、空间对应、镜头对应的白模视频与 Blender 工程，作为视频模型的训练数据。

接口采用异步调用模式：提交成功返回 `task_id`，任务状态与产物地址通过“查询任务结果”接口获取。

**接口：**`POST https://tokenhub.tencentmaas.com/v1/wand/videos/previs/reconstruct`

**说明：**

仅 `wand-vega-previs-1.0-pro` 支持视频转白模；除接口地址与 `contents` 中新增的 `video_url` 元素外，请求参数、返回结构与查询流程与“视频生成”一致。

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 模型名称，固定取值为 `wand-vega-previs-1.0-pro`。 |
| contents | 是 | array[object] | 多模态输入数组，必须包含至少 1 个 `type=text` 元素与 1 个 `type=video_url` 元素。详细见下方 contents 数组元素参数。 |
| settings | 否 | object | 生成设置，字段与“视频生成”的 settings 对象一致。 |

#### contents 数组元素参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| type | 是 | string | 元素类型。取值：text、video\_url、blender\_url，传入其他值将返回 400。 |
| text | 是 | string | 文本提示词，`type=text` 时必填。建议直接描述还原要求，如“按原片重建运镜、布景、遮挡、人物走位与表演”。 |
| url | 是 | string | 资源地址，与 `type` 同层级。`type=video_url` 时为源视频地址，必填，须公网可访问且在执行期间持续有效；`type=blender_url` 时为骨架 Blender 文件地址，可选，不传时服务侧使用默认骨架。 |

### 3. 请求示例

传入文本提示词、骨架 Blender 文件与源视频三类片段，重建与原片对应的白模视频。

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/videos/previs/reconstruct' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-d '{

"model": "wand-vega-previs-1.0-pro",

"contents": [

{

"type": "text",

"text": "按原片重建运镜、布景、遮挡、人物走位与表演。"

},

{

"type": "blender_url",

"url": "https://example.com/scene.blend"

},

{

"type": "video_url",

"url": "https://example.com/source.mp4"

}

]

}'
```

### 4. 输出参数

与“视频生成”一致，创建响应返回 `task_id` 与 `request_id`；任务 `status` 为 `success` 后，从 `video_url` 获取白模视频地址，从 `blender_url` 获取 Blender 工程文件地址。

**说明：**

处理时间：视频转白模需逐帧理解原片并重建 3D 场景，单个任务耗时通常高于文本生成白模，请按长耗时任务设计轮询间隔与总超时。

源视频要求：链接须公网可访问；建议使用画面稳定、主体清晰的成片，运镜与走位越明确，重建效果越接近原片。

骨架文件可选：不传 `blender_url` 时服务侧使用默认骨架，可先用默认参数验证效果；对人物比例、机位有明确要求时再传入自定义骨架。

产物及时下载：白模视频与 Blender 工程请及时转存至自有存储，避免临时链接过期。

### 5. 与白模视频生成的差异

|  |  |  |
| --- | --- | --- |
| 对比项 | 视频生成 | 视频转白模 |
| 接口地址 | `POST /v1/wand/videos/previs` | `POST /v1/wand/videos/previs/reconstruct` |
| 支持模型 | pro / flash / lite | 仅 pro |
| contents 元素 | text、image\_url、blender\_url | text、video\_url、blender\_url |
| 查询接口 | `POST /v1/wand/videos/previs/query` | 同左，接口与调用方式一致 |

## 查询任务结果

### 1. 接口描述

按 `task_id` 查询白模视频生成、视频转白模与多轮追问任务的状态与产物地址。查询为 POST 接口，参数放在 JSON body 中，不是 URL 查询参数。

**接口：**`POST https://tokenhub.tencentmaas.com/v1/wand/videos/previs/query`

### 2. 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名 | 必选 | 类型 | 描述 |
| model | 是 | string | 与创建任务时一致，取值 wand-vega-previs-1.0-pro、wand-vega-previs-1.0-flash 或 wand-vega-previs-1.0-lite。 |
| task\_id | 是 | string | 创建接口返回的任务 ID。 |

### 3. 请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/videos/previs/query' \\

-H 'Content-Type: application/json' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-d '{

"model": "wand-vega-previs-1.0-pro",

"task_id": "1256342408-wand_vega_previs_1_0_pro-871172c43c0ae76a910b347b8ec"

}'
```

### 4. 输出参数

|  |  |  |
| --- | --- | --- |
| 参数名 | 类型 | 描述 |
| status | string | 任务状态：processing（生成中）/ success（成功）/ failed（失败）。 |
| video\_url | string | 白模视频（MP4）地址；任务未完成时为空字符串。 |
| blender\_url | string | Blender 工程文件地址；任务未完成时为空字符串。 |
| error\_message | string | 失败原因，仅 status=failed 时非空；成功响应可能不包含该字段，调用方应允许省略。 |

### 5. 响应示例

```
{

"status": "success",

"video_url": "https://example.cos.ap-guangzhou.myqcloud.com/out.mp4",

"blender_url": "https://example.cos.ap-guangzhou.myqcloud.com/scene.blend",

"brief_url": "https://example.cos.ap-guangzhou.myqcloud.com/brief.md",

"usage": {

"input_tokens": 135000,

"cached_read_tokens": 90000,

"cached_write_tokens": 28000,

"output_tokens": 3200

}

}
```

**说明：**

建议设置查询间隔与总超时，未完成时继续轮询，不要重复创建同一任务；产物地址为临时链接，请及时下载或转存。

## 附录

### 统一错误码

以下错误码对创建、视频转白模与查询三个接口通用。HTTP 请求错误与查询响应中的 `status=failed` 是两层结果，需要分别处理。

|  |  |  |
| --- | --- | --- |
| HTTP 状态码 | 含义 | 处理建议 |
| 400 | 参数错误：必填缺失、type 不支持、长度超限、model 取值不支持等。 | 检查 model 取值、contents 结构，以及 100000 字符文本上限与 2048 字符 URL 上限。 |
| 401 | API Key 未命中或已过期。 | 核对 Authorization 请求头与密钥有效性；不要在日志中打印密钥。 |
| 404 | 查询的任务不存在。 | 核对 task\_id 是否来自创建响应、是否正确传递。 |
| 409 | 上一轮任务尚未成功完成，不允许多轮追问。 | 先查询上一轮状态，仅在 success 后继续编辑。 |
| 500 | 能力未装配或服务端内部故障。 | 保留 request\_id / task\_id 与 HTTP 状态，联系接口提供方；不要盲目重复创建。 |

## 常见问题

#### 1. **视频转白模和文生白模有什么区别？**

文生白模根据文本 / 参考图从零生成场景；视频转白模以已有视频为参考，按原片逐帧还原运镜、布景、遮挡与人物走位，输入需包含 `type=video_url` 的源视频，且仅 pro 档位支持。

#### 2. **产物链接会过期吗？**

会，产物有效期为14天。白模视频与 Blender 工程请及时下载或转存至自有存储。

#### 3. **任务多久能出结果？**

白模视频为异步任务，视频转白模因需逐帧理解原片，耗时通常更长。请按长耗时任务设计轮询与超时，不要重复创建同一任务。

#### 4. 可以指定视频时长和分辨率吗？

支持，时长与分辨率统一可在文本输入中使用自然语言指定，请求中无需传入相关参数。

#### 5. 多轮追问会继承上一轮的场景吗？

会。每一轮输入均按本轮传入的 previous\_task\_id 指定的文件进行编辑。

﻿

﻿

### ﻿

﻿