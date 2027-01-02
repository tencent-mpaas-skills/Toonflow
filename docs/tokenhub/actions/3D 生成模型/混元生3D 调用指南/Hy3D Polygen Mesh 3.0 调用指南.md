# Hy3D Polygen Mesh 3.0 调用指南

## 简介

基于输入的3D 模型，生成拓扑结构优化、布线精细规整的低面片3D 模型。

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

### 提交智能减面生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 hy-3d-polygen-mesh-3.0。  示例值：hy-3d-polygen-mesh-3.0 |
| glb\_url | 否 | string | 高面数的 glb 格式的 3d 模型文件的 url，fbx\_url,obj\_url,ascii\_fbx\_url 和 glb\_url 四选一。mesh 最大支持 200w 面，文件大小最大支持150M。 |
| obj\_url | 否 | string | 高面数的 obj 格式的 3d 模型文件的 url，fbx\_url,obj\_url,ascii\_fbx\_url 和 glb\_url 四选一。mesh 最大支持 200w 面，文件大小最大支持150M。 |
| fbx\_url | 否 | string | 高面数的 fbx 格式的 3d 模型文件的 url，fbx\_url,obj\_url,ascii\_fbx\_url 和 glb\_url 四选一。mesh 最大支持 200w 面，文件大小最大支持150M。 |
| ascii\_fbx\_url | 否 | string | 高面数的 ascii fbx 格式的 3d 模型文件的 url，fbx\_url,obj\_url,ascii\_fbx\_url 和 glb\_url 四选一。mesh 最大支持 200w 面，文件大小最大支持150M。 |
| polygon\_type | 否 | string | 多边形类型，表示模型的表面由几边形图案构成。可选：triangle 或 quadrilateral，默认为 triangle。  quadrilateral 按等效三角面预算计算（5000 约得 2500 个四边面）；glb\_url 为三角面，原生四边面请用 fbx\_url 或 obj\_url。查询输出 quads\_info：四边面等模式返回含顶点数、面数等统计的 JSON 字符串，其余为空。 |
| num\_of\_faces | 否 | int | 面数范围100 ~ 60000，默认为 20000，不填或填 0 代表默认。 |
| disable\_normalization | 否 | bool | 输出模型是否禁用归一化，默认 false。  若设置为 true，不进行归一化，输出模型大小与输入大小一致。  **说明：**  保持默认 false 时，接口会对输出网格重新做居中与尺度归一化，从而改变原有的空间坐标。若输入模型来自组件拆分后的单个部件，或已有固定场景装配坐标，请务必设为 true 以同时保留原有的空间位置与尺寸，避免减面后无法原位拼装。 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 id（有效期24小时）。  示例值：1315932989749215232 |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型，3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |

### 查询智能减面生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 hy-3d-polygen-mesh-3.0。  示例值：hy-3d-polygen-mesh-3.0 |
| id | 是 | string | 任务 id。示例值：1315932989749215232 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型，3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| result\_credit\_consumed | integer | 本次任务消耗的积分数量。 |
| data | list | 返回生成内容。 |
| data[n].fbx\_url | string | 智能减面后的低面数的 fbx 格式3d 模型，有效期1天。 |
| data[n].obj\_url | string | 智能减面后的低面数的 obj 格式3d 模型，有效期1天。 |
| data[n].glb\_url | string | 智能减面后的低面数的 glb 格式3d 模型，有效期1天。 |
| data[n].image\_url | string | 减面生成模型的渲染图片，有效期1天。 |
| data[n].quads\_info | string | 当 polygon\_type=quadrilateral 的时候才会输出，四边面信息，包含点数，面数，及坐标信息。 |

## 示例

### 提交智能减面生成任务

**输入示例**

```
curl --location --request POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

--header "Authorization: Bearer YOUR_API_KEY" \\

--header 'Content-Type: application/json' \\

--data-raw '{

"model": "hy-3d-polygen-mesh-3.0",

"fbx_url": "https://example.com/model.fbx",

"num_of_faces": 20000,

"polygon_type": "triangle",

"disable_normalization": false

}'
```

**输出示例**

```
{

"created_at": 1795779108,

"id": "1517854481013866496",

"object": "3d_job",

"request_id": "ec1c0b27-6aac-4328-8592-5df9518a13ea",

"status": "queued"

}
```

### 查询智能减面生成任务

**输入示例**

```
curl --location --request POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

--header "Authorization: Bearer YOUR_API_KEY" \\

--header 'Content-Type: application/json' \\

--data-raw '{

"model": "hy-3d-polygen-mesh-3.0",

"id": "1517854481013866496"

}'
```

**输出示例**

```
{

"created_at": 1795779108,

"data": [

{

"fbx_url": "https://example.com/model.fbx",

"glb_url": "https://example.com/model.glb",

"image_url": "https://example.com/model.png",

"obj_url": "https://example.com/model.obj",

"quads_info": ""

}

],

"object": "3d_job",

"request_id": "be07fe0f-1e0f-4911-8d12-2548c7f69609",

"status": "completed",

"result_credit_consumed": 10

}
```

﻿

﻿

﻿

﻿