# Tenlai 语音同传

## 概述

TokenHub 已上线语音同传能力，本文对应**天籁语音同传**调用指南。模型为 `tenlai-simulmt`。接口对实时音频流做中英互译，边说边出译文字幕与译音音频；支持克隆源说话人音色或使用内置音色，并可在会话中动态变更目标语种与输出音色。

## 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

### 模型列表

|  |  |  |
| --- | --- | --- |
| 模型名称 | model（调用参数） | 能力说明 |
| Tenlai-SimulMT | `tenlai-simulmt` | 天籁同声传译大模型支持中英双语互译，低延迟同步输出译文字幕与语音，并可保留说话人的音色、语气与情感。模型支持自动识别源语言，仅需指定目标语言，支持克隆说话人音色或使用内置音色，对句级定稿译文进行内容安全审核。 |

## 语音同传

### 1. 接口描述

本接口基于 WebSocket 协议，对实时音频流进行同声传译，边说边出译文字幕与译音音频。主要特点：

中英互译，低延迟流式输出。

自动识别源语言：仅需指定目标语言 target；源语言与目标语言相同时，该句跳过并返回 TranslationSentenceSkipped 提醒。

同步下发译音：输出译文字幕的同时，流式返回目标语言译音（PCM 音频）。

音色可选：支持克隆源说话人音色（clone）或内置男声 / 女声（male / female）。

会话中动态变更：无需重新建连即可变更目标语言与输出音色。

内容安全审核：句级定稿译文经安全审核，命中时译文替换为文明用语提示。

### 2. 接口要求

|  |  |
| --- | --- |
| 内容 | 说明 |
| 语言种类 | 中英互译；源语言由服务端自动识别，目标语言由 target 指定（zh / en）。 |
| 音频属性 | 16 bit（s16le）、单声道。 |
| 上行采样率 | 8000 / 16000 / 24000 / 48000，由握手参数 input\_sample\_rate 声明。 |
| 译音采样率 | 与上行采样率一致（即 input\_sample\_rate）。 |
| 输出音色 | clone：克隆源说话人音色；male：内置男声；female：内置女声。 |
| 请求协议 | WebSocket（wss://） |
| 请求地址 | wss://tokenhub.tencentmaas.com/v1/tenlai/ws/realtimeproxy/simul\_translate?{请求参数} |
| 接口鉴权 | api\_key（握手 query 上送） |
| 数据发送 | 建议每 200ms 发送 200ms 时长的数据包（1:1 实时率），包大小 = input\_sample\_rate / 1000 × 2 × 200 字节（如 16k 为 6400 字节）。发送过快、单个分片过大或超过 15 秒未发送音频，服务端将返回错误并断开连接。 |

### 3. 接口调用流程

**说明：**

分为握手阶段与同传阶段。服务端返回两类消息：

1. **text message**：JSON 字符串，承载握手结果、译文字幕、状态通知与错误信息；业务消息以 message\_type 区分类型。

2. **binary message**：译音 PCM 音频字节，仅在同传阶段返回。

#### 3.1 公共说明：text message

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 描述 |
| code | Integer | 状态码，0代表正常，非0值表示发生错误。 |
| message | String | 错误说明，发生错误时显示这个错误发生的具体原因，随着业务发展或体验优化，此文本可能会经常更新。 |
| voice\_id | String | 音频流全局唯一标识，一个 WebSocket 连接对应一个，用户自己生成（推荐使用 UUID），最长128位。  注意：每次建立 WebSocket 连接都必须重新生成 voice\_id，任何情况下中断了同传或者 WebSocket 连接(如连接失败、正常结束、同传返回错误码等)，voice\_id 作废，重新发起同传必须使用新的 voice\_id。 |
| final | Integer | 会话终态标识：  0：会话进行中。  1：会话已结束。 |
| message\_type | String | 消息类型，取值见下方 消息类型说明。握手成功消息、会话结束消息与错误消息不携带该字段。 |
| sentence\_id | String | 当前句唯一 ID。同一句的译文字幕与译音共享同一 sentence\_id，客户端可据此聚合对齐。 |
| language | String | 当前译文的目标语言类型，如 "zh"、"en"。示例值：en |
| text | String | 译文文本内容，编码为 UTF8。增量消息中为新增片段，定稿消息中为整句译文。示例值：Real time |
| start\_ts | Integer | 当前句在上行音频流时间轴上的起始时间，单位毫秒。示例值：1000 |
| end\_ts | Integer | 当前句在上行音频流时间轴上的结束时间，单位毫秒。示例值：3000 |
| end\_reason | String | 句级译文定稿的结束原因：  stop：正常结束。  sensitive：译文命中内容安全审核，text 已替换为文明用语提示。  示例值：stop |
| reason | String | 固定为 sitting\_out，表示检测到同语种。示例值：sitting\_out |
| session | Session | 会话配置变更后实际生效的配置，Session 结构体格式为：  target：String 类型，生效的目标语言。  voice：String 类型，生效的输出音色。  示例值：{"target":"zh","voice":"male"} |

#### 3.2 公共说明：message\_type

|  |  |  |
| --- | --- | --- |
| 取值 | 携带字段 | 描述 |
| TranslationSubtitleStart | sentence\_id、language、text、start\_ts | 译文新句开始，text 为该句译文的首个增量片段。 |
| TranslationSubtitleResponse | sentence\_id、text | 译文句内增量，text 为本次新增的片段，客户端需按顺序拼接到同 sentence\_id 的已有译文之后。 |
| TranslationSubtitleEnd | sentence\_id、language、text、start\_ts、end\_ts、end\_reason | 句级译文定稿，text 为整句完整译文，该句结果不再变化。客户端应以本条消息的 text 整体替换此前同 sentence\_id 的增量拼接结果。 |
| TTSSentenceStart | sentence\_id、start\_ts | 译音句开始标记，其后下发的 binary message 译音数据均属于该句，直至下一条 TTSSentenceStart。 |
| TranslationSentenceSkipped | language、reason | 当前句被判定无需翻译而跳过（如源语言与目标语言相同），无字幕与译音产出。该消息仅为提醒，会话继续进行。 |
| SessionUpdated | session | 会话配置变更已生效，session 为实际生效的目标语言与输出音色。 |

#### 握手阶段

**请求格式**

```
wss://tokenhub.tencentmaas.com/v1/tenlai/ws/realtimeproxy/simul_translate?{请求参数}
```

**请求参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必填 | 类型 | 描述 |
| model | 是 | string | 模型标识，固定 tenlai-simulmt |
| api\_key | 是 | string | 鉴权密钥 |
| target | 是 | string | 目标语言，仅支持中英互译：zh 中文 / en 英文。  源语言由服务端自动识别，若与目标语言相同，该句跳过并返回 TranslationSentenceSkipped，无字幕与译音产出。  示例值：en |
| input\_sample\_rate | 是 | int | 上行 PCM 音频采样率（Hz）：8000 / 16000 / 24000 / 48000。  下行译音与上行音频共用同一采样率。示例值：16000 |
| voice | 否 | string | 译音输出音色，不传使用服务端默认音色：  clone 克隆源说话人音色 / male 内置男声 / female 内置女声。  示例值：clone |
| voice\_id | 是 | string | 会话唯一标识，由客户端生成（建议 UUID），每次建立连接新生成。  用于全链路问题定位；缺失将被拒绝（HTTP 400） |

**说明：**

voice\_id 绑定单次 WebSocket 连接，连接中断（正常结束 / 失败 / 错误）即作废，重新发起同传须生成新的 voice\_id。请在客户端自行保存本次会话的 voice\_id，以便排查问题时定位。

**返回参数**

|  |  |  |
| --- | --- | --- |
| 参数名称 | 必填 | 描述 |
| code | integer | 0 成功，非 0 失败 |
| message | string | 状态或错误说明 |
| voice\_id | string | 本次连接的音频流唯一标识 |
| final | integer | 0 会话进行中，1 会话已结束 |

**请求响应**

握手成功返回 code=0，客户端收到后开始上传音频：

```
{"code":0,"message":"success","voice_id":"c64385ee-3e5c-4fc5-bbfd-7c71addb35b0","final":0}
```

握手失败返回 code 非 0、final=1 的消息并断开连接：

```
{"code":6002,"message":"鉴权失败","voice_id":"c64385ee-3e5c-4fc5-bbfd-7c71addb35b0","final":1}
```

**说明：**

voice\_id 绑定单次 WebSocket 连接，连接中断（正常结束 / 失败 / 错误）即作废。请在客户端保存本次会话的 voice\_id，以便排查问题时定位。

#### 同传阶段

**上传参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必填 | 类型 | 描述 |
| PCM 音频数据 | 是 | binary | 通过 WebSocket 二进制消息分段上传；16bit、单声道，采样率与握手参数 input\_sample\_rate 一致。 |
| type | 发送控制消息时必填 | string | end：结束音频上传；update：变更会话配置。 |
| target | type=update 时必填 | string | 变更后的目标语言：zh 中文、en 英文。 |
| voice | 否 | string | 变更后的音色：clone / male / female；不传沿用当前音色。 |

**上传数据**

持续上传 PCM 二进制帧，建议每 200ms 发送 200ms 时长的数据（1:1 实时率）。

结束：发送以下 text message，服务端处理完已上传音频后返回 final=1 并断开连接：

```
{"type": "end"}
```

**变更会话配置**

同传过程中可动态变更目标语言与输出音色，无需重新建连：

```
{"type": "update", "target": "zh", "voice": "male"}
```

生效后返回 SessionUpdated：

```
{"code":0,"message":"success","voice_id":"c64385ee-...","message_type":"SessionUpdated","final":0,"session":{"target":"zh","voice":"male"}}
```

参数不合法时返回 code=6001、final=0 的提示，会话不中断并沿用原配置：

```
{"code":6001,"message":"unsupported target language \\"ja\\", supported: [zh en]","voice_id":"c64385ee-...","final":0}
```

**说明：**

上行 text message 仅支持 end 与 update 两种 type，其他内容将返回 6010 并断开连接。发送 update 仅代表请求已发出，是否生效以 SessionUpdated 为准。

**接收消息**

典型消息序列

```
TranslationSubtitleStart

→ TranslationSubtitleResponse（0 次或多次）

→ TranslationSubtitleEnd

﻿

TTSSentenceStart

→ [binary PCM]（1 次或多次）
```

字幕消息与译音消息相互独立、交错下发，通过 sentence\_id 关联同一句的译文与译音，也可通过 start\_ts 完成音文对齐。

1. **译文字幕**

```
{"code":0,"message":"success","voice_id":"c64385ee-...","message_type":"TranslationSubtitleStart","final":0,"sentence_id":"0669d099-...","language":"en","text":"Real","start_ts":0}

{"code":0,"message":"success","voice_id":"c64385ee-...","message_type":"TranslationSubtitleResponse","final":0,"sentence_id":"0669d099-...","text":" time"}

{"code":0,"message":"success","voice_id":"c64385ee-...","message_type":"TranslationSubtitleEnd","final":0,"sentence_id":"0669d099-...","language":"en","text":"Real time simultaneous interpretation.","start_ts":0,"end_ts":2840,"end_reason":"stop"}
```

2. **译音音频**

每句译音前先下发 TTSSentenceStart，随后以 binary message 下发该句 PCM（16bit、单声道，采样率 = input\_sample\_rate）：

```
{"code":0,"message":"success","voice_id":"c64385ee-...","message_type":"TTSSentenceStart","final":0,"sentence_id":"0669d099-...","start_ts":0}
```

3. **句子跳过提醒**

```
{"code":0,"message":"success","voice_id":"c64385ee-...","message_type":"TranslationSentenceSkipped","final":0,"language":"en","reason":"【待确认】"}
```

译音为 s16le / 单声道，采样率以事件 sample\_rate 为准（通常 24000），与上行采样率无关。

可边收边播（流式）；tts\_error 表示该段合成失败、译文继续但该段不重播。

4. **会话结束**

```
{"code":0,"message":"success","voice_id":"c64385ee-...","final":1}
```

## 错误码

错误消息格式为 `{"code": <数值>, "message": "<说明>", "voice_id": "<id>", "final": 1}`。

|  |  |
| --- | --- |
| 数值 | 说明 |
| 6000 | 音频发送过快，请控制推送速率与真实时长一致（1 秒内发送的音频总时长应为 1 秒） |
| 6001 | 参数不合法，详见 message；会话中变更配置不合法时同样返回该码，但 final=0，会话不中断 |
| 6002 | 鉴权失败 |
| 6006 | 调用并发超限 |
| 6008 | 客户端超过 15 秒未发送音频数据 |
| 6009 | 客户端连接断开 |
| 6010 | 客户端上传未知文本消息 |
| 6011 | 分片音频数据太大，请按文档调整分片大小 |
| 6012 | 机器负载过高、网络抖动等导致失败，请重新发起请求（偶发可忽略） |
| 7000 | 机器负载过高、网络抖动等导致失败，请重新发起请求（偶发可忽略） |

﻿