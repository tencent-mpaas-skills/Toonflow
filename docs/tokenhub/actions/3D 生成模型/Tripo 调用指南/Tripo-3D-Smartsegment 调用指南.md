# Tripo-3D-Smartsegment 调用指南

## 简介

支持基于输入图片或3D 模型进行端到端智能分割，实现3D 资产的结构化拆分。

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

默认提供3个并发，代表最多能同时处理3个已提交的任务，上一个任务处理完毕后，才能开始处理下一个任务。

并发任务数：表示在调用对应服务的时段内最大可运行的任务数，该任务未完成时，无法提交下一个任务，该任务完成后，可提交下一个任务。

## 接口文档

### 提交智能分割任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 tripo-3d-smartsegment。  示例值：tripo-3d-smartsegment |
| seg\_type | 是 | string | 分割类型。  image：图片 pipeline（PNG / JPEG / WebP）  model：模型 pipeline（仅 GLB，须传 transform） |
| input | 是 | string | 输入源。接受 file\_token（文件上传返回）或外部 URL。seg\_type=model 时文件必须为 GLB。 |
| granularity | 否 | string | 分割粒度，默认为 medium。  coarse  medium  fine |
| hint | 否 | string | 可选提示词，辅助识别需要分割的部件 |
| transform | 条件必选 | array of number | seg\_type=model 时必填。列主序 4×4 变换矩阵（16 个 float）。单位矩阵示例：[1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 id（有效期24小时）。  示例值：1315932989749215232 |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型，3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。示例值：completed |

### 查询智能分割任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 参数描述 |
| model | 是 | string | 模型名称，默认为 tripo-3d-smartsegment。  示例值：tripo-3d-smartsegment |
| id | 是 | string | 任务 id。  示例值：1315932989749215232 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。示例值：completed |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型，3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| completed\_at | integer | 任务完成时间。 |
| progress | integer | 任务进度，0-100。 |
| input | string | 本次任务的输入参数，以 JSON 字符串形式返回。 |
| output | object | 生成结果，仅 status=completed 时有值。 |
| output.prompt | string | 分割识别的部件描述。 |
| output.mask\_url | string | 分割蒙版图片 URL。 |
| output.seg\_model\_url | string | 分割后的模型 URL（GLB 格式）。 |
| output.seg\_task\_id | string | 分割子任务 ID。 |
| output.model\_task\_id | string | 建模子任务 ID。 |
| output.task\_id | string | 任务 ID。 |
| output.type | string | 输出结果类型。示例值：smartsegment\_model。 |
| error\_code | integer | status=failed 时返回。标准化错误码，标识失败原因。 |
| error\_message | string | status=failed 且存在 error\_code 时返回。对应错误码的相关描述。 |
| credits\_consumed | number | 消耗的额度。最多两位小数的数值（例如 85.00）。 |

## **示例**

### 提交智能分割任务

**输入示例**

```
curl --location --request POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

--header "Authorization: Bearer ${APIKEY}" \\

--header 'Content-Type: application/json' \\

--data-raw '{

"model": "tripo-3d-smartsegment",

"input": "https://example.com/model.glb",

"seg_type": "model",

"hint": "character body parts",

"transform": [

1,

0,

0,

0,

0,

1,

0,

0,

0,

0,

1,

0,

0,

0,

0,

1

]

}'
```

**输出示例**

```
﻿

{

"id": "14721*****320",

"request_id": "11f64379-bb0b-46b2-b89f-17d75fc12365",

"object": "3d_job",

"created_at": 1784885898,

"status": "queued"

}

﻿
```

### 查询智能分割任务

**输入示例**

```
curl --location --request POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

--header "Authorization: Bearer ${APIKEY}" \\

--header 'Content-Type: application/json' \\

--data-raw '{

"model": "tripo-3d-smartsegment",

"id": "<JOB_ID>"

}'
```

**输出示例**

```
{

"created_at": 1795839996,

"credits_consumed": 55,

"input": "{\\"hint\\":\\"character body parts\\",\\"model_ext\\":\\"glb\\",\\"granularity\\":\\"medium\\"}",

"object": "3d_job",

"output": {

"mask_url": "<MASK_URL>",

"model_task_id": "<MODEL_TASK_ID>",

"prompt": "head, torso, arm, hand, leg, foot",

"seg_model_url": "<SEG_MODEL_URL>",

"seg_task_id": "<SEG_TASK_ID>",

"task_id": "<TASK_ID>",

"type": "smartsegment_model"

},

"request_id": "<REQUEST_ID>",

"status": "completed"

}
```

﻿

﻿

﻿

﻿