# Rodin-Gen-3D-2.5 调用指南

## 简介

rodin-gen-3d-2.5接口，根据输入的图片或文本智能生成高质量3D 模型。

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

默认提供 3 个并发，代表最多可同时处理 3 个已提交的任务，超出并发限制的任务需等待前面的任务处理完成后才能开始处理。

并发任务数：表示在调用对应服务的时段内最大可运行的任务数，该任务未完成时，无法提交下一个任务，该任务完成后，可提交下一个任务。

## 接口文档

### 提交3D 生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 rodin-gen-3d-2.5。  示例值：rodin-gen-3d-2.5 |
| images | 条件必选 | array<string> | 用于生成的图片，最多 5 张。请求体中的上传顺序会被保留。Image-to-3D 至少需要一张图片，Text-to-3D 不提交此字段。  支持 jpeg/jpg/png/webp，分辨率须大于128×128，单张小于10MB。  images 和 prompt 必填其一，且 prompt 和 images 不能同时存在。 |
| prompt | 条件必选 | string | 用于指导生成的文本提示，最大1024字符。  Text-to-3D 必填；Image-to-3D 可选。提示词会先生成图片，因此纯文本请求也可能返回 IMAGE\_CONTENT\_VIOLATION。  images 和 prompt 必填其一，且 prompt 和 images 不能同时存在。 |
| soft | 否 | bool | 在不改变生成 tier 的情况下，为最终的几何体生成提示添加平滑边缘，默认为 false。 |
| detail\_level | 否 | int | 控制使用 RGB 图像条件化的最终几何优化阶段数量。数值越高，保留的视觉细节越多。若省略，则使用默认的优化路径，取值范围：[1, 3]。 |
| tier | 是 | string | 请选择并显式传入 Gen-2.5 档位。（默认）  可选：Gen-2.5-Extreme-Low、Gen-2.5-Low、Gen-2.5-Medium、Gen-2.5-High、Gen-2.5-Extreme-High。 |
| mesh\_mode | 否 | string | 控制生成模型的拓扑结构，Raw 表示三角面拓扑，Quad 表示四边面拓扑。  默认值取决于所选的 tier：Gen-2.5 tiers 默认使用 Raw，其他 tiers 默认使用 Quad，可选：Quad、Raw。 |
| quad\_normal | 否 | bool | 在网格细化过程中，将高分辨率几何细节烘焙为法线贴图，为默认 false。 |
| geometry\_file\_format | 否 | string | 控制生成模型的文件格式，默认为 glb，可选： glb、usdz、fbx、obj、stl。 |
| texture\_mode | 否 | string | 生成模型的纹理模式，可选：legacy、extreme-low、low、medium、high、extreme-high，默认值取决于所选的 tier。  较高的模式通常会产生更丰富、更高分辨率的纹理细节，但耗时更长且可能影响计费。  legacy：使用旧版纹理管线。  extreme-high：可生成最高 12K 纹理。 |
| material | 否 | string | 材质类型，默认为 PBR，可选：PBR、Shaded、All、Hybrid、None。  PBR：基于物理渲染的材质，包含基础色贴图、金属度贴图、法线贴图和粗糙度贴图。  Shaded：包含烘焙光照的基础色贴图。  All：同时包含 PBR 和 Shaded 材质。 |
| quality | 否 | string | Gen-2.5 的预设目标面数，默认为 medium，可选：high、medium、low、extra-low  。映射取决于 mesh\_mode：  Quad：high 50000、medium 18000、low 8000、extra-low 4000。  Raw：high 1000000、medium 500000、low 60000、extra-low 20000。 |
| quality\_override | 否 | int | Gen-2.5 的自定义目标面数，取值范围为 500 到 2000000，提交后优先于 quality。  Gen-2.5-High 和 Gen-2.5-Extreme-High 最高支持 2000000；其他 Gen-2.5 tier 最高支持 1000000。Quad 模式另有 200000 的上限。  取值范围：[500, 2000000] |
| seed | 否 | int | 随机种子，范围0～65535。 |
| bbox\_condition | 否 | array<int> | 控制生成模型的最大尺寸。请严格按宽度（X 轴）、高度（Y 轴）、长度（Z 轴）的 (x, y, z) 顺序提供三个整数。  Items3 <= items <= 3 |
| addons | 否 | array<string> | 将 pack 纹理从 2K 升级到 4K。对于 Gen-2.5，HighPack 不会改变几何体，也不会额外生成高模。 |
| TAPose | 否 | bool | 对于类人型模型，使用适合动画的 T-pose 或 A-pose 参考姿态生成结果，默认为 false。 |
| use\_original\_alpha | 否 | bool | 是否使用原始 alpha 通道。默认为 false。当原图无有效的 alpha 通道时，此参数无效。 |
| preview\_render | 否 | bool | 是否生成预览，默认为 false。 |
| is\_symmetric | 否 | string | 用于生成几何体的对称性设置，默认为 unknown，可选：symmetric、balanced、asymmetric、unknown。  对于应左右镜像的对象，使用“symmetric”；对于姿态或不规则对象，使用“asymmetric”；对于主要对称但需保留细微自然差异的对象，使用“balanced”；使用“unknown”让系统根据提示和输入图像推断模式。 |
| image\_label | 否 | array<string> | 上传的每个图像的查看方向标签，位置匹配到图像。默认值为 ?，列表会填充到图像数量。提交的标签数量不能超过图像数量。超出上传图片数量时，会返回错误 IMAGE\_LABEL\_LENGTH\_TOO\_LONG。支持的方向标签有：  Front：F  Front-Left：FL  Front-Right：FR  Back：B  Back-Left：BL  Back-Right：BR  Left：L  Right：R  Up：U  Down：D  Unknown：? |
| hd\_texture | 否 | bool | 启用额外的纹理超分辨率和增强处理步骤，默认为 false。这可以提升细节清晰度，但也可能引入伪影。该功能不会决定最终的 2K 或 4K 打包分辨率； |
| uhd\_texture | 否 | bool | 对纹理细节进行额外锐化，可提升细节感知效果，但也可能引入伪影，默认为 false。此参数可能会影响贴图分辨率。 |
| is\_micro | 否 | bool | 是否生成微小的表面细节，默认为 false。仅当 tier 为 Gen-2.5-Extreme-High 时允许；其他档位将被拒绝并返回 INVALID\_REQUEST。 |
| geometry\_instruct\_mode | 否 | string | 选择几何生成策略，默认为 creative，可选：faithful、creative。creative 会采用更丰富或更具创意的结构，对输入的严格性要求较低；faithful 则更贴近提供的图像和提示。可用性取决于所选 tier。 |
| texture\_delight | 否 | bool | 如果为 true，在生成纹理前会从纹理参考图像中移除高光和烘焙光照，以减少生成材质中的光照伪影，默认为 false。 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 ID，有效期24小时，用于查询任务状态。  示例值：1315932989749215232 |
| object | string | 返回对象类型，3D 任务固定为 3d\_job。 |
| created\_at | int | 任务创建时间（Unix 时间戳）。 |
| status | string | 任务状态。提交成功时为 queued。 |
| request\_id | string | 请求追踪 ID，用于定位问题。 |

### 查询3D 生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称。默认为 rodin-gen-3d-2.5。  示例值：rodin-gen-3d-2.5 |
| id | 是 | string | 提交接口返回的任务 ID。  示例值：1315932989749215232 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| request\_id | string | 请求追踪 ID，用于定位问题。 |
| object | string | 返回对象类型，3D 任务固定为 3d\_job。 |
| created\_at | int | 任务创建时间（Unix 时间戳）。 |
| status | string | 任务状态：queued（等待中）、in\_progress（执行中）、completed（任务成功）、failed（任务失败）。 |
| data | array | 生成结果文件列表，仅 completed 状态返回。 |
| data[n].name | string | 文件名称，如 model.glb。 |
| data[n].url | string | 文件下载 URL，有效期1天。 |
| error | object | 错误信息，仅 failed 状态返回。 |
| error.code | string | 错误码。 |
| error.message | string | 错误信息。 |
| error.type | string | 错误类型。 |

## 示例

### 提交3D 生成任务

**输入示例**

```
curl --location --request POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

--header "Authorization: Bearer YOUR_API_KEY" \\

--header 'Content-Type: application/json' \\

--data-raw '{

"model": "rodin-gen-3d-2.5",

"tier": "Gen-2.5-Medium",

"images": [

"https://example.com/input.png"

]

}'
```

**输出示例**

```
{

"created_at": 1791431478,

"id": "<JOB_ID>",

"object": "3d_job",

"request_id": "<REQUEST_ID>",

"status": "queued"

}
```

### 查询3D 生成任务

**输入示例**

```
curl --location --request POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

--header "Authorization: Bearer YOUR_API_KEY" \\

--header 'Content-Type: application/json' \\

--data-raw '{

"model": "rodin-gen-3d-2.5",

"id": "<JOB_ID>"

}'
```

**输出示例**

```
{

"created_at": 1791431598,

"data": [

{

"name": "base_basic_pbr.glb",

"url": "https://example.com/base_basic_pbr.glb"

},

{

"name": "preview.webp",

"url": "https://example.com/preview.webp"

}

],

"object": "3d_job",

"request_id": "<REQUEST_ID>",

"status": "completed"

}
```

## ﻿

﻿