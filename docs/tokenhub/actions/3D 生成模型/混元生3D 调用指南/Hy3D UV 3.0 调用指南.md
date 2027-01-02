# Hy3D UV 3.0 调用指南

## 简介

支持对3D 模型进行 UV 重新展开与布局优化，适用于3D 资产优化及后续制作场景。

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

默认提供1个并发，代表最多能同时处理1个已提交的任务，上一个任务处理完毕后，才能开始处理下一个任务。

并发任务数：表示在调用对应服务的时段内最大可运行的任务数，该任务未完成时，无法提交下一个任务，该任务完成后，可提交下一个任务。

## 接口文档

### 提交 UV 展开任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 hy-3d-uv-3.0。  示例值：hy-3d-uv-3.0 |
| file | 是 | object | 需进行 UV 展开的3D 文件 url。  大小：60M  格式：FBX，OBJ，GLB  其他要求：三角面数小于 30,000，组件或连通域数量小于 100 个。  详情请参见 file 数据结构。 |
| enable\_auto\_smoothing | 否 | bool | 是否开启平滑组，默认为 false。 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 id（有效期24小时）。  示例值：1315932989749215232 |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型，3D 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |

### 查询 UV 展开任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 hy-3d-uv-3.0。  示例值：hy-3d-uv-3.0 |
| id | 是 | string | 任务 id。  示例值：1315932989749215232 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型，3D 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| result\_credit\_consumed | integer | 本次任务消耗的积分数量。 |
| data | object | 生成结果对象，包含生成的 3D 模型文件及相关资源信息。 |
| data.obj\_url | string | 生成的 OBJ 文件 URL，有效期一天。若用于后续纹理生成任务且需保留原有 UV，须确保模型为单网格、单共享材质，且具有有效的 UV0。 |
| data.fbx\_url | string | 生成的 FBX 文件 URL，有效期一天。若用于后续纹理生成任务且需保留原有 UV，须确保模型为单网格、单共享材质，且具有有效的 UV0。 |
| data.image\_url | string | 渲染图片 URL，有效期一天。 |
| data.uv\_image\_url | string | UV 展开贴图 URL，有效期一天。 |
| data.quads\_info | string | 四边面信息，包含点数、面数、及坐标信息。 |

## 示例

### 提交 UV 展开任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-uv-3.0",

"file": {

"type": "FBX",

"url": "https://example.com/model.fbx"

}

}'
```

**输出示例**

```
﻿

{

"created_at": 1796197843,

"id": "1519610782958125056",

"object": "3d_job",

"request_id": "1f526665-8ffa-4101-9bf6-d5d8ab9a651f",

"status": "queued"

}

﻿
```

### 查询 UV 展开任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-uv-3.0",

"id": "xxxxxx"

}'
```

**输出示例**

```
{

"created_at": 1796197885,

"data": {

"fbx_url": "https://example.com/model.fbx",

"image_url": "https://example.com/model.png",

"obj_url": "https://example.com/model.obj",

"quads_info": "<QUADS_INFO_JSON>",

"uv_image_url": "https://example.com/model_uv.png"

},

"object": "3d_job",

"request_id": "912be480-0a24-46b1-b84e-980d8ed43703",

"status": "completed",

"result_credit_consumed": 20

}
```

### file

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| type | 是 | string | 3D 模型文件格式，可选值：FBX、OBJ、GLB。  注意：严格区分大小写，必须传全大写 FBX、OBJ 或 GLB，传小写会报错。 |
| url | 是 | string | 对应格式的 3D 模型文件访问 URL。 |

﻿