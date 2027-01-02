# Tripo-3D-Texture 调用指南

## 简介

为现有模型重新生成贴图。

## 对接说明

### 1. 获取 API Key

1. 进入 [API Key 管理](https://console.cloud.tencent.com/tokenhub/apikey) 页面，单击**创建 API Key**。操作详情请参见 [创建 API Key](https://cloud.tencent.com/document/product/1823/130090#40882178-aaf2-48c9-8559-dffc083a79bc)。

2. 创建完成后，请您务必**复制并妥善保管 API Key**，在后续配置到工具的流程中将会使用该信息。

﻿

**说明：**

每个账户的密钥都只能当前账户查询，主账户的密钥信息对子账户不可见，子账户如果需要调用接口，需要使用账户自行创建密钥信息。

如果子账户没有办法创建，可能是没有权限创建密钥，需要主账户授权，主账户登录之后点击用户列表，在对应的子账户后面选择授权，会弹出关联策略的弹窗，输入授权策略名称之后搜索，选择对应的策略点击确认。

授权策略：QcloudTokenhubFullAccess

### 2. 并发额度

默认提供 3 个并发，代表最多可同时处理 3 个已提交的任务，超出并发限制的任务需等待并发资源释放后才能开始处理。

并发任务数：表示在调用对应服务的时段内最大可运行的任务数。

## 接口文档

### 提交 Tripo 贴图生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 tripo-3d-texture。  示例值：tripo-3d-texture |
| texture\_version | 是 | string | 贴图模型版本，默认 v3.5-20260815。 |
| input | 是 | string | 模型来源。  支持 GLB、GLTF、FBX、OBJ、STL，最大 150 MB。  示例值：https://cos.ap-guangzhou.myqcloud.com/image.glb |
| texture\_prompt | 是（条件可选） | object | 贴图引导输入。如果模型是通过 Tripo 生成的则可选。  text / image / images 三者互斥，只能选其一（style\_image 可与 text 搭配）。  text：描述期望贴图风格的文本提示词。文本长度最多支持 4096 个字符。  示例： {"text": "磨损的皮革带划痕"}  style\_image：风格参考图片，仅可与 text 模式搭配使用。 接受 file\_token 或 url。建议分辨率：至少 256×256 px。  示例： {"text": "赛博朋克风格", "style\_image": {"url": "https://..."}}  image：单张参考图片用于贴图生成。接受 file\_token 或 URL。单张图片大小不超过 10 MB。图片宽、高均不超过 8192 像素，且总像素数不超过 16777216。  images：多角度参考图片，用于多视角贴图引导。支持两种写法：  view-key（推荐）：对象数组，每项仅含一个键 front / left / back / right；值为 URL、file\_token，或 {url} / {file\_token} / {object:{bucket,key}}。顺序无关，没有的视角直接省略即可。  示例： {"images": [{"front": "https://..."}, {"left": "file\_..."}]}  positional：4 个位置，顺序为 [正面, 左侧, 背面, 右侧]；缺失的视角传 null 或 "" 占位。  front（正面）必填，且至少提供 2 个视角。  说明：  text、image 和 images 三者互斥，只能选其一。  images：front（正面）必填，至少提供 2 个视角；同一数组内不可混用 view-key 与 positional 写法。  可选的 style\_image 可与 text 搭配使用，用于影响艺术风格。 |
| pbr | 否 | boolean | 启用 PBR 材质生成，默认为 true。 |
| texture\_seed | 否 | integer | 贴图生成的随机种子。使用相同种子将生成相同的贴图。若未设置，每次会使用随机种子。如需获取相同几何体但不同贴图的模型，请保持 model\_seed 不变并更改 texture\_seed。 |
| texture\_alignment | 否 | string | 贴图对齐优先级，默认为 original\_image。  original\_image：优先匹配输入图片的颜色。  geometry：优先匹配生成的几何体。 |
| texture\_quality | 否 | string | 贴图质量等级，默认为 standard。  fast：生成最快，以细节换速度；输出贴图尺寸与 standard 相同，积分与 standard 相同。  standard：质量与速度的平衡。  detailed：更高保真度，生成速度较慢。  extreme：8K 贴图，最高保真度。相比 detailed 额外消耗积分。 |
| part\_names | 否 | string[] | 来自之前网格分割任务的部件名称列表。如不填写，则对所有部件进行贴图。 |
| compress | 否 | string | 压缩类型。  geometry：meshopt 压缩，减小文件体积。 |
| bake | 否 | boolean | 将高级材质效果烘焙到基础贴图中，以提高兼容性，默认为 true。 |
| delight | 否 | boolean | 是否去除参考图片中的光照信息，默认值为 true。设置为 true 时去除光照信息，设置为 false 时保留原有明暗效果。 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 ID，有效期24小时，用于查询结果。 |
| request\_id | string | 服务端生成的唯一请求 ID，用于定位问题。 |
| object | string | 返回对象类型，3D 任务返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| status | string | 任务状态：queued（等待中）、in\_progress（执行中）、completed（成功）、failed（失败）。 |

### 查询 Tripo 贴图生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 tripo-3d-texture。  示例值：tripo-3d-texture |
| id | 是 | string | 提交接口返回的任务 ID。  示例值：1315932989749215232 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| status | string | 任务状态：completed（成功）、failed（失败）、in\_progress（执行中）、queued（等待中）。 |
| request\_id | string | 服务端生成的唯一请求 ID，用于定位问题。 |
| output | object | 任务完成时返回的贴图结果（TripoResult）。 |
| output.model\_url | string | 生成的3D 模型下载 URL。 |
| output.rendered\_image\_url | string | 生成的3D 模型渲染预览图 URL。 |
| output.type | string | 输出结果类型。 |
| input | string | 提交时的输入参数。 |
| object | string | 返回对象类型，3D 任务返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| completed\_at | integer | 任务完成时间。 |
| credits\_consumed | number | 当前任务实际消耗的积分数。 |

## 示例

### 提交 Tripo 贴图生成任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "tripo-3d-texture",

"input": "https://example.com/model.glb",

"texture_version": "v3.5-20260815",

"texture_prompt": {

"text": "磨损皮革与划痕"

},

"texture_quality": "standard"

}'
```

**输出示例**

```
{

"created_at": 1795500000,

"id": "<JOB_ID>",

"object": "3d_job",

"request_id": "<REQUEST_ID>",

"status": "queued"

}
```

### 查询 Tripo 贴图生成任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "tripo-3d-texture",

"id": "<JOB_ID>"

}'
```

**输出示例**

```
{

"created_at": 1795500000,

"input": "{\\"pbr\\":true,\\"bake\\":true,\\"texture\\":true,\\"model_version\\":\\"v3.5-20260815\\",\\"texture_prompt\\":{\\"text\\":\\"磨损皮革与划痕\\"},\\"texture_quality\\":\\"standard\\",\\"original_model_id\\":\\"<UPSTREAM_ID>\\",\\"texture_alignment\\":\\"original_image\\"}",

"object": "3d_job",

"output": {

"model_url": "https://example.com/output.glb",

"rendered_image_url": "https://example.com/rendered.png",

"type": "texture_model"

},

"credits_consumed": 10,

"completed_at": 1795500060,

"request_id": "<REQUEST_ID>",

"status": "completed"

}
```

﻿

﻿

﻿

﻿