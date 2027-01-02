# Hy ASR 3.0同步语音识别

## 概述

TokenHub 已上线语音识别（ASR）能力，本文对应混元非实时语音识别的同步接口。接口接收音视频文件地址或 Base64 音频数据，同步返回识别文本结果。

## 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

## 接口信息

|  |  |
| --- | --- |
| 项 | 值 |
| 地址 | https://tokenhub.tencentmaas.com/v1/tenlai/asrproxy/hy/sentence\_recognition |
| 方法 | POST |
| Content-Type | application/json |
| 鉴权 | Authorization: Bearer YOUR\_API\_KEY |

## 支持模型

|  |  |  |
| --- | --- | --- |
| 模型名称 | model（调用参数） | 能力说明 |
| Hy ASR 3.0 | `hy-asr-3.0` | 中英+20种方言大模型引擎，该模型同时支持中文普通话、英语及粤语、东北话、河南话、陕西话、成都话等。融合高精度语音识别与深度语义理解能力，在通用识别、上下文感知、多场景鲁棒性以及方言覆盖等维度有极大提升。 |

## 请求体

### 请求示例

cURL

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/tenlai/asrproxy/hy/sentence_recognition' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H "Content-Type: application/json" \\

-d '{

"model": "hy-asr-3.0",

"source_type": 0,

"input_url": "https://cos.example.com/xxx.mp3"

}'
```

### 请求参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数 | 类型 | 必选 | 说明 |
| model | string | 是 | 模型名称，固定为 hy-asr-3.0。 |
| source\_type | integer | 是 | 语音数据来源。0：语音 URL；1：语音数据（post body）。  示例值：1 |
| data\_len | integer | 否 | 数据长度，单位为字节。当 source\_type 值为 1（本地语音数据上传）时必须填写；当 source\_type 值为 0（语音 URL 上传）时可不填。此数据长度为数据未进行 base64 编码时的数据长度。  示例值：6400 |
| input\_url | string | 二选一 | 待识别的音视频文件地址（支持 pcm、wav、mp3、silk、speex、m4a、aac、amr 格式）。最大支持 60 秒音频/视频；文件大小 <= 3MB；需要公网可访问（http/https）。 |
| data | string | 二选一 | Base64 格式，最大支持音频/视频时长 <= 60 秒，转为 Base64 大小 <= 3MB；  格式要求：支持 pcm、wav、mp3、silk、speex、m4a、aac、amr 格式。 |
| voice\_encode\_format | string | 否 | 音频编码：pcm、wav、mp3、silk、speex、m4a、aac、amr；  默认值：wav。 |

## 返回体

### 返回示例

```
{

"output": {

"duration_ms": 15230,

"text": "大家好，欢迎来到今天的会议 今天我们讨论产品规划",

"request_id": "fd8a1c2f-feb6-48ff-b904-e14056693b9c",

"status": "completed"

}

}
```

### 返回字段

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| output.duration\_ms | int64 | 音频总时长（毫秒）。 |
| output.text | string | 全文识别文本。 |
| request\_id | string | 请求标识。 |
| status | string | 任务状态：queued / in\_progress / completed / failed。 |
| error | object | 错误信息，仅 failed 时存在。 |

## 错误码

请参见 [API 错误码说明](/document/product/1823/131595)。

﻿