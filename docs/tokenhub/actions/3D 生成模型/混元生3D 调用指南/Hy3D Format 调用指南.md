# Hy3D Format 调用指南

## 简介

格式转换接口，输入3D 模型文件后，可进行3D 模型文件格式转换。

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

### 提交格式转换任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 描述 |
| model | 是 | string | 格式转换模型名称，默认为 hy-3d-format。  示例值：hy-3d-format |
| file | 是 | object | 3d 文件 url 地址，模型文件大小≤60m，支持 zip，fbx，glb 格式3D 文件输入。  其中 zip 仅限用于封装 obj 模型，压缩包内必须包含 .obj、.mtl 文件及 uv 贴图信息。  示例值：url |
| format | 是 | string | 返回的3D 文件格式，参考值：STL、USDZ、FBX、MP4、GIF、OBJ、GLB。（格式名必须全大写）  示例值：STL |

**说明：**

混元 3D 模型默认采用右手坐标系（+Y 轴向上、+Z 轴朝正前方）。通过本接口将 +Y 轴向上的模型转换为 STL 或 USDZ 时，顶点会自动做 (x, -z, y) 轴变换转为 +Z 轴向上（下游读取 STL 时请按 +Z 轴向上解析）；转换为 FBX、OBJ、GLB 时仍保持 +Y 轴向上。

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 id（有效期24小时）。  示例值：1315932989749215232 |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型。3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |

### 查询格式转换任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 描述 |
| model | 是 | string | 格式转换模型名称，默认为 hy-3d-format。  示例值：hy-3d-format |
| id | 是 | string | 任务 id。  示例值：1357237233311637504 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型。3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| completed\_at | integer | 任务完成时间。 |
| result\_credit\_consumed | integer | 本次任务消耗的积分数量。 |
| data | array of object | 生成结果列表，包含生成的 3d 模型文件及相关资源信息。详情请参见 [data](/document/product/1823/137182#c9bb0852-073e-4e2e-8da9-5359d2b770bb) 数据结构。 |

## 示例

### 提交格式转换任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-format",

"file": {

"url": "https://example.com/test.glb"

},

"format": "STL"

}'
```

**输出示例**

```
{

"id": "14721*****320",

"request_id": "11f64379-bb0b-46b2-b89f-17d75fc12365",

"object": "3d_job",

"created_at": 1784885898,

"status": "queued"

}
```

### 查询格式转换任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-format",

"id": "14721*****320"

}'
```

**输出示例**

```
{

"request_id": "97bacfc4-2a0f-4391-b185-e14dafb5d383",

"object": "3d_job",

"created_at": 1787129328,

"completed_at": 1787129328,

"status": "completed",

"result_credit_consumed": 5,

"data": [

{

"type": "stl",

"url": "https://vcg-prod-1258344699.cos.ap-guangzhou.tencentcos.cn/3d/output/12544******ae-24e742641595_output.stl"

}

]

}
```

## 数据结构

### data

**生成结果对象。**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| type | string | 生成结果文件格式。参考值：stl、usdz、fbx、mp4、gif、obj、glb。  示例值：stl |
| url | string | 生成结果文件下载地址，支持单个模型文件 URL 或 Hy3D 3.6 的 ZIP 模型包 URL，有效期为24小时，请及时下载并转存至自有存储。 |