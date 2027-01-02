# Hy 语音通话

## 概述

TokenHub 已上线语音通话能力，本文对应**混元语音通话**调用指南。模型为 `hy-realtime`。模型在语音理解、指令遵循、拟人化表达等基础对话能力上有优异表现，同时新增 Agentic 工具调用与唱歌能力。

## 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

### 模型列表

|  |  |  |
| --- | --- | --- |
| **模型名称** | **model（调用参数）** | **能力说明** |
| Hy Realtime | `hy-realtime` | 实时语音模型 hy-realtime。模型在语音理解、指令遵循、拟人化表达等基础对话能力上有优异表现，同时新增 Agentic 工具调用与唱歌能力。 |

## 语音同传

### 1. 接口描述

实时语音对话基于 WebSocket 长连接调用，主要能力如下：

|  |  |
| --- | --- |
| **能力** | **说明** |
| 语音进、语音出（S2S） | 上传 16 kHz PCM16，返回 24 kHz PCM16 语音 + 助手字幕 + 用户字幕。 |
| 语音进、文字出（S2T） | 只要助手文字，不合成语音。 |
| 文字进 | 用 conversation.item.create 写入用户文本，再 response.create。 |
| 三种断句 | 服务端断句 server\_vad、服务端双工断句 server\_duplex\_vad（扩展）、手动断句 none。 |
| 服务端语音识别 | 服务端断句下默认开启，返回用户字幕。 |
| 系统提示词 | instructions 设置业务人设，平台自动补充安全要求、联网说明和用户位置时间。 |
| 音色 | audio.output.voice 指定音色，当前开通 f1。 |
| 开场白（扩展） | session.greeting\_config 配置后由 AI 先开口，逐字播报业务给定的欢迎语。 |
| 历史注入与删除 | 注入历史问答对；conversation.item.delete 按 ID 删除条目，模型随即“忘掉”。 |
| 托管联网搜索（扩展） | 声明 {"type":"web\_search"}，平台执行搜索并续答。 |
| 业务函数调用 | 标准 function calling，由业务方执行；一次回复内可连续调用多个函数。 |
| 停顿预推理 / 一推到底 | 默认开启预推理降低首包延迟；握手加 speculation=off 切换为一推到底。 |
| 用量统计 | response.done.usage 返回文本 / 音频 / 缓存 token 及搜索次数，即计费用量。 |

### 2. 接口要求

|  |  |
| --- | --- |
| **内容** | **说明** |
| 模型 | hy-realtime |
| 请求协议 | WebSocket，每条消息一个 JSON 文本帧。 |
| 请求地址 | wss://tokenhub.tencentmaas.com/v1/tenlai/ws/realtimeproxy/hy/realtime\_dialogue?model=hy-realtime&{请求参数} |
| 接口鉴权 | api\_key（握手 query 上送） |
| 上行音频 | 固定 16 kHz、PCM16 little-endian、单声道；不带 WAV 文件头，不支持 MP3 等压缩格式。 |
| 下行音频 | 固定 24 kHz、PCM16、单声道。上下行采样率不同，请勿按 16 kHz 播放。 |
| 数据发送 | 建议每 20 ms 发送一包（640 字节），按实时速度上传。 |
| 心跳 | 服务端应答标准 WebSocket Ping，建议客户端每 20 秒发一次。 |
| 并发 | 一个连接一路通话；并发通话请使用独立连接。 |
| 系统提示词上限 | 32 KiB（UTF-8 字节，即 32768 字节）。 |

### 3. 接口调用流程

**说明：**

分为握手阶段、会话配置阶段与对话阶段。

#### 3.1 公共说明：客户端事件

|  |  |  |
| --- | --- | --- |
| **事件** | **服务端回执** | **说明** |
| session.update | session.updated | 失败返回 error，已生效配置不变。 |
| input\_audio\_buffer.append | / | 上传 Base64 编码的 16 kHz PCM16 单声道音频。 |
| input\_audio\_buffer.commit | 手动断句下触发提交 | 仅手动断句使用，服务端断句下不需要发送。 |
| conversation.item.create | conversation.item.created | 写入用户 / 助手消息，或回传 function\_call\_output。 |
| conversation.item.delete | conversation.item.deleted | 按 item\_id 删除一条会话条目，回复进行中会等回复结束后执行。 |
| response.create | response.created … response.done | 仅手动断句使用；服务端断句下返回 response\_create\_not\_allowed。 |
| response.cancel | response.done（cancelled） | 主动停止当前回复。 |
| conversation.context.create | conversation.context.created | 扩展。批量写入历史。 |
| conversation.context.clear | conversation.context.cleared | 扩展。清空对话上下文。 |

**说明：**

其他事件返回 unknown\_event。input\_audio\_buffer.speech\_started / speech\_stopped 只由服务端下发，客户端不要发送。

#### 3.2 公共说明：服务端事件

|  |  |
| --- | --- |
| 事件 | 说明 |
| session.created / session.updated | 会话完整回显。instructions 只回显业务传入值；tools 中的托管搜索回显为 {"type":"web\_search"}。 |
| response.created | response.id 如 resp\_1 |
| response.done | response.status、response.output、response.usage（按文本 / 音频 / 缓存拆分，含扩展 speculative\_token\_details、托管搜索次数 web\_search） |
| conversation.item.deleted | 删除成功的回执，item\_id 与请求一致。 |
| input\_audio\_buffer.committed | 本段用户语音已提交，item\_id 可用于删除这句语音。手动断句下发送 commit 后也会收到。 |
| debug.timing | 扩展。每轮回复结束后下发各阶段耗时（毫秒），可用于业务侧性能统计，不需要时忽略。 |
| response.web\_search\_call.\* | 扩展，联网搜索。 |
| conversation.function\_call\_output.done | 扩展，订阅 tool\_call.output 后下发。 |
| input\_audio\_buffer.speech\_paused | 扩展，订阅后下发。 |

#### 握手阶段

**请求格式**

```
wss://tokenhub.tencentmaas.com/v1/tenlai/ws/realtimeproxy/hy/realtime_dialogue?model=hy-realtime&api_key=<API_KEY>&{其他参数}
```

**请求参数**

|  |  |  |  |
| --- | --- | --- | --- |
| **参数名称** | **必填** | **类型** | **描述** |
| model | 是 | string | 固定为 hy-realtime。 |
| api\_key | 是 | string | 鉴权密钥。 |
| session\_id | 否 | string | 业务侧会话 ID，用于日志关联和问题排查。  不传时服务端生成（形如 oai-xxxxxxxxxxxxxxxx），以 session.created.session.id 为准。 |
| user\_id | 否 | string | 业务侧用户 ID，不传时为 oai-anonymous。  也可用请求头 X-User-Id。 |
| country / region / city / district | 否 | string | 扩展。用户所在国家 / 省 / 市 / 区（明文），平台写入系统提示词，便于回答“附近”、“本地”类问题。 |
| speculation | 否 | string | 扩展。传 off（也接受 false / 0 / disabled）关闭停顿预推理，即一推到底。不传为开启。 |
| memory\_init\_threshold | 否 | integer | 扩展。上下文达到多少 token 时开始把较早对话压缩为摘要；0 关闭压缩；不传使用平台默认值。 |

**说明：**

speculation 与 memory\_init\_threshold 只在握手时生效，会话中途不能修改，需要切换请新建连接。

**可选请求头**

|  |  |
| --- | --- |
| **请求头** | **说明** |
| X-Client-Country-Name-B64 / X-Client-Region-Name-B64 / X-Client-City-Name-B64 / X-Client-District-Name-B64 | 扩展。国家 / 省 / 市 / 区，Base64(UTF-8) 编码（如解码后“中国 / 广东 / 深圳 / 南山”）。与 query 同时传时请求头优先。 |
| traceparent / tracestate | W3C Trace Context，业务侧自带链路追踪时传入。 |

**请求响应**

握手成功后服务端下发 session.created，session 为当前会话配置回显：

```
{"type": "session.created", "session": {"id": "oai-xxxxxxxxxxxxxxxx", "type": "realtime", "hy_speculation": "on", "...": "..."}}
```

|  |  |  |
| --- | --- | --- |
| **字段** | **类型** | **描述** |
| session.id | string | 会话 ID，用于问题排查。 |
| session.hy\_speculation | string | 扩展。实际生效的预推理模式：on / off。 |
| session.\* | object | 其余会话配置回显，字段同 session.update。 |

**说明：**

鉴权失败时，连接先完成 WebSocket 升级，随后以 close 帧关闭，原因为 Authentication failed。客户端应按“连接被关闭且未收到 session.created” 判定鉴权失败。

#### 会话配置阶段

**推荐配置**

服务端断句 + 语音回复的典型配置：

```
{

"type": "session.update",

"session": {

"type": "realtime",

"instructions": "你是某某公司的客服助手，回答简洁、礼貌。",

"output_modalities": ["audio"],

"audio": {

"input": {

"format": {"type": "audio/pcm", "rate": 16000},

"transcription": {"model": "server_asr"},

"turn_detection": {"type": "server_duplex_vad"}

},

"output": {

"format": {"type": "audio/pcm", "rate": 24000},

"voice": "f1"

}

},

"tools": [{"type": "web_search"}]

}

}
```

**说明：**

session.update 只需携带要修改的字段，未携带的保持原值。旧版扁平写法（modalities、turn\_detection、input\_audio\_transcription、voice 放在 session 顶层）同样可用；同一字段两种写法同时出现时以扁平写法为准。

**字段说明**

|  |  |
| --- | --- |
| **字段** | **取值与行为** |
| type | 固定 realtime。 |
| instructions | 业务系统提示词。不能传空字符串或纯空白（返回 empty\_session），不需要时不传。 |
| output\_modalities | ["audio"]：语音回复（含助手字幕）；["text"]：只要文字。 |
| audio.input.format | 固定 {"type": "audio/pcm", "rate": 16000}：16 kHz、PCM16 little-endian、单声道。其他 type / rate 返回 invalid\_audio\_format。 |
| audio.input.turn\_detection | 断句方式。 |
| audio.input.transcription | 用户语音识别。 |
| audio.output.format | 固定 {"type": "audio/pcm", "rate": 24000}：24 kHz、PCM16、单声道。其他 type / rate 返回 invalid\_audio\_format。 |
| audio.output.voice | 音色，默认 f1。可在通话中修改，下一次回复生效。当前可用音色与回退行为。 |
| tools | 工具列表：业务函数 {"type": "function", ...} 和托管联网搜索 {"type": "web\_search"}（扩展）。每次携带 tools 都是全量替换，[] 清空。web\_search 为平台保留名，业务函数不能使用。 |
| tool\_choice | auto（默认）：模型自行决定是否调用工具；none：本会话不调用任何工具（业务函数和托管搜索都不调），模型直接回答。不支持 required 和指定函数（{"type": "function", ...}），传入返回 invalid\_tool\_choice。可在通话中修改，下一次回复生效，不清空对话上下文；也可在 response.create 中逐次覆盖，见本表下方说明。 |
| include | 扩展。可选下行数据订阅。 |
| greeting\_config | 扩展。开场白（欢迎语），会话配置好后由 AI 先开口。 |

修改 instructions 或 tools 可能重建模型会话并清空对话上下文，建议在会话开始时一次设置好。只修改 tool\_choice 不会清空上下文。

按回复控制工具调用：手动断句下，response.create 可携带 response.tool\_choice（auto / none），仅本次回复生效，覆盖会话级取值，例如会话级为 auto 时，播报类回复用 none 禁止本轮调工具：

```
{"type": "response.create", "response": {"tool_choice": "none"}}
```

服务端断句下不能发 response.create，请改用会话级 tool\_choice。

**断句（turn\_detection）**

|  |  |  |
| --- | --- | --- |
| **取值** | **行为** | **适用场景** |
| {"type": "server\_vad"} | 服务端声学 VAD 判断用户开口和说完，说完后自动提交并回复；用户开口会打断进行中的回复。  此模式推荐输入经过3A 的音频。 | 大多数语音通话。 |
| {"type": "server\_duplex\_vad"} | 扩展。服务端双工断句模型，同时结合语义判断用户是否说完，对“思考中的停顿”更不容易误断。  行为与 server\_vad 相同。  此模式推荐输入用户原始音频。 | 对误打断敏感、用户语速慢或停顿多的场景。 |
| {"type": "none"} | 关闭自动断句。客户端自己决定何时 input\_audio\_buffer.commit 和 response.create | 按键说话（push-to-talk）、业务侧自带 VAD、文字输入。 |

**说明：**

断句方式要在第一次上传音频前确定。已经上传过音频后，在服务端断句（server\_vad / server\_duplex\_vad）和其他方式之间切换会返回 vad\_mode\_locked，需要新建会话。

服务端断句下由服务端自动回复，客户端不要再发 response.create，否则返回 response\_create\_not\_allowed。

threshold、silence\_duration\_ms、prefix\_padding\_ms 等参数会被接受，但不作为功能保证，以平台默认值为准。

差异：semantic\_vad 暂不支持，需要语义断句请使用 server\_duplex\_vad。

**用户语音识别（transcription）**

使用服务端断句（server\_vad / server\_duplex\_vad）且未声明 transcription 时，平台默认开启识别，等同于 {"model": "server\_asr"}。

手动断句下需要用户字幕时，显式声明 "transcription": {"model": "server\_asr"}。

不需要用户字幕时，显式传 "transcription": null。

识别不阻塞回复：completed 事件可能晚于 response.created 到达，不要等字幕再处理回复。

**可选下行数据（include，扩展）**

|  |  |
| --- | --- |
| **取值** | **作用** |
| tool\_call.output | 托管联网搜索执行完成后，额外下发 conversation.function\_call\_output.done，包含搜索词、结果原文和耗时，便于业务侧落库审计。 |
| input\_audio\_buffer.speech\_paused | 服务端断句下，用户短暂停顿时下发 input\_audio\_buffer.speech\_paused（item\_id、audio\_pause\_ms）。仅为通知，不需要客户端处理。 |

**音色（voice）**

音色通过 session.update 的 audio.output.voice 指定（与 OpenAI 一致）；不在 session.update 里传则用平台默认音色。注意握手 URL 的 voice 查询参数和 X-Voice 请求头只对 TTS 直通入口生效，realtime 主链路不读它们。当前可用音色如下

|  |  |  |  |
| --- | --- | --- | --- |
| **音色名** | **名称** | **说明** | **默认** |
| f1 | / | 通用女声，中文对话 | 是 |

目前 B 端只开通这一个音色。传入上表以外的值不会报错，平台会静默改用默认音色 f1 合成，但 session.created / session.updated / response.done 里的 voice 仍是你传入的原值，不会被纠正成实际生效的音色。所以回显不能用来判断音色是否生效，只能听声音确认。

写作 f1、1 都能命中同一个音色：前者是音色名，后者是该音色的 spk\_id（历史调用方按号码传参的兼容写法）。用 chuyu 这类“显示名”则不命中，会回退到默认音色。

**说明：**

只用上表列出的音色名，不要依赖回退行为：平台后续开通新音色时，回退值可能变化。

音色可以在通话中通过 session.update 修改，下一轮回复生效；当前回复正在播放时不会被打断，等它播完再切换。

一个会话内反复切换音色会重建 Talker 长连接，增加首包耗时。需要固定音色时，请在第一次 session.update 里一次设置好。

音色只影响合成的语音，不影响模型回复内容、字幕和 token 用量。

**开场白（greeting\_config，扩展）**

需要 AI 先开口（例如“你好，我是快递客服小智，请问有什么可以帮您？”）时，在 session.update 中设置 greeting\_config。会话配置生效后，平台用会话音色逐字播报这段文案，不经过模型改写。

**注意：**

开场白文案切勿传入违法、敏感内容！

```
{

"type": "session.update",

"session": {

"type": "realtime",

"instructions": "你是一家公司的客服小智，回答简短。",

"audio": {"input": {"format": {"type": "audio/pcm", "rate": 16000}, "turn_detection": {"type": "server_vad"}},

"output": {"format": {"type": "audio/pcm", "rate": 24000}, "voice": "f1"}},

"greeting_config": {"enable": true, "content": "你好，我是某某客服，请问有什么可以帮您？"}

}

}
```

|  |  |  |
| --- | --- | --- |
| **字段** | **类型** | **说明** |
| greeting\_config.enable | bool | 是否播放开场白，默认 false。 |
| greeting\_config.content | string | 开场白文案，enable 为 true 时必填，不超过 1024 个字符。为空或超长返回 invalid\_greeting。 |

也兼容 GLM-Realtime 的写法 session.beta\_fields.greeting\_config，两处都传时以 session.greeting\_config 为准。session.created / session.updated 会回显 greeting\_config。

下发方式：收到 session.updated 后，开场白作为一个普通回复下发，事件序列与“服务端断句的事件序列”相同：

```
← session.updated

← response.created                         response.id = resp_greeting_xxx

← response.output_item.added / response.content_part.added

← response.output_audio_transcript.delta   开场白全文（一次给出）

← response.output_audio.delta × N

← response.output_audio_transcript.done / response.output_audio.done

← response.content_part.done / response.output_item.done

← response.done                            status = completed，带 usage
```

客户端按普通回复处理即可：播放音频、显示字幕、等 response.done。output\_modalities 为 ["text"] 时只下发字幕，没有音频。

开场白播完后会作为助手消息写入对话上下文，模型知道自己已经打过招呼，不会重复问候。

每个会话只播一次：在第一次 session.update 里设置；会话中途再传 greeting\_config 不会重播。

计费：开场白音频有一定缓存能力，命中缓存时不计费，如不命中按音频输出 tokens 计费。用量在开场白的 response.done.usage 中返回：

开场白不经过模型推理，按下发的音频时长折算：output\_token\_details.audio\_tokens = 音频秒数 × 25（四舍五入），output\_tokens、total\_tokens 与之相同，其余各项为 0；

被打断或合成失败时，只计已经下发的音频；output\_modalities 为 ["text"] 时没有音频，用量为 0；

命中缓存时 usage 照常返回，各项均为 0。

打断：服务端断句下用户开口会打断开场白（先收到 input\_audio\_buffer.speech\_started，开场白以 response.done（status: "cancelled"）结束），随后正常处理用户的话；也可以发 response.cancel 主动停止。开场白播放期间发 response.create 返回 conversation\_already\_has\_active\_response，请等它的 response.done 或先 response.cancel。

双工断句（server\_duplex\_vad）下，开场白期间用户的附和（“嗯”“好”）也会打断开场白；正常回复不受影响。

合成失败时开场白以 response.done（status: "failed"）结束，会话可继续使用。

相同音色、相同文案的开场白会复用已合成的音频，第二次起首包更快，内容完全一致。平台调整音色后，复用的音频最长 1 小时内更新。

#### 对话阶段

**语音进、语音出（S2S）**

**上传音频**

```
{"type": "input_audio_buffer.append", "audio": "<Base64 PCM16 16kHz 单声道>"}
```

建议每 20 ms 发送一包（640 字节采样数据），按实时速度上传。服务端不限制单包时长和上传速度，大包或一次性灌入的音频也会照常处理，但断句和首包时延按实时流设计，非实时上传时效果和时延没有保证。

不要带 WAV 文件头，不支持 MP3 等压缩格式。

服务端断句下持续上传真实语音和尾部静音即可，不需要 commit。

**服务端断句的事件序列**

实测（server\_vad，用户说“你好，请简单介绍一下你自己”）：

```
input_audio_buffer.speech_started                       用户开口，应立即停止播放本地缓存的助手音频

conversation.item.input_audio_transcription.delta       可重复，用户字幕

input_audio_buffer.speech_stopped                       用户说完

input_audio_buffer.committed                            本段输入已提交

response.created                                        自动开始回复

response.output_item.added

response.content_part.added                             part.type = audio

response.output_audio_transcript.delta                  可重复，助手字幕增量

response.output_audio.delta                             可重复，与字幕交错，24kHz PCM16

conversation.item.input_audio_transcription.completed   用户最终字幕，可能出现在回复中途

response.content_part.done

response.output_audio_transcript.done                   助手完整字幕

response.output_audio.done

response.output_item.done

response.done                                           回复结束，检查 response.status
```

**关键事件处理**

|  |  |
| --- | --- |
| **事件** | **客户端处理** |
| input\_audio\_buffer.speech\_started | 用户开口（含打断）。立即停止播放并清空本地待播音频。 |
| conversation.item.input\_audio\_transcription.delta | 差异：delta 是当前完整文本而不是增量片段，请按 item\_id 整体替换显示。 |
| conversation.item.input\_audio\_transcription.completed | 用户最终文本在 transcript。 |
| response.output\_audio\_transcript.delta | 助手字幕的真正增量，按 response\_id 追加。 |
| response.output\_audio.delta | Base64 解码 delta 后按 24 kHz PCM16 单声道播放。上下行采样率不同，不要按 16 kHz 播放。 |
| response.done | 必须检查 response.status：completed 正常结束，cancelled 被打断，failed 失败（原因在 status\_details），incomplete 生成被截断（status\_details 为 max\_output\_tokens，通常是上下文已满）。 |

**打断**

服务端断句下，用户开口会自动打断当前回复：先收到 input\_audio\_buffer.speech\_started，被打断的回复以 response.done（status: "cancelled"）结束。客户端只需停止本地播放。

业务需要主动停止回复时发送 {"type": "response.cancel"}。

**手动断句（none）**

```
{"type": "input_audio_buffer.append", "audio": "..."}

{"type": "input_audio_buffer.commit"}

{"type": "response.create"}
```

每一轮都按 append\* → commit → response.create 发送。缓冲为空时发 commit 不会触发回复。手动断句下不下发 speech\_started / speech\_stopped；开启识别时仍会收到 transcription.completed。

**语音进、文字出（S2T）**

只需要助手文字时，在会话中设置 "output\_modalities": ["text"]，其余配置与 S2S 相同。也可以在 response.create.response.output\_modalities 中逐次覆盖。

```
{

"type": "session.update",

"session": {

"output_modalities": ["text"],

"audio": {"input": {"format": {"type": "audio/pcm", "rate": 16000}, "turn_detection": {"type": "server_vad"}}}

}

}
```

读取文字的方式：

增量：response.output\_audio\_transcript.delta 的 delta。

完整：response.output\_audio\_transcript.done 的 transcript，或 response.done.response.output[].content[].transcript。

差异（当前版本）：纯文本回复的文字事件沿用语音回复的字幕事件名（response.output\_audio\_transcript.\*，part.type 为 audio），而不是 OpenAI 的 response.output\_text.\*；同时仍会下发 response.output\_audio.delta，不需要时直接丢弃。客户端请按上面的字幕事件读取文字，后续版本对齐 OpenAI 时会提前通知。

**文字进**

用户输入是文字时（例如聊天框、ASR 由业务侧完成），推荐使用手动断句：

```
{"type": "session.update", "session": {"output_modalities": ["audio"], "audio": {"input": {"turn_detection": {"type": "none"}}}}}

{"type": "conversation.item.create", "item": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "用一句话介绍一下深圳。"}]}}

{"type": "response.create"}
```

收到 conversation.item.created 后再发 response.create。写入条目本身不会触发回复。

output\_modalities 为 ["audio"] 时是 T2S（返回语音和字幕），为 ["text"] 时是 T2T。

差异：条目回执是 conversation.item.created，没有 OpenAI GA 的 conversation.item.added / conversation.item.done。

**注入历史对话（QA 对）**

同一连接内的上下文由服务端维护，不需要每轮重发。需要让模型知道之前聊过什么（断线重连恢复会话、从其他渠道转入、带入业务侧已有的问答记录）时，把历史问答对按时间顺序逐条写入：

```
{"type": "conversation.item.create", "item": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "订单 12345 现在什么情况？"}]}}

{"type": "conversation.item.create", "item": {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "订单 12345 已于今天上午十点签收，签收人是公司前台。"}]}}
```

用户消息用 role: "user" + input\_text，助手消息用 role: "assistant" + output\_text。

每条返回一个 conversation.item.created。写入历史不会触发回复，也不会合成语音。

可以连续发送多条，不必逐条等待回执；全部写入后再开始对话。

时机要求（重要）：历史必须在 session.updated 之后、本会话第一次发送 input\_audio\_buffer.append 之前写入。

一旦本会话开始上传音频，之后写入的 user 消息只会被记录，不会进入模型上下文（平台会把它视为本轮语音的识别文本，避免同一句话重复进入上下文）。服务端照常返回 conversation.item.created，不会报错，所以客户端无法从回执上发现历史没有生效。

assistant 消息不受此限制，任何时候写入都会进入模型上下文。

推荐顺序：建连 → session.created → session.update → session.updated → 写入全部历史 → 开始上传音频。

实测效果（服务端断句，写入上面的问答对后用户语音提问“帮我查一下订单号 12345 的物流状态”）：

|  |  |
| --- | --- |
| **类型** | **模型回复** |
| 写入历史 | “刚才咱们提到过，订单 12345 今天上午十点已经签收了，签收人是公司前台……” |
| 未写入历史 | “我没法直接查到订单号 12345 的物流状态……” |
| 先上传音频再写入历史 | 模型不知道历史内容 |

扩展：也可以用一条 conversation.context.create 批量写入，服务端展开为多条条目并回 conversation.context.created（count 为写入条数）：

```
{"type": "conversation.context.create", "items": [

{"type": "message", "role": "user", "content": [{"type": "input_text", "text": "订单 12345 现在什么情况？"}]},

{"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "订单 12345 已于今天上午十点签收，签收人是公司前台。"}]}

]}
```

批量写入的时机要求与逐条写入相同。items 中只支持 message 类型，role 为 user 或 assistant，空文本的条目会被跳过。

需要清空对话上下文（例如检测到风险对话）时发送 扩展 事件 {"type": "conversation.context.clear"}，服务端回 conversation.context.cleared。

**删除会话条目**

需要让模型“忘掉”某条历史（例如用户撤回一句话、删掉一条不该保留的回答、清理敏感内容）时，按条目 ID 删除，协议与 OpenAI Realtime 一致：

```
{"type": "conversation.item.delete", "item_id": "hist-a1", "event_id": "evt-del-1"}
```

成功后服务端回：

```
{"type": "conversation.item.deleted", "item_id": "hist-a1", "event_id": "evt_xxx"}
```

**可以删除的条目和 ID 来源**

|  |  |
| --- | --- |
| **条目** | **使用 ID** |
| 通过 conversation.item.create 写入的历史 | 写入时 item.id 填的 ID（如 hist-a1）；没填则用 conversation.item.created 回执里的 item.id。 |
| 通过 conversation.context.create（扩展）批量写入的历史 | 每条 items[].id 填的 ID。 |
| 用户的一句语音（服务端断句或手动断句） | input\_audio\_buffer.committed 里的 item\_id。 |
| 助手的一次回复 | response.output\_item.added / response.output\_item.done 里的 item.id（与 response.done.response.output[].id 相同） |

建议写入历史时自己填 item.id，删除时直接用，不必再从回执里取。

**执行规则**

回复进行中会排队：有回复正在生成或播放时，删除请求会等这次回复结束（response.done）后再执行，所以 conversation.item.deleted 一定在该 response.done 之后到达。回复不会被打断，需要打断请先发 response.cancel。

后续输入按顺序等待：删除执行期间，同一会话后面发来的音频、commit、conversation.item.create 会排在删除之后按原顺序处理，不会丢。

删除不存在的条目视为成功：item\_id 不存在或已经删过，同样回 conversation.item.deleted，可以放心重试。

只删指定这一条：删除一条问答需要分别删问题和回答两个条目。删用户语音不会自动删对应的助手回复。

断线后失效：条目 ID 只在当前连接内有效，重连后需要按 6.1 重新注入历史。

失败时回标准 error，error.event\_id 为删除请求里带的 event\_id（建议每次删除都带上，便于对应）：

|  |  |
| --- | --- |
| **error.code** | **原因与处理** |
| missing\_item\_id | 没有带 item\_id。 |
| delete\_queue\_overflow | 排队的删除过多（上限 64 条），请等待前面的删除完成。 |
| delete\_rejected | 模型服务拒绝了这次删除，会话可继续使用。 |
| upstream\_timeout | 模型服务 20 秒内没有确认删除。 |
| upstream\_disconnected / upstream\_unavailable | 模型服务连接断开或不可用，删除结果未知。 |
| delete\_delivery\_unknown | 之前有一次删除没有得到确认，模型上下文状态不确定。请发 conversation.context.clear 清空后重新注入，或新建会话。 |

实测效果（写入问答“会员卡号是 HY-7788”后）：

|  |  |
| --- | --- |
| **类型** | **问“我的会员卡号是多少？”** |
| 不删除 | “HY-7788” |
| 删除这条问答后 | “不知道” |

**系统提示词**

平台会在业务的 instructions 基础上自动拼装完整的系统提示词，业务只需关心自己的人设和规则

|  |  |
| --- | --- |
| **组成** | **说明** |
| 业务提示词 | 业务传入的 instructions。不传时使用平台默认人设。 |
| 平台安全要求 | 平台统一维护，始终追加。 |
| 联网搜索说明 | 声明了 {"type": "web\_search"} 时追加，指导模型何时搜索、如何引用结果。 |
| 用户位置和时间 | 追加用户位置（来自握手位置参数，未传为“未知”）和当前北京时间。 |

session.created / session.updated 中的 instructions 只回显业务自己传入的内容，平台拼装的部分不会回显。

response.create.response.instructions 也支持，按同样规则拼装，仅本次回复生效。

业务提示词上限 32 KiB（按 UTF-8 字节计，即 32768 字节）。session.instructions 或 response.instructions 超过上限返回 instructions\_too\_long，该次配置或回复请求不生效，会话可继续使用。

**托管联网搜索（扩展）**

开启方式：在 tools 中声明：

```
{"type": "session.update", "session": {"tools": [{"type": "web_search"}]}}
```

默认不开启，只有声明后模型才能搜索。

搜索由平台执行，结果直接交给模型续答。客户端不需要执行任何函数，也不需要回传 function\_call\_output 或额外 response.create，整个过程在同一个 response\_id 内完成。

{"type": "web\_search"} 可以与业务函数一起声明。

web\_search 是平台保留的函数名：业务声明 {"type": "function", "name": "web\_search", ...} 会返回 invalid\_tool\_name，整条 session.update 不生效。需要联网搜索请声明 {"type": "web\_search"}；业务自己的搜索函数请换一个名字（如 biz\_search）。

session.updated 回显的仍是 {"type": "web\_search"}。

**搜索进度事件**

实测（用户问“今天深圳天气怎么样”）：

```
response.created

response.output_item.added

response.content_part.added

response.web_search_call.in_progress      模型决定搜索

response.web_search_call.searching        开始搜索，queries 为搜索词

response.web_search_call.completed        搜索完成，sources 为来源

response.output_audio_transcript.delta    模型基于搜索结果作答

……

response.done
```

|  |  |
| --- | --- |
| **事件** | **字段** |
| response.web\_search\_call.in\_progress | response\_id、call\_id |
| response.web\_search\_call.searching | queries：搜索词数组 |
| response.web\_search\_call.completed | queries；sources：[{title, url}]，只含带链接的结果；latency\_ms |
| response.web\_search\_call.failed | error\_code：timeout / no\_results / http\_error 等。模型会得到“未查询到对应搜索结果”并继续回答。 |
| response.web\_search\_call.cancelled | 搜索被打断或取消。 |

这些事件只是状态通知，回答是否结束仍以 response.done 为准。不要硬编码唯一的事件顺序，模型可能在搜索前先说一两句话。

示例：

```
{"type": "response.web_search_call.completed", "response_id": "resp_1", "call_id": "call_xxx", "status": "completed",

"queries": ["2026年11月23日深圳天气"], "sources": [{"title": "墨迹天气", "url": "https://..."}], "latency_ms": 1320, "error_code": ""}
```

**搜索结果上报（可选）**

include 中加入 tool\_call.output 后，每次搜索结束还会下发：

```
{

"type": "conversation.function_call_output.done",

"response_id": "resp_1",

"call_id": "call_xxx",

"name": "web_search",

"arguments": "{\\"query\\":[\\"2026年11月23日深圳天气\\"]}",

"status": "completed",

"output": "[web_doc 1 begin]\\n[search query] 2026年11月23日深圳天气\\n……",

"latency_ms": 1320

}
```

status 为 completed / failed / canceled。该事件仅用于业务落库审计，不需要客户端回应。

**限制**

单次回复最多一个搜索批次，批次内最多 10 个搜索词。

默认搜索总预算 5 秒（含一次重试），超时按失败处理。

用户打断时进行中的搜索会被取消。

每次搜索都计入 response.done.usage.web\_search（含被撤销的预推理发起的搜索）。

**业务函数调用**

**声明**

```
{

"type": "session.update",

"session": {

"instructions": "你是快递客服。用户询问订单物流时，必须调用 query_order 查询后再回答，不要编造。",

"tools": [{

"type": "function",

"name": "query_order",

"description": "根据订单号查询快递物流状态。",

"parameters": {

"type": "object",

"properties": {"order_id": {"type": "string", "description": "订单号"}},

"required": ["order_id"]

}

}]

}

}
```

函数名不能使用平台保留名 web\_search，否则返回 invalid\_tool\_name。

**调用与回传**

模型决定调用函数时，下发 conversation.function\_call\_arguments.done：

```
{"type": "conversation.function_call_arguments.done", "response_id": "resp_1", "item_id": "item_1",

"call_id": "chatcmpl-tool-a109d3ce68596212", "name": "query_order", "arguments": "{\\"order_id\\": \\"12345\\"}"}
```

业务校验参数并执行函数，用 conversation.item.create 回传结果，output 为字符串：

```
{"type": "conversation.item.create", "item": {"type": "function_call_output", "call_id": "chatcmpl-tool-a109d3ce68596212",

"output": "{\\"order_id\\":\\"12345\\",\\"status\\":\\"派送中\\"}"}}
```

服务端收到结果后自动续答，在同一个 response\_id 内继续下发助手字幕和语音，最后 response.done。

差异：

函数调用意图的事件名是 conversation.function\_call\_arguments.done（OpenAI 为 response.function\_call\_arguments.done），且只下发 done，没有 delta。

回传结果后服务端自动续答，不需要也不要再发 response.create（OpenAI 需要客户端显式创建下一个回复）。

服务端断句下，用户开始新一轮说话会撤销还未回传结果的调用，迟到的结果直接丢弃。

**一次回复内连续调用多个函数**

续答时模型可以根据上一个函数的结果继续调用下一个函数，例如先 search\_wiki 拿到文档索引，再 read\_wiki\_details 读取正文，最后作答。每次调用的处理方式均为：收到 conversation.function\_call\_arguments.done 就执行并回传 function\_call\_output，直到收到 response.done。整个过程都在同一个 response\_id 内，期间不要发 response.create。

```
→ response.create（或服务端断句判停）

← conversation.function_call_arguments.done   name=search_wiki

→ conversation.item.create                     function_call_output（索引）

← conversation.function_call_arguments.done   name=read_wiki_details

→ conversation.item.create                     function_call_output（正文）

← response.output_audio_transcript.delta / response.output_audio.delta …

← response.done
```

一次回复最多连续调用 5 次函数。达到上限后，模型基于已有结果直接作答，不再调用函数。

需要多步调用时，建议在 instructions 和函数 description 里写清楚调用顺序，例如“拿到索引后需调用 read\_wiki\_details 读取正文”。

tool\_choice 为 none（会话级或本次 response.tool\_choice）时，续答同样不调用函数。

托管联网搜索返回结果后直接作答，不会再接着调用函数。

**函数调用历史**

业务函数的调用（函数名、参数）和回传的结果会作为对话上下文保留，后续轮次的回复可以直接引用。例如上一轮已经查过订单 12345，用户追问“那个订单几点到”时，模型会基于上一轮的结果回答，不会重复调用函数。

托管联网搜索的结果原文较长，作答后不保留在上下文中，只保留助手的回复。

上下文过长时，较早的对话（包括函数调用与结果）会被压缩为摘要。

上下文压缩：对话上下文达到一定长度后，平台会把较早的对话（包括函数调用与结果）总结为一段摘要，模型基于“摘要 + 最近的对话”作答，以控制首包延迟和用量。压缩时机可在握手时按会话设置：

|  |  |
| --- | --- |
| **memory\_init\_threshold** | **效果** |
| 不传 | 使用平台默认阈值。 |
| 正整数，如 8000 | 上下文达到约 8000 token 时首次生成摘要，之后随对话增长定期更新。 |
| 0 | 关闭本会话的上下文压缩，不生成摘要，完整保留全部对话。  注意：模型上下文有限，不压缩容易触发上限。 |

```
ws://pre.api.taiji.woa.com/ws/openapi/v1/openai/realtime?model=hy-realtime&token=xxx&memory_init_threshold=0
```

关闭压缩后上下文只增不减，长会话的首包延迟和 input\_tokens 会随轮数持续上升；上下文超过模型上限后，回复以 response.done（status: "incomplete"，status\_details: "max\_output\_tokens"）结束。建议只在会话较短、或需要逐字保留全部历史的场景关闭。

取值在握手时固定，会话中途不能修改；非整数按“不传”处理。

生成摘要产生的用量不计入 usage。

**停顿预推理（一推到底）**

停顿预推理是指：服务端断句检测到用户短暂停顿时提前启动推理；用户确实说完时直接沿用这次结果，首包延迟更低；用户继续说话时，提前的结果被静默撤销，等用户说完再推理。关闭后为“一推到底”：只在判定用户说完后推理一次，不做提前推理。

**控制参数**

按会话控制：在握手 URL 上加 speculation=off 即为一推到底，不传保持默认（开启预推理）。

```
ws://<HOST>/ws/openapi/v1/openai/realtime?model=hy-realtime&token=<TOKEN>&speculation=off
```

|  |  |  |  |  |
| --- | --- | --- | --- | --- |
| **参数** | **位置** | **取值** | **默认** | **说明** |
| X-HY-Speculation | 握手请求头 | off（也接受 false / 0 / disabled，不区分大小写） | 不传，即开启 | 与查询参数等效，两者都带时以请求头为准。 |
| speculation | 握手 URL 查询参数 | off（也接受 false / 0 / disabled，不区分大小写） | 不传，即开启 | / |

只在握手时生效，会话内不能切换；需要切换请新建连接。session.update 中没有对应字段。

只能关闭，不能强制开启：传 on 或其他取值等同于不传。平台统一关闭预推理时（运维开关），传 on 也不会打开。

会话实际生效的模式回显在 session.created / session.updated 的扩展字段 session.hy\_speculation 中，取值 on / off，可据此确认参数是否生效。

平台另有一个统一开关：七彩石 hunyuan-wave-tob-agent 分组 config.json 中的 speculation\_enabled（默认开启），由平台侧维护，业务方无需关注。最终是否预推理 = 平台开关开启 且 业务未传 speculation=off。

**开启与关闭的区别**

|  |  |  |
| --- | --- | --- |
| **类型** | **开启预推理（默认）** | **一推到底** |
| 推理时机 | 用户短暂停顿时提前推理，说完后直接使用 | 判定用户说完后才推理 |
| 首包延迟 | 更低 | 比开启时高约“停顿判定到说完判定”的间隔 |
| 模型调用次数 | 用户停顿多时可能多次推理，只有最后一次下发 | 每轮一次 |
| 计费 | 被撤销的预推理也计费，用户停顿越多、用量越高；已计入 response.done.usage，并在 speculative\_token\_details 单列 | 每轮只计一次推理，基本没有预推理用量 |
| 客户端看到的事件 | 只有最终那一次回复，被撤销的候选回复、函数调用、联网搜索都不会下发 | 同左 |
| 业务函数调用 | 只下发最终采纳的那次 conversation.function\_call\_arguments.done，被撤销的不下发 | 同左 |
| 适用断句 | server\_vad / server\_duplex\_vad；手动断句 none 不涉及 | 同左 |

**用量统计（usage）**

每个回复结束时，response.done.response.usage 给出本次回复消耗的 token，即计费用量；声明了托管联网搜索的会话还会带搜索次数 web\_search。token 部分结构与 [OpenAI Realtime 的 usage](https://developers.openai.com/api/docs/api-reference/realtime-server-events/response/done) 一致，另有一个扩展字段 speculative\_token\_details。completed、cancelled、failed、incomplete 四种状态的 response.done 都带 usage。

|  |  |  |
| --- | --- | --- |
| **关注项** | **字段** | **含义** |
| 输入文本 token | input\_token\_details.text\_tokens | 系统提示词、对话历史、工具结果、用户文本等 |
| 输入音频 token | input\_token\_details.audio\_tokens | 用户上传的语音 |
| 输出文本 token | output\_token\_details.text\_tokens | 模型生成的文字（含函数调用参数） |
| 输出音频 token | output\_token\_details.audio\_tokens | 合成语音 |
| 缓存命中文本 token | input\_token\_details.cached\_tokens\_details.text\_tokens | 输入文本中命中前缀缓存的部分 |
| 缓存命中音频 token | input\_token\_details.cached\_tokens\_details.audio\_tokens | 输入音频中命中前缀缓存的部分 |

total\_tokens / input\_tokens / output\_tokens / cached\_tokens 都是由上面几项加出来的汇总值。

**结构示例**

```
{

"type": "response.done",

"response": {

"id": "resp_2",

"status": "completed",

"usage": {

"total_tokens": "4059",

"input_tokens": "2600",

"output_tokens": "1459",

"input_token_details": {

"text_tokens": "2528",

"audio_tokens": "72",

"cached_tokens": "2368",

"cached_tokens_details": {"text_tokens": "2368", "audio_tokens": "0"}

},

"output_token_details": {"text_tokens": "173", "audio_tokens": "1286"},

"speculative_token_details": {

"total_tokens": "1788",

"input_tokens": "1286",

"output_tokens": "502",

"input_token_details": {

"text_tokens": "1264",

"audio_tokens": "22",

"cached_tokens": "1216",

"cached_tokens_details": {"text_tokens": "1216", "audio_tokens": "0"}

},

"output_token_details": {"text_tokens": "67", "audio_tokens": "435"}

}

}

}

}
```

差异：数值目前以字符串下发（如 "4059"），OpenAI 为数字。解析时请同时兼容两种形式，例如 Python 用 int(v)。

本次回复没有被撤销的预推理时，speculative\_token\_details 为 null。

**字段与计算公式**

一次推理指模型被调用一次。一个回复可能包含多次推理：调用函数或联网搜索时，模型先推理一次产出调用，拿到结果后再推理一次续答；开启停顿预推理时，用户每次停顿都可能触发一次提前推理。

单次推理的各项：

|  |  |
| --- | --- |
| **项** | **来源** |
| 输入文本 | 该次推理送入模型的全部非音频 token（系统提示词、历史、工具结果、用户文本） |
| 输入音频 | 该次推理送入模型的音频 token |
| 缓存文本 / 缓存音频 | 输入中命中前缀缓存的部分，分别是输入文本 / 输入音频的子集 |
| 输出文本 | 该次推理生成的 token（含函数调用参数） |
| 输出音频 | 该次推理的文字合成语音时产生的音频 token |

一个回复的 usage（即计费用量）由下列公式得出，Σ 对“本回复的全部推理 + 此前被撤销的预推理”求和，两者都计费：

```
input_token_details.text_tokens                    = Σ 输入文本

input_token_details.audio_tokens                   = Σ 输入音频

input_token_details.cached_tokens_details.text_tokens  = Σ 缓存文本

input_token_details.cached_tokens_details.audio_tokens = Σ 缓存音频

output_token_details.text_tokens                   = Σ 输出文本

output_token_details.audio_tokens                  = Σ 输出音频

﻿

input_token_details.cached_tokens = cached_tokens_details.text_tokens + cached_tokens_details.audio_tokens

input_tokens  = input_token_details.text_tokens  + input_token_details.audio_tokens

output_tokens = output_token_details.text_tokens + output_token_details.audio_tokens

total_tokens  = input_tokens + output_tokens
```

几个要点：

缓存 token 已包含在输入 token 里，不要再与输入相加。未命中缓存的输入 = text\_tokens − cached\_tokens\_details.text\_tokens（音频同理）。

每次推理都会完整计一次输入。工具轮、预推理等多次推理时，输入文本通常明显大于用户本轮说的话：每次推理都包含系统提示词和全部历史，但多数会命中缓存，可结合缓存项判断。

输出音频按合成语音的 token 计，不按播放时长计。被打断的回复只计已经合成的部分。

平台内部的记忆压缩推理不计入 usage。

**预推理用量（speculative\_token\_details，扩展）**

开启停顿预推理时（默认开启），用户每次短暂停顿都可能触发一次提前推理。用户继续说话时，这次推理被撤销，结果不会下发，但它已经实际消耗了模型算力。

被撤销的预推理同样计费，计入规则：

1. 并入随后结束的那个回复的 usage 各项。usage 就是该轮的完整计费用量，业务方直接按 usage 计费即可。

2. 同时在 speculative\_token\_details 中单独列出，结构与 usage 相同（不再嵌套），表示 usage 里有多少来自被撤销的预推理，仅用于核对和分析，不影响计费。

```
计费用量            = usage（已包含被撤销的预推理）

其中被撤销的预推理  = speculative_token_details

其中本回复实际下发  = usage − speculative_token_details（逐项相减）
```

注意：

不要把 speculative\_token\_details 再加到 usage 上，那样会重复计费；也不要从 usage 中减掉它再计费，那样会少计。

被撤销的预推理没有自己的 response.done，统一计入下一个结束的回复。

用户停顿越频繁，预推理被撤销的次数越多，用量越高。对成本敏感、能接受更高首包延迟的场景，可以在握手时加 speculation=off 改为一推到底，这时被撤销的推理明显减少，speculative\_token\_details 多数情况下为 null。

**不同结束情况下的用量**

|  |  |
| --- | --- |
| **场景** | **客户端收到的 usage** |
| 正常结束（completed） | 本回复的完整用量。 |
| 被打断（cancelled，用户开口或 response.cancel） | 截至打断时已消耗的用量。打断后模型可能还会多生成几个 token，这部分同样计费，计入下一个回复的 usage（并在其 speculative\_token\_details 中单列）。 |
| 失败（failed） | 截至失败时已消耗的用量。 |
| 生成被截断（incomplete） | 截至截断时已消耗的用量。上下文已满时 input\_tokens 接近模型上限，同样计费。 |
| 客户端主动断开 | 连接已断，收不到 response.done。平台侧按断开时已消耗的用量记账。 |

**联网搜索用量（web\_search，扩展）**

声明了托管联网搜索（{"type": "web\_search"}）的会话，回复里只要发起过搜索，response.done.response.usage 就会多一个 web\_search 字段，给出本次回复的搜索次数。没有搜索的回复不带这个字段。

```
"usage": {

"total_tokens": "...",

"input_token_details": {"...": "..."},

"output_token_details": {"...": "..."},

"web_search": {

"calls": 2,

"queries": 2,

"speculative": {"calls": 1, "queries": 1}

}

}
```

|  |  |
| --- | --- |
| **字段** | **含义** |
| web\_search.calls | 托管搜索的调用次数：模型每发起一次 web\_search 调用、且确实向搜索接口发出了请求，计 1 次。 |
| web\_search.queries | 实际请求搜索接口的搜索词个数：一次调用可以带多个搜索词（最多 10 个），按实际发出的个数计，重试不重复计。 |
| web\_search.speculative | 其中被撤销的预推理发起的部分，结构同上。没有时不出现。 |

与 token 不同，搜索次数是普通数字（不是字符串）。

计数规则

搜索失败（超时、无结果）、被用户打断取消的调用同样计数：请求已经发到搜索接口。

模型给出的搜索参数非法、平台没有发出任何搜索请求的调用不计数（此时平台直接念一句固定兜底话术，不走搜索）。

业务自己声明并执行的函数不算在这里，只统计平台托管的 web\_search。

预推理产生的搜索同样计费

停顿预推理期间模型也可能发起搜索。用户继续说话、这次预推理被撤销时，搜索结果不会下发，客户端也看不到对应的 response.web\_search\_call.\* 事件，但搜索请求已经实际发出，同样计费。规则与 token 用量一致：

被撤销的搜索并入随后结束的那个回复的 web\_search.calls / queries；

同时在 web\_search.speculative 中单列，仅用于核对，不影响计费：不要再额外相加，也不要扣除。

```
计费搜索次数        = web_search.calls / web_search.queries（已包含被撤销的预推理）

其中被撤销的预推理  = web_search.speculative

其中本回复实际使用  = web_search − web_search.speculative（逐项相减）
```

上面的示例表示：本回复共计费 2 次搜索调用、2 个搜索词，其中 1 次来自被撤销的预推理，1 次是最终回复用到的搜索。

不同结束情况：与 11.4 相同。被打断（cancelled）、失败（failed）的回复照常带已发出的搜索次数；客户端主动断开时收不到 response.done，平台侧照常记账。业务方按会话统计时，把所有 response.done.usage.web\_search 逐项相加即可。

### 常见错误码

|  |  |
| --- | --- |
| **code** | **原因与处理** |
| unknown\_event | 不支持的客户端事件。 |
| empty\_session | session.update 的 session 为空，或 instructions 为空字符串。 |
| invalid\_turn\_detection | 不支持的断句类型。 |
| vad\_mode\_locked | 已上传音频后切换断句方式，请新建会话。 |
| response\_create\_not\_allowed | 服务端断句下手动发送了 response.create。 |
| missing\_audio / invalid\_audio | append 的 audio 为空或不是合法 Base64。 |
| missing\_item | conversation.item.create 缺少 item。 |
| missing\_item\_id / delete\_\* | 删除会话条目失败。 |
| invalid\_item\_type | conversation.item.create 的 item.type 不是 message / function\_call\_output。 |
| invalid\_output\_modalities | output\_modalities（或 modalities）含 text / audio 以外的值。 |
| invalid\_tool\_choice | session.tool\_choice 或 response.tool\_choice 不是 auto / none（如 required、指定函数）。 |
| invalid\_audio\_format | audio.input.format 不是 {"type": "audio/pcm", "rate": 16000}，或 audio.output.format 不是 {"type": "audio/pcm", "rate": 24000}。 |
| session\_not\_configured | 发送 session.update 之前上传了音频或请求回复。补发 session.update 后即可继续。 |
| instructions\_too\_long | session.instructions 或 response.instructions 超过 32 KiB（32768 字节）。 |
| invalid\_greeting | greeting\_config 不是对象，或 enable 为 true 时 content 为空、超过 1024 个字符。 |
| conversation\_already\_has\_active\_response | 开场白播放期间发送了 response.create，请等它的 response.done 或先 response.cancel。 |
| invalid\_tool\_name | 业务函数使用了平台保留名 web\_search。需要联网搜索请声明 {"type": "web\_search"}，业务函数请改名。 |
| invalid\_include | include 不是字符串数组。 |
| input\_audio\_failed | 断句服务中断。继续上传音频即可，会话可继续使用，必要时让用户重说被中断的那句。 |
| upstream\_unavailable | 语音服务暂不可用（建连失败），连接随后以 1011 关闭，请退避重连。 |
| upstream\_disconnected | 语音服务中途断开，会话已结束，连接随后以 1011 关闭，请重连并重新注入历史。 |

**错误事件**

```
{"type": "error", "event_id": "evt_xxx", "error": {"type": "invalid_request_error", "code": "unknown_event", "message": "unknown client event type: \\"not.a.real.event\\"", "param": ""}}
```

error.type = invalid\_request\_error：请求不合法，message 为具体原因，param 指出出错字段。请修正请求，会话可以继续使用。

error.type = server\_error：服务端错误，可重试或重建会话。

生成过程中的失败还会以 response.done（status: "failed"）结束该回复。

上下文已满等原因导致生成被截断时，回复以 response.done（status: "incomplete"）结束，不下发 error 事件

**连接关闭**

|  |  |
| --- | --- |
| **close code** | **含义** |
| 1000 | 会话正常结束。 |
| 1011 | 服务端异常，关闭前会先下发 server\_error（upstream\_unavailable / upstream\_disconnected）。 |
| 鉴权失败 | 太极网关以 close 帧关闭，原因 Authentication failed。 |

断线重连时请重新 session.update，并在第一次上传音频前重新注入需要的历史。复用原来的 session\_id 不会自动恢复对话。