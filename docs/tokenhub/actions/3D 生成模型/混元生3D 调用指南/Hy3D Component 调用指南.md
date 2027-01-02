# Hy3D Component 调用指南

## 简介

组件生成接口，输入3D 模型后，可自动识别模型结构，生成对应模型的3D 组件。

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

### 提交组件生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 描述 |
| model | 是 | string | 组件生成模型名称，默认为 hy-3d-component。  示例值：hy-3d-component |
| file | 是 | ﻿[file](/document/product/1823/137176#6d79bfb4-3083-44e8-a53d-3daa9cb81742)﻿ | 需进行组件生成的3d 模型文件，仅支持 fbx 或者glb 格式，模型面数上限200w 面, 文件大小建议 60M 以下。 |
| enable\_post\_process | 否 | boolean | 是否开启后处理，开启后将只输出一个模型链接，默认关闭。（开启此接口后，需额外增加20积分）  示例值：true |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| id | string | 任务 id（有效期24小时）。  示例值：1315932989749215232 |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| object | string | 返回对象类型。3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |

### 查询组件生成任务

**输入参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 描述 |
| model | 是 | string | 组件生成模型版本，默认为 hy-3d-component。  示例值：hy-3d-component |
| id | 是 | string | 任务 id。  示例值：1357237233311637504 |

**输出参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| status | string | completed：任务成功，failed：任务失败，in\_progress：执行中，queued：等待中。  示例值：completed |
| request\_id | string | 唯一请求 id，由服务端生成，每次请求都会返回（若请求因其他原因未能抵达服务端，则该次请求不会获得 request\_id）。定位问题时需要提供该次请求的 request\_id。 |
| data | array of object | 生成结果列表，包含生成的 3d 模型文件及相关资源信息。所有 part\_N.glb 共享原坐标系，可同原点装配。详情请参见 [data](/document/product/1823/137176#c9bb0852-073e-4e2e-8da9-5359d2b770bb) 数据结构。 |
| object | string | 返回对象类型。3d 任务固定返回 3d\_job。 |
| created\_at | integer | 任务创建时间。 |
| completed\_at | integer | 任务完成时间。 |
| result\_credit\_consumed | integer | 本次任务消耗的积分数量。 |
| result\_credit\_details | string | 本次任务积分消耗明细。 |

## 示例

### 提交组件生成任务

#### **输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/submit' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-component",

"file": {

"url": "https://example.com/test.fbx",

"enable_post_process":true

}

}'
```

#### **输出示例**

**成功输出示例**

```
{

"id": "1527221133761380352",

"request_id": "3f832ed9-c45b-49d3-b929-e9464efc4722",

"object": "3d_job",

"created_at": 1798012292,

"status": "queued"

}
```

**失败输出示例**

```
{

"RequestId": "694d3b53-db18-42be-8afe-8f0c3b734032",

"error": {

"message": "code:FailedOperation.RequestTimeout, msg: 后端服务超时。",

"type": "server_error",

"code": "internal_server_error"

}

}
```

### 查询组件生成任务

**输入示例**

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/api/3d/query' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "hy-3d-component",

"id": "1527221133761380352"

}'
```

**输出示例**

```
{

"request_id": "dc376873-d70e-4c42-9db0-d0302e45a4f7",

"object": "3d_job",

"created_at": 1798014284,

"completed_at": 1798014284,

"status": "completed",

"data": [

{

"type": "glb",

"url": "https://vcg-prod-1258344699.cos.ap-guangzhou.tencentcos.cn/3d/output/1254418846/***_1798012481_result_0.glb?q-sign-algorithm=sha1&q-ak=***&q-sign-time=1798014284%3B1798100682&q-key-time=1798014284%3B1798100682&q-header-list=host&q-url-param-list=&q-signature=97bf41c0e489a****b7c1674fe511e01fa12064"

},

{

"type": "image",

"url": "https://vcg-prod-1258344699.cos.ap-guangzhou.tencentcos.cn/3d/output/1254418846/***_1798012481_result_1.webp?q-sign-algorithm=sha1&q-ak=***&q-sign-time=1798014284%3B1798100682&q-key-time=1798014284%3B1798100682&q-header-list=host&q-url-param-list=&q-signature=812cde5e2c1d****b7f66807e5d4cc795521b96f"

}

],

"result_credit_consumed": 50,

"result_credit_details": "{\\"generate\\":30,\\"post_process\\":20}"

}
```

## 数据结构

### data

生成结果对象。

|  |  |  |
| --- | --- | --- |
| 参数名称 | 类型 | 描述 |
| type | string | 生成结果文件类型。  可能值：glb、image。  示例值：glb |
| url | string | 生成结果文件下载地址，有效期为24小时，请及时下载并转存至自有存储。 |

### file

需进行组件生成的3d 模型文件。

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必选 | 类型 | 描述 |
| url | 是 | string | 3D 模型文件 URL。  示例值：https://example.com/test.fbx |
| type | 否 | string | 3D 模型文件类型。  取值范围： fbx、glb  示例值：fbx |