# MiniMax 语音合成概述

## 概述

TokenHub 已上线 MiniMax 语音系列能力，覆盖语音合成、音色克隆、音色设计三大场景，共 11 个接口：同步链路 3 个、异步链路 3 个、音色与文件资源管理 4 个、流式语音合成（WebSocket）1 个。

各接口的完整参数取值范围、枚举明细、音色列表等，请参见 [MiniMax API 文档](https://platform.minimaxi.com/docs/api-reference/speech-t2a-http)。

**说明：**

MiniMax 语音系列按计费字符数折算 token 计费。计费字符数规则：汉字按 2 个字符计，英文字母、数字、标点（含中文标点）、空格、回车按 1 个字符计。

调用音色克隆 / 音色设计接口本身不收取克隆或设计费用。音色费用为固定 990000 tokens，在首次使用该 voice\_id 进行语音合成时，一次性并入该次语音合成请求的 usage.total\_tokens。因此首次合成可能出现"文本很短、token 数很高"的情况，属正常计费，不是计算错误。

同一 voice\_id 自第二次使用起不再重复计入音色费用，仅按文本计费。

克隆与设计接口中的试听音频按字符计费。

查询音色、更新音色、删除音色、上传复刻音频四个接口不参与计费。

具体价格请参见 [TokenHub 计费说明](https://cloud.tencent.com/document/product/1823/130055#voice-generation-price-section)。

## 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

已在 [控制台-在线推理-语音模型](https://console.cloud.tencent.com/tokenhub/inference?serviceType=SPEECH) 开启对应模型的后付费，并确认 API Key 有权访问目标模型。

**说明：**

所有示例中的 YOUR\_API\_KEY 均需替换为您自己的国内站 API Key。鉴权方式为 Authorization: Bearer YOUR\_API\_KEY，请使用同一站点的 API Key 与接口地址。

## 通用请求约定

|  |  |
| --- | --- |
| 项 | 值 |
| 服务地址（HTTP） | https://tokenhub.tencentmaas.com |
| 服务地址（WebSocket） | wss://tokenhub.tencentmaas.com |
| Content-Type | application/json（GET 接口可省略；WebSocket 不适用） |
| 鉴权 | Authorization: Bearer YOUR\_API\_KEY |

## 接口总览

|  |  |  |  |  |
| --- | --- | --- | --- | --- |
| # | 接口路径 | 方法 | 超时 | 说明 |
| 1 | /v1/wand/minimax-tts/sync\_tts | POST | 90s | 同步语音合成 |
| 2 | /v1/wand/minimax-tts/sync\_clone | POST | 90s | 同步音色克隆 |
| 3 | /v1/wand/minimax-tts/sync\_design | POST | 90s | 同步音色设计 |
| 4 | /v1/wand/minimax-tts/resource/voice\_query | POST | 30s | 查询可用音色（不计费） |
| 5 | /v1/wand/minimax-tts/resource/voice\_update | POST | 30s | 更新指定音色（不计费） |
| 6 | /v1/wand/minimax-tts/resource/voice\_delete | POST | 30s | 删除指定音色（不计费） |
| 7 | /v1/wand/minimax-tts/async\_tts | POST | 30s | 异步语音合成（提交任务） |
| 8 | /v1/wand/minimax-tts/async\_design | POST | 30s | 异步音色设计（提交任务） |
| 9 | /v1/wand/minimax-tts/tasks/{task\_id} | GET | 30s | 异步任务结果查询（async\_tts / async\_design 共用） |
| 10 | /v1/wand/minimax-tts/resource/file\_upload | POST | 30s | 上传复刻音频（不计费） |
| 11 | /v1/wand/ws/{model} | WSS | 会话级 | 流式语音合成（WebSocket） |

说明： HTTP 接口超时仅指提交请求的超时时间；异步任务的实际处理时长由文本长度与音色设计复杂度决定，需通过任务查询接口轮询获取结果，超时返回 504001。WebSocket 接口为会话级长连接，不适用上述超时与轮询。

## 支持模型

说明： 2.8 为最新版本，也是 MiniMax 官方文档默认示例模型，能力最完整（唯一支持语气词标签），建议优先选用；Turbo 为极速版，适合对时延敏感的场景。

|  |  |  |
| --- | --- | --- |
| 模型 ID | 类型 | 能力说明 |
| minimax-speech-2.8-hd | 合成 | 最新高保真版，支持情绪控制、语气词标签、声音效果器、字幕。 |
| minimax-speech-2.8-turbo | 合成 | 最新极速版，能力同 2.8-HD，时延更低。 |
| minimax-speech-2.6-hd | 合成 | 高保真版，支持情绪控制、声音效果器、字幕。 |
| minimax-speech-2.6-turbo | 合成 | 极速版，能力同 2.6-HD。 |
| minimax-speech-02-hd | 合成 | 高保真版，支持基础情绪控制与字幕。 |
| minimax-speech-02-turbo | 合成 | 极速版，能力同 02-HD。 |
| minimax-voice-clone | 克隆 | 音色克隆 |
| minimax-voice-design | 设计 | 音色设计 |