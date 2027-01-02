# Hy3D Texture 3.6 调用指南

## 简介

支持根据输入的3D 几何模型结合参考图片，智能生成细节丰富、质感细腻的高质量纹理贴图，提升3D 模型的视觉表现力与真实感。

## 对接说明

### 1. 获取 API Key

1. 进入 [API Key 管理](https://console.cloud.tencent.com/tokenhub/apikey) 页面，单击**创建 API Key**。操作详情请参见 [创建 API Key](https://cloud.tencent.com/document/product/1823/130090#40882178-aaf2-48c9-8559-dffc083a79bc)。

2. 创建完成后，请您务必**复制并妥善保管 API Key**，在后续配置到工具的流程中将会使用该信息。

﻿

**说明：**

每个账户的密钥都只能由当前账户查询，主账户的密钥信息对子账户不可见，子账户如果需要调用接口，需要使用账户自行创建密钥信息。

如果子账户没有办法创建，可能是没有权限创建密钥，需要主账户授权，主账户登录之后点击用户列表，在对应的子账户后面选择授权，会弹出关联策略的弹窗，输入授权策略名称之后搜索，选择对应的策略点击确认。

授权策略：QcloudTokenhubFullAccess

### 2. 并发额度

默认提供1个并发，代表最多能同时处理1个已提交的任务，上一个任务处理完毕后，才能开始处理下一个任务。

并发任务数：表示在调用对应服务的时段内最大可运行的任务数，该任务未完成时，无法提交下一个任务，该任务完成后，可提交下一个任务。

## 接口文档

### 提交混元3D 纹理生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 hy-3d-texture-3.6。  示例值：hy-3d-texture-3.6 |
| image | 否 | ﻿[image](/document/product/1823/141615#54ede794-7f29-4387-8da4-d6c311a3e328)﻿ | 图片 url，必须为 jpeg/jpg/png/webp 格式，分辨率大于128\*128，大小小于10mb。  image 和 multi\_view\_images 必填其一，且 image 和 multi\_view\_images 不能同时存在。  image：url（<10MB）和 base64（≤6MB）二选一；Base64 须去掉 data:image/...;base64, 前缀。 |
| file\_3d | 是 | ﻿[file\_3d](/document/product/1823/141615#0123d1dd-f59c-492a-aab3-97a5af339e04)﻿ | 3d 模型文件 url，大小小于50mb，可选值：obj，glb。 |
| multi\_view\_images | 否 | array of [view\_image](/document/product/1823/141615#1988a2a0-0392-4385-bf74-9a79c93a7cf8)﻿ | 多视角的模型图片，视角参考值：  front：正视图  left：左视图  right：右视图  back：后视图  top：顶视图  bottom：底视图  left\_front：左前45°视图  right\_front：右前45°视图  每个视角仅限制一张图片,front 必填， 其它角度至少一张。  视角：以物体自身朝向为准，例如面对镜头时，其左手侧在画面右侧，拍该侧即 left。  ﻿  多图模式仅支持传入图片 URL，所有图片大小总和不超过 8MB  图片分辨率限制：单边分辨率在 [128, 5000] 范围内。  支持图片格式：支持 jpg 或 png。  image 和 multi\_view\_images 必填其一，且 image 和 multi\_view\_images 不能同时存在。 |
| keep\_uv | 否 | boolean | 是否保持 uv，默认为 false。设置为 true 时，要求输入模型为单网格、单共享材质，且具有有效的 UV0。多子网格、多个 OBJ 或分组须先合并为单网格、单材质，也可保持 keep\_uv=false，由纹理接口重新展开 UV。  **说明：**  开启 keep\_uv=true 时，输入模型须自带有效且不重叠的单套 UV 坐标（例如经 hy-3d-uv-3.0 展开后的模型可直接开启），输出将保持原网格与 UV 不变；若输入模型无 UV，或包含多套互相重叠的材质 UV，请保持 false 由接口自动重新展开 UV。 |
| enable\_pbr | 否 | boolean | 是否启用基于物理的渲染 pbr，默认为 false。  **说明：**  默认 false 时仍会输出基础固有色贴图 pbr\_image；设为 true 后额外输出金属度（pbr\_metallic）、粗糙度（pbr\_roughness）与法线（pbr\_normal）贴图。 |
| seam\_less | 否 | boolean | 生成纹理贴图偏好，true：优先减少接缝，false ：优先保留细节，默认为 false 。 |
| texture\_resolution | 否 | string | 生成纹理贴图分辨率，支持 '2k'/'4k'/'8k'，默认为 '4k'。 |
| texture\_format | 否 | string | 纹理贴图格式：png、jpeg、jpg、webp，默认为 jpeg。 |
| add\_rma | 否 | boolean | 是否输出 rma 图，默认为 false。  仅 multi\_view\_images 模式支持。  **说明：**  输出的 pbr\_rma 合并贴图通道顺序固定为 R = Roughness（粗糙度）、G = Metallic（金属度）、B = AO（环境光遮蔽）（注意与 GLB 内嵌 glTF 标准材质贴图的 G=粗糙度、B=金属度区分）。 |
| occlusion\_strength | 否 | float | AO（环境光遮蔽）强度，范围为[0-1], 默认为 0。  仅 multi\_view\_images 模式支持。 |
| bake\_lighting | 否 | boolean | 是否将输入图中的光照效果烘焙到贴图，默认为 false。开启后，贴图会保留输入图中的光影，使外观更接近原图，关闭时，去除光照影响，生成固有色贴图。  仅 multi\_view\_images 模式支持。 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 ID，有效期24小时，用于查询结果。 |
| request\_id | string | 服务端生成的唯一请求 ID，用于定位问题。 |
| object | string | 返回对象类型，示例为 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| status | string | 任务状态：queued（等待中）、in\_progress（执行中）、completed（成功）、failed（失败）。 |

### 查询混元3D 纹理生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 hy-3d-texture-3.6。  示例值：hy-3d-texture-3.6 |
| id | 是 | string | 提交接口返回的任务 ID，示例值：xxxxx。 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| status | string | 任务状态：completed（成功）、failed（失败）、in\_progress（执行中）、queued（等待中）。 |
| request\_id | string | 服务端生成的唯一请求 ID，用于定位问题。 |
| object | string | 返回对象类型，3D 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| result\_credit\_consumed | integer | 本次任务消耗的积分数量。 |
| result\_credit\_details | string | 本次任务积分消耗明细。 |
| data | array of object | 生成结果列表，包含3D 资产文件及相关资源信息。 |
| data[].type | string | 返回的3D 模型文件或相关资源类型，包括 obj（OBJ 模型）、glb（GLB 模型）、image（图片）、texture\_image（纹理贴图）、mtl（材质文件）、zip（压缩包）、pbr\_image（基础颜色贴图）、pbr\_metallic（金属度贴图）、pbr\_roughness（粗糙度贴图）、pbr\_normal（法线贴图）、pbr\_rma（RMA 合并贴图）。 |
| data[].url | string | 生成的3D 资产文件下载 URL，有效期为24小时，请及时下载并转存至自有存储。 |

**说明：**

pbr\_normal 法线贴图采用 OpenGL 标准（+Y 向上，导入 Unreal Engine、3ds Max 等 DirectX -Y 环境时请勾选翻转绿通道）；颜色贴图（texture\_image、pbr\_image）按 sRGB 采样，物理通道贴图（pbr\_metallic、pbr\_roughness、pbr\_normal、pbr\_rma）在渲染引擎中请按线性空间（Linear / 关闭 sRGB）采样。

### 数据结构

#### image

输入图

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| base64 | 否 | string | 输入图的 base64编码数据，url、base64 必填其一。 |
| url | 否 | string | 输入图的 url 地址，url、base64 必填其一。 |

#### file\_3d

输入3D 模型文件对象。

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 描述 |
| type | 否 | string | 3D 模型文件类型，可选值：obj，glb。  示例值：glb |
| url | 是 | string | 3D 模型文件地址。 |

#### view\_image

多视图参考图片

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| view\_type | 是 | string | 参考图片的视角类型。  视角参考值：  front：正视图  left：左视图  right：右视图  back：后视图  top：顶视图  bottom：底视图  left\_front：左前45°视图  right\_front：右前45°视图  示例值：front |
| view\_image\_url | 是 | string | 对应视角参考图片的 URL 地址。 |

## 示例

### 提交混元3D 纹理生成任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-texture-3.6",

"file_3d": {

"url": "https://example.com/model.glb"

},

"image": {

"url": "https://example.com/image.jpg"

},

"enable_pbr": false,

"keep_uv": false,

"seam_less": false,

"texture_format": "jpeg",

"texture_resolution": "4k"

}'
```

**输出示例**

```
{

"created_at": 1795743200,

"id": "<JOB_ID>",

"object": "3d_job",

"request_id": "<REQUEST_ID>",

"status": "queued"

}
```

### 查询混元3D 纹理生成任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-texture-3.6",

"id": "<JOB_ID>"

}'
```

**输出示例**

```
{

"created_at": 1795743300,

"data": [

{

"type": "obj",

"url": "https://example.com/model.obj"

},

{

"type": "glb",

"url": "https://example.com/model.glb"

},

{

"type": "image",

"url": "https://example.com/model_latent.png"

},

{

"type": "texture_image",

"url": "https://example.com/model_texture.jpeg"

},

{

"type": "mtl",

"url": "https://example.com/model.mtl"

},

{

"type": "zip",

"url": "https://example.com/model.zip"

},

{

"type": "pbr_image",

"url": "https://example.com/model_pbr_basecolor.jpeg"

}

],

"object": "3d_job",

"request_id": "<REQUEST_ID>",

"status": "completed",

"result_credit_consumed": 20,

"result_credit_details": "{\\"tex_res4k\\":20}"

}
```

﻿

﻿

﻿

﻿