# Hy 语音同传

## 概述

TokenHub 已上线语音同传能力，本文对应**混元语音同传**调用指南。模型为 `hy-simulmt`。接口对实时音频流做中英互译，边说边出译文字幕与译音音频。

## 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

### 模型列表

|  |  |  |
| --- | --- | --- |
| 模型名称 | model（调用参数） | 能力说明 |
| Hy SimulMT | `hy-simulmt` | 腾讯混元推出的实时同声传译大模型，支持中文与英文之间的双向语音到语音翻译。说话人的音频可以持续输入，模型边听边译，同步给出译文文字与语音。 |

## 语音同传

### 1. 接口描述

本接口基于 WebSocket 协议，对实时音频流进行同声传译，边说边出译文字幕与译音音频。主要特点：

1. 中英互译：低延迟流式输出。

2. 定向翻译：由 target 指定目标语言，模型不做源语言自动识别。

3. 同步下发译音：输出译文字幕的同时，流式返回合成译音（PCM 音频）。

4. 保留音色：开启音色克隆时，译音保留说话人音色特征。

5. 内容安全审核：译文经安全审核，命中时结束会话并提示。

### 2. 接口要求

|  |  |
| --- | --- |
| 内容 | 说明 |
| 支持语种 | 中英互译；模型不做源语言自动识别，由 target 指定目标语种 (zh/en)。 |
| 音频属性 | 16 bit（s16le）、单声道。 |
| 上行采样率 | 8000 / 16000 / 24000 / 48000，由握手参数 input\_sample\_rate 声明。  建议传实际采集采样率，服务端自动转换到模型所需采样率。 |
| 译音采样率 | 由服务端 TTS 配置决定（通常 24000），以 tts\_start / audio 事件的 sample\_rate 字段为准。 |
| 请求协议 | WebSocket（wss://） |
| 请求地址 | wss://tokenhub.tencentmaas.com/v1/tenlai/ws/simulmtproxy/hy/simul\_translate?{请求参数} |
| 接口鉴权 | api\_key（握手 query 上送） |
| 响应格式 | text message（JSON 字符串）+ binary message（译音 PCM 音频） |
| 数据发送 | 持续上传 PCM 二进制帧，建议按 200~250ms / 帧、以接近 1:1 实时速率发送；暂停时发全零 PCM 保活。 |

### 3. 接口调用流程

**说明：**

分为握手阶段与同传阶段。服务端返回两类消息：

1. **text message**：JSON 字符串，承载握手就绪、译文字幕、译音事件、会话结束等；统一含 event 字段区分类型。

2. **binary message**：译音 PCM 音频字节。

#### 3.1 公共说明：text message

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 描述 |
| event | string | 消息类型：ready / chunk / flush / tts\_start / audio / tts\_end / tts\_error / tts\_done / voice\_clone / tts\_unavailable / done / error |
| action | string | 仅 chunk / flush：EMIT=本窗口产出稳定增量译文；WAIT=本窗口暂无译文 |
| index | int | 翻译窗口序号（chunk / flush） |
| start\_ms / end\_ms | int | 该窗口对应的上行音频时间范围（毫秒） |
| text | string | 译文（chunk/flush 为增量片段；tts\_start 为该段待合成译文） |
| source\_text | string | 源文增量（同时返回原文时携带） |
| source\_text\_full | string | 累计源文全文（源文被修正时整段给出） |
| seq | int | 译音段序号（tts\_\* / audio） |
| sample\_rate | int | 译音采样率（tts\_start / audio） |
| audio\_bytes | int | 该段译音 PCM 字节数（tts\_end / tts\_error） |
| voice\_id | string | 会话标识，回显于 ready 与 done 两帧 |
| request\_id | string | 计费调用链标识，回显于 done 帧 |
| detail | string | 错误说明（error / tts\_error / tts\_unavailable） |

#### 3.2 公共说明：event

|  |  |  |
| --- | --- | --- |
| event | 携带字段 | 描述 |
| ready | voice\_id | 握手就绪，通道可开始推流 |
| chunk | index / start\_ms / end\_ms / action / text / source\_text / source\_text\_full | 翻译窗口输出（增量译文） |
| flush | 同 chunk | 段落刷新补翻 |
| tts\_start | seq / text / sample\_rate | 某段译音开始合成 |
| audio | seq / sample\_rate / encoding | 一帧译音元数据；encoding:"binary-next" 表示紧跟的下一个二进制帧为该段 PCM。 |
| tts\_end | seq / audio\_bytes | 某段译音结束 |
| tts\_error | seq / partial / audio\_bytes / detail | 某段合成失败（译文继续，该段不重播） |
| tts\_done | complete / failed\_segments / sample\_rate | 全部译音完成 |
| voice\_clone | revision / reference\_seconds / source\_end\_ms | 音色克隆参考更新 |
| tts\_unavailable | detail | 克隆参考音频不足（译文不受影响） |
| done | full\_text / source\_text / complete / duration\_ms / num\_chunks / voice\_id / request\_id | 会话结束 |
| error | detail | 会话出错 |

#### 握手阶段

**请求格式**

```
wss://tokenhub.tencentmaas.com/v1/tenlai/ws/simulmtproxy/hy/simul_translate?{请求参数}
```

**请求参数**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数名称 | 必填 | 类型 | 描述 |
| model | 是 | string | 模型标识，固定 hy-simulmt |
| api\_key | 是 | string | 鉴权密钥 |
| target | 是 | string | 目标语言：zh（译成中文）/ en（译成英文）。须与实际源语言对应（见 2. 接口要求） |
| input\_sample\_rate | 是 | int | 上行音频采样率：8000/16000/24000/48000，建议传实际采集采样率 |
| voice\_id | 是 | string | 会话唯一标识，由客户端生成（建议 UUID），每次建立连接新生成。  用于全链路问题定位；缺失将被拒绝（HTTP 400） |

**说明：**

voice\_id 绑定单次 WebSocket 连接，连接中断（正常结束 / 失败 / 错误）即作废，重新发起同传须生成新的 voice\_id。请在客户端自行保存本次会话的 voice\_id，以便排查问题时定位。

**请求响应**

握手成功后，服务端下发 ready 事件表示同传通道已就绪，客户端收到后开始上传音频：

```
{"event": "ready", "voice_id": "e2141c0a-..." }
```

握手失败（参数非法 / 上游不可用 / 鉴权失败等）下发错误消息后关闭连接：

```
{"code": 4502, "message": "语音服务暂时不可用，请稍后重试"}
```

**说明：**

WebSocket onopen（连接升级成功）不等于握手成功——此后服务端还需建立上游连接并完成就绪校验。请以收到 ready 事件为握手成功的判定；缺少 model 等 URL 必填参数时，连接在升级前即被拒绝（HTTP 400，无 WebSocket 连接）。

#### 同传阶段

**上传数据**

持续上传 PCM 二进制帧：16 bit、单声道、采样率与 input\_sample\_rate 一致；建议 200~250ms / 帧，以接近 1:1 实时速率发送。

静音保活：暂停采集期间须持续发送全零 PCM 帧（同帧率），否则连接会因空闲超时被断开；恢复后改发真实音频即可。

结束：发送结束消息，服务端继续返回剩余译文与译音直至 done：

```
{"eof": true}
```

**说明：**

结束信号为 {"eof":true}。同传阶段不支持其他文本控制消息，也不支持会话中变更目标语言或音色。需变更请断开后以新 voice\_id 重新握手。

**接收消息**

典型消息序列

```
ready

→ chunk{action:WAIT}                  （首窗暂无译文）

→ chunk{action:EMIT, text, source_text}（增量译文，不回改）

→ tts_start{seq, text, sample_rate}    （该句译音开始）

→ audio{seq, encoding:"binary-next"} → [binary PCM]  （译音分片，可多次）

→ tts_end{seq, audio_bytes}

→ …（字幕 / 译音循环滚动）

→ done{full_text, complete, voice_id, request_id}

→ 连接关闭
```

**① 译文字幕（chunk / flush）**

```
{"event":"chunk","index":2,"start_ms":1600,"end_ms":3200,"action":"EMIT","text":"Yeah, right, ","source_text":"嗯，对，"}
```

action=EMIT：text 为稳定增量译文，直接追加显示，不回改（无传统 ASR 的 partial→final 回改问题）；

action=WAIT：text 为空，跳过；

完整字幕 = 所有 EMIT 的 text 顺序拼接；done.full\_text 为最终全文。

**② 译音音频（tts\_start / audio / binary / tts\_end）**

```
{"event":"tts_start","seq":1,"text":"Yeah, right.","sample_rate":24000}

{"event":"audio","seq":1,"sample_rate":24000,"encoding":"binary-next"}
```

随后紧跟一个 binary message（该段 PCM 字节）。一段译音会有多个 audio + binary 分片，最后以 tts\_end 收尾：

```
{"event":"tts_end","seq":1,"audio_bytes":48000}
```

译音为 s16le / 单声道，采样率以事件 sample\_rate 为准（通常 24000），与上行采样率无关；

可边收边播（流式）；tts\_error 表示该段合成失败、译文继续但该段不重播。

**③ 会话结束（done）**

```
{"event":"done","full_text":"...","complete":true,"duration_ms":45200,"num_chunks":30,"voice_id":"e2141c0a-...","request_id":"req-..."}
```

complete=false 表示部分音频未翻译完整；

voice\_id 回显本次会话标识，request\_id 为计费调用链标识——请在客户端记录，排查问题 / 核对计费时提供。

**说明：**

内容安全审核命中时，服务端会先下发一帧带 end\_reason:"sensitive" 的译文（标注命中片段），再下发一帧 {"code":4403,"message":"抱歉，您的内容命中安全审核，本次同传已结束，请调整表述后重新开始"}，随后关闭连接。

## 错误码

错误消息格式为 `{"code": <数值>, "message": "<说明>"}`，下发后关闭连接。

|  |  |
| --- | --- |
| 数值 | 说明 |
| HTTP 400 | URL 必填参数缺失（如缺 model / voice\_id），连接在 WebSocket 升级前被拒绝，无 WebSocket 连接 |
| 4403 | 内容安全审核命中，本次同传结束，请调整表述后重新开始 |
| 4502 | 语音服务暂时不可用（参数非法 / 上游不可用 / 鉴权失败 / 并发超限等统一归类），请稍后重试 |