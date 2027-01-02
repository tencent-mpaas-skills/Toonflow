# Hy3D 3.6 flash 调用指南

## 简介

可根据输入文字和图片快速生成3D 模型，兼顾纹理贴图质量、细节表现及结构精度，适用于对生成效率有较高要求的应用场景。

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

默认提供 3 个并发，代表最多可同时处理 3 个已提交的任务，超出并发限制的任务需等待并发资源释放后才能开始处理。

并发任务数：表示在调用对应服务的时段内最大可运行的任务数。

## 接口文档

### 提交 Hy3D 生成极速版任务

#### 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 混元生3d 模型名称，默认为 hy-3d-3.6-flash。  示例值：hy-3d-3.6-flash |
| prompt | 否 | string | 文生3d，3d 内容的描述，支持中英文正向提示词。  最多支持1024个 utf-8 字符。  prompt、image\_url/image\_base64、multi\_view\_images 互斥，只能提供其一。  示例值：一只小猫 |
| image\_base64 | 否 | string | 输入图 base64 数据。  大小: 单边分辨率在 [128, 5000] 范围内，大小≤6m (因 base64编码后会大30%左右)。  格式: jpg，png，jpeg，webp。  image\_base64 和 image\_url 必填其一，且不能同时存在。image\_base64 须去掉 data:image/...base64前缀。  prompt、image\_url/image\_base64、multi\_view\_images 互斥，只能提供其一。  示例值：/9j/4QlQaHR0c...N6a2M5ZCI |
| image\_url | 否 | string | 输入图 url。  大小：单边分辨率在 [128, 5000] 范围内，大小＜10m。  格式：jpg，png，jpeg，webp。  image\_base64 和 image\_url 必填其一，且不能同时存在。image\_base64 须去掉 data:image/...base64前缀。  prompt、image\_url/image\_base64、multi\_view\_images 互斥，只能提供其一。  示例值：  https://cos.ap-guangzhou.myqcloud.com/image.jpg |
| multi\_view\_images | 否 | array of [view\_image](/document/product/1823/142355#d4f71551-ef11-42f2-901c-fc615b7ae122)﻿ | 多视角的模型图片，视角参考值：  front：正视图  left：左视图  right：右视图  back：后视图  top：顶视图  bottom：底视图  left\_front：左前45°视图  right\_front：右前45°视图  每个视角仅限制一张图片，除正视图外，必须至少提供一个其他视角。  视角：以物体自身朝向为准，例如面对镜头时，其左手侧在画面右侧，拍该侧即 left。  ﻿  prompt、image\_url/image\_base64、multi\_view\_images 互斥，只能提供其一。  图片分辨率限制：单边分辨率在 [128, 5000] 范围内。  支持图片格式：支持 jpg 或 png。  详情请参见 [multi\_view\_images](/document/product/1823/142355#d4f71551-ef11-42f2-901c-fc615b7ae122) 数据结构。 |
| generate\_type | 否 | string | 生成任务类型，默认 Normal。  Normal：生成带纹理的几何模型。  Geometry：生成不带纹理的几何模型（白模）。  不支持其他取值，枚举值区分大小写。  Geometry 时 enable\_pbr、seam\_less、tex\_res、tex\_fmt、bake\_lighting、ao\_strength 均不生效，传入后忽略。 |
| face\_count | 否 | int | 生成的目标面数，默认：2000000，生成几何模型的目标面数，该参数为建议值，范围是 [1000, 2000000]。 |
| face\_strict\_mode | 否 | bool | 是否按照目标面数强制生成，否则模型会根据几何误差调整面数。 |
| style | 否 | string | 3D 模型纹理风格，默认为空字符串 ""（不带风格），支持 qinghuaci、china\_style、sculpture、cartoon、cyberpunk。  仅文本输入支持，Normal、Geometry 均可用。  单图或多图输入不支持，传入时拒绝提交。 |
| enable\_pbr | 否 | bool | 是否生成 PBR 纹理结果，默认 false。  仅 generate\_type=Normal 时支持，generate\_type=Geometry 时不生效，传入后忽略。  false 不代表纯几何，纯几何由 generate\_type=Geometry 指定。  **说明：**  开启后生成的法线贴图采用 OpenGL 标准（+Y 向上）；金属度、粗糙度、法线贴图在渲染引擎中请按线性空间（Linear / 关闭 sRGB）采样。 |
| seam\_less | 否 | bool | 生成纹理贴图偏好，true：优先减少接缝，false：优先保留细节，默认 false。  仅 generate\_type=Normal 时支持，generate\_type=Geometry 时不生效，传入后忽略。 |
| tex\_res | 否 | string | 生成纹理贴图分辨率，支持 2k、4k，默认 4k。  仅 generate\_type=Normal 时支持，generate\_type=Geometry 时不生效，传入后忽略。 |
| tex\_fmt | 否 | string | 生成纹理贴图格式，支持 png、jpeg、jpg、webp，默认 jpeg。  仅 generate\_type=Normal 时支持，generate\_type=Geometry 时不生效，传入后忽略。 |
| bake\_lighting | 否 | bool | 是否将输入图中的光照效果烘焙到贴图，默认为 false。  开启后，贴图会保留输入图中的光影，使外观更接近原图，关闭时，去除光照影响，生成固有色贴图。  仅 generate\_type=Normal 时支持，generate\_type=Geometry 时不生效，传入后忽略。 |
| ao\_strength | 否 | float | AO（环境光遮蔽）强度，范围为 [0, 1]，默认为 0  仅多图输入且 generate\_type=Normal 时支持，Normal 模式下单图或文本输入不支持，传入时拒绝提交 generate\_type=Geometry 时不生效，传入后忽略。 |
| render\_preview | 否 | bool | 是否生成预览图，默认 false  仅多图生几何（即「multi\_view\_images」+「Geometry」）情况下使用该参数生效。 |
| result\_format | 否 | string | 生成模型的格式，默认返回 OBJ、GLB 格式（generate\_type 选择 Geometry 时，默认返回 GLB 格式），可选值：OBJ、GLB、STL、FBX、USDZ。  注意：一次只能指定一种额外导出的目标格式，默认的基础格式文件仍会一并返回。  示例值：STL |

#### 输出参数

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 id（有效期24小时）。  示例值：1315932989749215232 |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。  定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型。3d 任务固定返回 3d\_job。 |
| created\_at | int | 任务创建时间。 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |

### 查询 Hy3D 生成极速版任务

#### 输入参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 描述 |
| model | 是 | string | 混元生3d 模型名称，默认为  hy-3d-3.6-flash  示例值： hy-3d-3.6-flash |
| id | 是 | string | 任务 id。  示例值：1357237233311637504 |

#### 输出参数

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。  定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型，3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| result\_credit\_consumed | integer | 本次任务消耗的积分数量。 |
| result\_credit\_details | string | 本次任务积分消耗明细。 |
| data | array of object | 生成结果列表，包含生成的 3d 模型文件及相关资源信息；  详情请参见 [data](/document/product/1823/142355#db411dc4-e3db-4174-96c9-182fa084c06e) 数据结构。 |

## 示例

### 提交 Hy3D 生成极速版任务

#### 输入示例

##### 单图输入请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-3.6-flash",

"image_url": "https://example.com/input.png"

}'
```

##### 多图请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-3.6-flash",

"multi_view_images": [

{

"view_type": "front",

"view_image_url": "https://example.com/front.png"

},

{

"view_type": "left",

"view_image_url": "https://example.com/left.png"

},

{

"view_type": "right",

"view_image_url": "https://example.com/right.png"

},

{

"view_type": "back",

"view_image_url": "https://example.com/back.png"

}

]

}'
```

#### 输出示例

##### 成功输出示例

```
{

"id": "1523957827474874368",

"request_id": "55bcd18d-30ee-407c-a569-b89da54ba622",

"object": "3d_job",

"created_at": 1797234259,

"status": "queued"

}
```

##### 失败输出示例

```
{

"status": "failed",

"error": {

"code": "FailedOperation.ImageDownloadError",

"message": "图片下载错误。",

"type": "api_error"

},

"object": "3d_job",

"request_id": "464f02f0-a2f2-4cde-8162-8079d63bc666",

"created_at": 1797234011

}
```

### 查询 Hy3D 生成极速版任务

#### 输入示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-3.6-flash",

"id": "1523957827474874368"

}'
```

#### 输出示例

##### 成功输出示例

```
{

"status": "completed",

"request_id": "a5c0bdba-8fa3-4728-a8ca-f9a4da006f56",

"data": [

{

"url": "https://ai3d-prod-125834*****a54ba622.obj",

"type": "obj"

},

{

"type": "glb",

"url": "https://ai3d-prod-1258344******da54ba622.glb"

},

{

"url": "https://ai3d-prod-1258*******54ba622_latent.png",

"type": "image"

},

{

"url": "https://ai3d-prod-1258344****9da54ba622.mtl",

"type": "mtl"

},

{

"url": "https://ai3d-prod-12583446***da54ba622.zip",

"type": "zip"

}

],

"result_credit_details": "{\\"default\\":25}",

"object": "3d_job",

"created_at": 1797234554,

"result_credit_consumed": 25

}
```

##### 失败输出示例

```
{

"request_id": "ba54c66e-ea67-4289-83e1-6c045fe4052e",

"created_at": 1797234348,

"status": "failed",

"error": {

"code": "FailedOperation.JobNotExist",

"message": "任务不存在。",

"type": "api_error"

},

"object": "3d_job"

}
```

## 数据结构

### multi\_view\_images

多视图参考图片

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| view\_type | 是 | string | 参考图片的视角类型。 |
| view\_image\_url | 是 | string | 对应视角参考图片的 URL 地址。 |

### data

生成结果对象

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| type | string | 生成结果文件类型。 type 为 obj 时实际下载 .zip；解压含 .obj 网格、.mtl 材质和贴图。开启 enable\_pbr=true 时，金属度、粗糙度、法线贴图包含在压缩包及 glb 文件中。  示例值：obj |
| url | string | 对应文件的下载 URL，有效期为24小时，请及时下载并转存至自有存储。 |

**说明：**

坐标系：输出模型默认采用右手坐标系，+Y 轴向上、+Z 轴朝正前方（同一任务产出的 OBJ 与 GLB 原始顶点坐标一致）。默认尺寸：生成模型默认已完成居中与尺度归一化（外接包围球半径约 0.6），且模型最低点贴合 Y = 0 平面。

﻿