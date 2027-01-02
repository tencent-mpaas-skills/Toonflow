# Tripo-3D-UV 调用指南

## 简介

为 3D 模型重新展 UV，并把原有贴图、骨骼与动画映射到新的 UV 布局上。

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

### 提交智能 UV 任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 tripo-3d-uv。  示例值：tripo-3d-uv |
| input | 是 | string | 模型来源。  URL：可公开访问的 3D 模型文件直链。  示例：https://example.com/model.glb。支持格式：GLB、FBX、OBJ、STL  最大文件大小：150 MB  输入模型不得超过 80,000 个等效三角面（一个四边面按两个计）。超出的模型在创建时不会被拒，但任务会失败并退还积分——请先降低面数，例如使用重拓扑。 |
| bake | 否 | boolean | 是否把原有贴图烘焙到新的 UV 布局上，默认为 true。设为 false 则跳过贴图烘焙，仅返回带 UV 的几何。 |
| export\_orientation | 否 | string | 导出模型朝向，可选 +x、-x、+y、-y。 |
| compress | 否 | string | 压缩类型。  geometry：meshopt 压缩，减小文件体积。  以下参数仅在 model ≥ v3.0-20250812 时有效：  texture\_quality、geometry\_quality、auto\_size、quad、smart\_low\_poly、generate\_parts、compress。  （compress 参数只针对 H 系列的模型有效） |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 id（有效期24小时）。  示例值：1315932989749215232 |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型，3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |

### 查询智能 UV 任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 tripo-3d-uv。  示例值：tripo-3d-uv |
| id | 是 | string | 任务 id。  示例值：1315932989749215232 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型，3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| completed\_at | integer | 任务完成时间。 |
| output | object | UV 展开任务的输出结果。 |
| output.model\_url | string | UV 展开后的 3D 模型文件下载 URL。 |
| output.task\_id | string | 原厂任务 ID。 |
| output.type | string | 输出结果类型。示例值：mesh\_uv。 |
| output.uv\_render\_url | string | UV 展开结果预览图 URL。 |

## 示例

### 提交智能 UV 任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "tripo-3d-uv",

"input": "https://example.com/model.glb"

}'
```

**输出示例**

```
{

"created_at": 1795676446,

"id": "<JOB_ID>",

"object": "3d_job",

"request_id": "<REQUEST_ID>",

"status": "queued"

}
```

**查询智能 UV 任务**

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "tripo-3d-uv",

"id": "<JOB_ID>"

}'
```

**输出示例**

```
{

"completed_at": 1795676509,

"created_at": 1795676446,

"credits_consumed": 20,

"input": "{\\"bake\\":true,\\"model_version\\":\\"default\\",\\"original_model_id\\":\\"<UPSTREAM_MODEL_ID>\\"}",

"object": "3d_job",

"output": {

"model_url": "https://example.com/output.glb",

"task_id": "<UPSTREAM_TASK_ID>",

"type": "mesh_uv",

"uv_render_url": "https://example.com/output_uv.webp"

},

"request_id": "<REQUEST_ID>",

"status": "completed"

}
```

﻿

﻿

﻿

﻿