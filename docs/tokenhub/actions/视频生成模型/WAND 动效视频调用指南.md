# WAND 动效视频调用指南

## 概述

﻿[Tencent Cloud WAND（腾讯云音视频 AI）](https://cloud.tencent.com/product/wand)是腾讯云面向音视频场景打造的 AI 能力品牌。音视频场景复杂多样，通用 AI 难以直接发挥效果；WAND 依托腾讯云多年音视频技术积累与海量业务实践，将多模态大模型与音视频工程经验深度结合，提供经真实场景验证的 AI 能力。

WAND-Vega-Motion 是一款高性价比、代码驱动的动效视频生成服务。用户可以通过自然语言描述需求，或上传已有的内容素材，Motion 将自主完成从需求理解、内容梳理、分镜编排、动效制作到配音配乐的全流程创作，输出信息清晰准确、风格鲜明的视频，适合教育培训的知识讲解、医疗行业的专业信息呈现、品牌营销的产品展示、数据报告的动态呈现（例如金融、政务、新闻、赛事数据）等场景。

## 前提条件

已 [注册腾讯云](https://cloud.tencent.com/document/product/378/17985) 账号并开通 TokenHub 服务。

已在 [TokenHub 控制台](https://console.cloud.tencent.com/tokenhub/apikey) 获取 API Key。

在 [控制台-在线推理-视觉模型](https://console.cloud.tencent.com/tokenhub/inference?regionId=1&serviceType=VISION) 处，找到 wand-vega-motion-1.0-lite 服务，在操作栏中开启后付费。

**说明：**

下文所有示例中的 YOUR\_API\_KEY 均需替换为您自己的 API Key，鉴权方式为请求头 Authorization: Bearer YOUR\_API\_KEY。

## **调用流程**

视频生成耗时与生成视频的时长相关，接口采用**异步调用**模式，统一分两步：

1. **提交任务**：调用 `POST /v1/wand/vega-motion`，成功返回 `task_id` 。

2. **查询任务结果**：携带 `task_id` 调用 `GET /v1/wand/vega-motion/tasks/{task_id}`，直至 `status` 为 `SUCCEEDED` 或 `FAILED`，成功后从 `video_url` 获取视频地址。

## 模型列表

WAND-Vega-Motion-1.0-Lite 是一款视频生成模型，可将文本提示词和参考素材转成 MP4 动效视频，适合知识科普、产品介绍和课件讲解。

|  |  |  |  |  |
| --- | --- | --- | --- | --- |
| **模型名称** | **model 参数值** | **支持能力** | **视频时长（分钟）** | **清晰度档位** |
| WAND-Vega-Motion-1.0-Lite | wand-vega-motion-1.0-lite | 自由生成：mode=0，根据提示词、参考素材，自由生成动效视频。  模板生成：mode=1，支持 19 套动效模板（ID 1–19）。  课件讲解：mode=2，在参考素材中提供一份 PPT、PPTX 或 PDF 主课件，Motion 保留课件页面顺序并生成逐页讲解。  文字脑图：mode=3，支持导出 JSON/XML/YAML/XMind。  多轮视频编辑：传入 parent\_task\_id 持续迭代已有成片。 | 10s ~ 45min（模板 12–20s） | 1080P |

## 价格示例

国内站单价：10 元人民币 / 百万 Tokens，根据客户每个任务的情况上报具体 Tokens。

参考示例（以1 分钟视频进行费用估算，实际费用按任务返回的总 Token 计算）：

|  |  |  |  |  |
| --- | --- | --- | --- | --- |
| **类型** | **时长** | **预计 Token 消耗量** | **预计无数字人单价（元）** | **预计有数字人单价（元）** |
| 课件讲解 | 1 分钟 | 约 19 万–75 万 | 约 1.9 | 约 7.5 |
| 自由生成 | 1 分钟 | 约 210 万–280 万 | 约 21 | 约 28 |

## 动效视频生成

#### 1. 接口描述

提交一个视频生成任务。四种模式（自由生成、模板生成、课件讲解、文字脑图）及多轮视频编辑共用本接口，通过 `mode` 或 `parent_task_id` 参数区分。

|  |  |
| --- | --- |
| **信息** | **描述** |
| 调用协议 | OpenAPI，UTF-8 JSON |
| 域名 | 国内广州站：https://tokenhub.tencentmaas.com |
| 提交视频生成 | POST /v1/wand/vega-motion |
| 请求头 | -H 'Authorization: Bearer YOUR\_API\_KEY'、Content-Type: application/json。API Key 按 TokenHub 控制台提示配置。 |

#### 2. 输入输出与规格

|  |  |  |
| --- | --- | --- |
| **输入/输出** | **类别** | **支持范围** |
| 输入 | 文本 | 提示词最多 6,000 个 Unicode 字符。参考文本文件支持 TXT、Markdown。 |
| ﻿ | 图片 | JPG、JPEG、PNG、WebP、HEIC、HEIF、BMP、GIF。 |
| ﻿ | 文档与课件 | PDF、PPT、PPTX、DOC、DOCX。课件讲解的主课件支持 PPT、PPTX、PDF。 |
| ﻿ | 参考视频 | MP4、MOV、M4V、WebM、MKV、AVI、FLV、WMV、3GP、TS、MPG、MPEG。单个最多 200 MB、600 秒。 |
| ﻿ | 音色参考 | 通过 voice\_sample 提供音频直链，建议使用 10–30 秒的清晰人声。建议格式为 WAV、MP3 或 M4A。 |
| 输出 | 成片 | MP4，可附 JPEG 封面。目标时长 0–2700 秒（模板默认 12–20 秒），支持 1080p；mode=0/1/2 均支持 16:9 与 9:16（mode=1 视模板配置而定）。 |

其中，对于素材的文件格式、素材大小、数量限制，请参考：

|  |  |  |  |  |
| --- | --- | --- | --- | --- |
| **字段** | **素材类型** | **支持的文件后缀** | **单文件上限** | **单任务数量上限** |
| files[] | 课件和文档 | PPT、PPTX、PDF、DOC、DOCX | 40 MB | 5 个 |
| files[] | 纯文本 | TXT、MD | 2 MB | 5 个 |
| files[] | 参考图片 | JPG、JPEG、PNG、WEBP、HEIC、HEIF、BMP、GIF | 10 MB | 20 张 |
| files[] | 3D 模型 | GLB、GLTF、FBX、OBJ | 40 MB | 3 个 |
| files[] | 参考视频 | MP4、MOV、M4V、WEBM、MKV、AVI、FLV、WMV、3GP、TS、MPG、MPEG | 200 MB，最长 600 秒 | 1 个 |
| voice\_sample | 音色样本 | WAV、MP3、M4A、AAC、OGG、OPUS、FLAC、AMR，以及带音轨的 WEBM、MP4、MOV | 30 MB | 1 个 |
| avatar\_image | 临时数字人图片 | JPG、JPEG、PNG、WEBP | 10 MB | 1 张 |

files[] 每个任务合计最多 20 个（mode=3 文字脑图最多 1 个文档/文本文件）。voice\_sample 和 avatar\_image 各占自己的名额。大小按单文件校验，任务素材无合计大小上限。1 MB = 1,000,000 字节。

提交时根据 url 路径中的文件后缀校验，忽略大小写和查询参数。URL 文件名没有后缀时，在对应对象的 name 中提供带后缀的文件名。

后缀缺失、不受支持或内容无法解析时报 INPUT\_FILE\_UNSUPPORTED。数量超限报 INVALID\_PARAMETER。下载时单个文件超过大小上限，任务以 INPUT\_FILE\_TOO\_LARGE 结束。

对于输出的语言语种，请写在提示词中，可支持的语言语种请参考：

|  |  |
| --- | --- |
| **区域** | **语言** |
| 亚洲 | 中文 zh、日语 ja、韩语 ko、印地语 hi、印尼语 id、菲律宾语 fil、马来语 ms、泰米尔语 ta |
| 欧洲 | 英语 en、德语 de、法语 fr、西班牙语 es、意大利语 it、葡萄牙语 pt、荷兰语 nl、波兰语 pl、瑞典语 sv、丹麦语 da、挪威语 no、芬兰语 fi、希腊语 el、捷克语 cs、斯洛伐克语 sk、罗马尼亚语 ro、保加利亚语 bg、克罗地亚语 hr、乌克兰语 uk、俄语 ru |
| 中东 | 阿拉伯语 ar、土耳其语 tr |

#### 3. 输入参数

以下为 Motion 接口文档中的业务参数。TokenHub 网关对外的模型 ID、字段封装及必填项以联调结果为准。

|  |  |  |  |
| --- | --- | --- | --- |
| **参数名** | **必填** | **类型** | **描述** |
| appid | 否 | integer | 应用 ID，范围 1–4294967295。需有权限调用该应用。 |
| model | 是 | string | Motion 模型标识。接口文档使用 wand-vega-motion-1.0-lite。 |
| type | 是 | integer | 0 走 Motion 生成，1 走 Motion 编辑 |
| mode | 否 | integer | 0 自由生成，1 模板生成（19 套动效模板），2 课件讲解，3 文字脑图。多轮视频编辑时请省略 mode。省略时，提供模板则按模板生成，否则按自由生成。 |
| prompt | 是 | string | 生成提示词，最多 6,000 字符；mode=0/1/2 及多轮视频编辑必填，mode=3 时与 files 至少提供一个。 |
| files | 否 | array<object> | 参考素材，每项提供 url，可附 name。URL 使用服务端可下载的 HTTPS 直链。 |
| target\_seconds | 否 | integer | 目标时长，范围 10–2700 秒（模板默认 12–20 秒），省略时自动规划。 |
| template | 否 | integer / string | mode=1 必填。推荐使用新版 19 套动效模板正整数 ID（1–19，见下方「动效模板查询与模板生成」章节），兼容历史字符串模板名。 |
| resolution | 否 | string | 1080p |
| aspect | 否 | string | 16:9（默认）或 9:16。mode=0/1/2 均支持（mode=1 视所选模板支持范围而定）。 |
| narration | 否 | string | auto、on 或 off。课件讲解或带数字人时默认开启。 |
| sfx | 否 | string | 音效开关，可选 on / off；不传时不向下游透传该字段（新建视频生成任务由下游自行决定默认行为，多轮编辑任务继承父任务配置）；显式传入时按传入值生效。 |
| bgm | 否 | string | 背景音乐开关，可选 on / off；不传时不向下游透传该字段（新建视频生成任务由下游自行决定默认行为，多轮编辑任务继承父任务配置）；显式传入时按传入值生效。 |
| voice | 否 | string | 系统音色 ID，例如 teacher\_female（接口透传校验，支持 MPS 自定义音色与 ElevenLabs 音色 ID）。与 voice\_sample 互斥。  可选 voices = [  "teacher\_female", # 女老师，知性温柔  "teacher\_male", # 男教师，沉稳专业  "gentle\_female", # 女青年，轻快亲切  "fresh\_male", # 男青年，清爽有活力  "warm\_female", # 温暖女声，自然柔和  "warm\_male", # 温暖男声，适合叙事  "anchor\_female", # 女播音，端庄清晰  "anchor\_male", # 男播音，沉稳有力 ] |
| voice\_sample | 否 | object | 自定义音色样本，包含 url 和 consent: true，URL 无文件后缀时可附 name。调用方须为本人或已获得声音授权。 |
| avatar | 否 | string 或 null | 系统数字人 ID，例如 f\_teacher。与 avatar\_image 互斥。  可选 avatars = [  "f\_teacher", # 女讲师  "m\_teacher", # 男讲师  "f\_host", # 女主播  "m\_host", # 男主播  "m\_prof", # 资深男教授  "f\_sci", # 苏博士] |
| avatar\_image | 否 | object | 临时数字人形象，提供图片 url，可附 name（URL 无文件后缀时）及 gender（female、male 或 cartoon）。 |
| callback\_url | 否 | string | 任务完成或失败时通知的 HTTP/HTTPS 地址，域名需已登记。 |

设置 narration=off 时请省略音色与数字人字段。模板对旁白、数字人、素材和画幅的限制见对应模板说明。

补充可选输入参数：

`parent_task_id / root_task_id`（string）：多轮视频编辑时传入，详见下方「多轮视频编辑」章节。

`formats`（array）：仅 mode=3 文字脑图生效，可选 json / xml / yaml / xmind（省略默认 ["json"]），详见下方 [文字脑图生成（mode=3）](/document/product/1823/142059#c8160578-bae8-4f8f-adcd-19168318183a)章节。

#### 4. 纯文本生视频请求示例

这个联调示例使用 Motion 参数表的请求体。请将示例中的 appid 和 X-Appid 换成同一个已授权的应用 ID，并为每个新任务填写唯一的 task\_id。

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-motion' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-motion-1.0-lite",

"type": 0,

"mode": 0,

"prompt": "制作月相变化2D动画，配英文旁白、字幕和数字人讲解。",

"files": [{"url":"https://example.com/moon.pdf","name":"moon.pdf"}],

"target_seconds": 60,

"resolution": "1080p",

"aspect": "16:9",

"narration": "on",

"voice": "teacher_female",

"avatar": "f_teacher",

"callback_url": "https://example.com/callback"

}'
```

#### Running Environment

```
Operating System: Ubuntu 24.04.3 LTS / x86_64

Runtime Version: GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)
```

#### 5. 输出参数

|  |  |  |
| --- | --- | --- |
| **参数名** | **类型** | **说明** |
| task\_id | string | 服务端生成的任务唯一标识 ID。 |
| status | string | 当前的状态。 |
| model | string | 请求时传入的模型标识。 |
| type | integer | 请求时传入的 type 值。 |
| mode | integer | 请求时传入的 mode 值。 |
| created\_at | integer | 任务创建时间。 |
| request\_id | string | 网关携带的请求 ID。 |

#### 6. 响应示例

```
{

"task_id": "122333344-VegaMotion-112233445556677",

"status": "PROCESSING",

"model": "wand-vega-motion-1.0-lite",

"type": 0,

"mode": 0,

"created_at": 1764490800,

"request_id": "9e2c7d98-ba4c-464e-9622-cf84b1162142"

}

﻿
```

## 查询任务结果

#### 1. 接口描述

|  |  |
| --- | --- |
| **信息** | **描述** |
| 调用协议 | OpenAPI，UTF-8 JSON |
| 域名 | 国内站：https://tokenhub.tencentmaas.com |
| 查询任务 | GET /v1/wand/vega-motion/tasks/{task\_id}，按参考示例拼接 |
| 请求头 | -H 'Authorization: Bearer YOUR\_API\_KEY'、Content-Type: application/json。API Key 按 TokenHub 控制台提示配置。 |

#### 2. 输入参数

无请求 body 体。

#### 3. 请求示例

```
curl -X GET 'https://tokenhub.tencentmaas.com/v1/wand/vega-motion/tasks/YOUR_TASK_ID' \\

-H 'Authorization: Bearer YOUR_API_KEY'
```

#### 4. 输出参数

顶层字段：

|  |  |  |
| --- | --- | --- |
| **参数名** | **类型** | **说明** |
| task\_id | string | 调用方的任务 ID。 |
| status | string | 请见下方 motion 状态表 |
| model | string | 请求时传入的模型标识。 |
| type | integer | 请求时传入的 type 值。 |
| mode | integer | 请求时传入的 mode 值。 |
| message | string | 状态说明文本，成功/错误提示。 |
| result | object | 结果详情对象，见 result 对象表。 |
| created\_at | integer | 任务创建时间戳（Unix 秒）。 |
| updated\_at | integer | 记录最近更新时间戳。 |
| finished\_at | integer | 任务完成时间戳。 |
| request\_id | string | 网关携带的请求 ID。 |

result 对象：

|  |  |  |
| --- | --- | --- |
| **参数名** | **类型** | **说明** |
| artifact\_expires\_at | integer | 资源（文件）存储过期时间戳。 |
| bucket | string | 存储桶名称。 |
| content\_type | string | 文件 MIME 类型。 |
| duration | integer | 视频时长，单位秒。 |
| height | integer | 视频分辨率高（像素）。 |
| poster\_url | string | 视频封面图临时访问链接。 |
| region | string | 对象存储地域。 |
| resolution | string | 分辨率标识字符串。 |
| total\_tokens | integer | 本次生成消耗总 token 数量。 |
| usage | object | 计费用量明细。 |
| video\_key | string | 对象存储内部路径 key。 |
| video\_url | string | 视频临时下载 / 播放签名链接。 |
| video\_url\_expires\_at | integer | video\_url 这个签名链接的失效时间戳。 |
| width | integer | 视频分辨率宽（像素）。 |

result.usage 用量子对象：

|  |  |  |
| --- | --- | --- |
| **参数名** | **类型** | **说明** |
| avatar\_seconds | number | 数字人时长。 |
| narration\_chars | integer | 旁白配音字符数。 |
| video\_seconds | number | 生成视频时长。 |
| voice\_clone\_count | integer | 音色克隆次数。 |

motion 状态表：

|  |  |
| --- | --- |
| **Motion 状态** | **含义** |
| PROCESSING | 任务已受理，正在处理。 |
| SUCCEEDED | 任务已成功，可查询成片。 |
| FAILED | 任务已结束并返回错误信息。 |

#### 5. 响应示例

提交受理后，使用响应中的平台任务标识查询，直至任务结束。下例沿用 TokenHub 参考页的查询方式。

```
{

"task_id": "1445913127-VegaMotion-xxxxxxxxxxxxxxxxxxxxxxxxxxxx",

"status": "SUCCEEDED",

"model": "wand-vega-motion-1.0-lite",

"type": 0,

"mode": 0,

"message": "success",

"result": {

"artifact_expires_at": 1797307988,

"bucket": "motion-sh-xxxxxxxxxx",

"content_type": "video/mp4",

"duration": 30,

"height": 1080,

"poster_url": "https://motion-sh-xxxxxxxxxx.cos.ap-shanghai.myqcloud.com/vega-motion/outputs/xxxxxxxxx/vm_xxxxxxxxxxxxxxxxxxxxxxxxxxxx/poster.jpg?q-sign-algorithm=sha1&q-ak=xxxxxx&q-sign-time=xxxxxx%3Bxxxxxx&q-key-time=xxxxxx%3Bxxxxxx&q-header-list=host&q-url-param-list=&q-signature=xxxxxx",

"region": "ap-shanghai",

"resolution": "1080p",

"total_tokens": 1099080,

"usage": {

"avatar_seconds": null,

"narration_chars": 0,

"video_seconds": 30,

"voice_clone_count": 0

},

"video_key": "vega-motion/outputs/xxxxxxxxx/vm_xxxxxxxxxxxxxxxxxxxxxxxxxxxx/video.mp4",

"video_url": "https://motion-sh-xxxxxxxxxx.cos.ap-shanghai.myqcloud.com/vega-motion/outputs/xxxxxxxxx/vm_xxxxxxxxxxxxxxxxxxxxxxxxxxxx/video.mp4?q-sign-algorithm=sha1&q-ak=xxxxxx&q-sign-time=xxxxxx%3Bxxxxxx&q-key-time=xxxxxx%3Bxxxxxx&q-header-list=host&q-url-param-list=&q-signature=xxxxxx",

"video_url_expires_at": 1796746388,

"width": 1920

},

"created_at": 1796702656,

"updated_at": 1796703188,

"finished_at": 1796703188,

"request_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"

}

﻿
```

## 动效模板查询与模板生成（mode=1）

#### 1. 模板目录查询接口

发起 mode=1 模板生成前，可通过模板目录接口获取当前开放的 19 套动效模板元数据（含模板 ID、默认时长、支持画幅、素材策略及预览链接）：

请求地址：`GET https://tokenhub.tencentmaas.com/v1/wand/vega-motion/templates`

|  |  |  |  |
| --- | --- | --- | --- |
| **Query 参数** | **类型** | **必填** | **说明** |
| aspect | string | 否 | 按画幅筛选：16:9 或 9:16（同时匹配默认画幅 aspect 与扩展画幅 extra\_aspects）。 |
| image\_policy | string | 否 | 按图片素材策略筛选：forbidden（禁止图片）、optional（可选）、required（必传图片）。 |
| supports\_narration | boolean | 否 | 是否支持配音旁白：true / false。 |
| tag | string | 否 | 按标签精确匹配筛选（不区分大小写）。 |
| keyword / q | string | 否 | 按模板名称、简介及标签模糊检索。 |

响应返回 templates 数组、total 与 request\_id。单条模板对象包含 id（正整数 1–19）、code、name、summary、category、aspect、extra\_aspects、default\_seconds、image\_policy、supports\_narration、supports\_avatar、tags，以及可选预览地址 video\_url、poster\_url。

#### 2. 请求示例

查询支持竖屏（9:16）且支持旁白的模板：

```
curl -X GET 'https://tokenhub.tencentmaas.com/v1/wand/vega-motion/templates?aspect=9:16&supports_narration=true' \\

-H 'Authorization: Bearer YOUR_API_KEY'
```

使用正整数模板 ID 提交 mode=1 模板视频任务（支持 sfx / bgm 开关）：

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-motion' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-motion-1.0-lite",

"type": 0,

"mode": 1,

"template": 9,

"prompt": "演示用直角三角形几何拼接证明勾股定理，画面简洁有节奏感",

"aspect": "16:9",

"sfx": "on",

"bgm": "on"

}'
```

## 多轮视频编辑

#### 1. 接口说明

复用 `POST https://tokenhub.tencentmaas.com/v1/wand/vega-motion`（type=0），通过传入 `parent_task_id` 对已有成功完成的视频成片发起多轮修改与迭代。

#### 2. 输入参数与约束

|  |  |  |  |
| --- | --- | --- | --- |
| **参数名** | **类型** | **必填** | **说明** |
| parent\_task\_id | string | 是 | 父任务 ID，须指向同账号下已成功完成（SUCCEEDED）的视频任务。 |
| root\_task\_id | string | 否 | 根任务 ID；省略时服务端自动继承父任务对应的根任务 ID。 |
| prompt | string | 是 | 本轮视频修改指令，最多 6,000 字符。 |
| files | array | 否 | 本轮补充或替换的参考素材，最多 20 个，格式同「动效视频生成」章节。 |
| sfx / bgm | string | 否 | 音效与背景音乐开关（on / off）；省略时自动继承父任务配置，显式传入时覆盖。 |
| callback\_url | string | 否 | 任务结束时回调通知地址。 |

多轮视频编辑请求不可同时携带 mode、template、aspect、resolution、target\_seconds、narration、voice、voice\_sample、avatar、avatar\_image、formats，否则返回 parameter\_conflict。

通过 `GET /v1/wand/vega-motion/tasks/{task_id}` 查询结果时，多轮编辑任务将返回 `parent_task_id` 与 `root_task_id` 字段，便于追溯编辑版本链。

#### 3. 请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-motion' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-motion-1.0-lite",

"type": 0,

"parent_task_id": "122333344-VegaMotion-112233445556677",

"prompt": "把开场标题字号放大，并将第二段字幕改为更口语化的表达",

"sfx": "off",

"bgm": "on"

}'
```

## 文字脑图生成（mode=3）

#### 1. 接口说明

复用 `POST https://tokenhub.tencentmaas.com/v1/wand/vega-motion`（type=0, mode=3），将一段主题文字或单份文档自动提炼为结构化层级脑图（根主题 → 分支 → 叶子节点），不生成视频。

#### 2. 参数与输出规则

输入要求：prompt 与 files 至少提供一个；files 最多 1 个文档或文本文件（支持 .pdf、.doc、.docx、.ppt、.pptx、.txt、.md）。

导出格式（formats）：可选字符串数组，支持 JSON、XML、YAML、xmind（去重保序，省略默认 ["JSON"]）。视频专用字段（template、target\_seconds、narration、sfx、bgm、voice、avatar、resolution、aspect 等）在 mode=3 下自动忽略。

查询结果：调用 GET /v1/wand/vega-motion/tasks/{task\_id} 轮询至 SUCCEEDED 后，result 按请求格式返回对应签名下载链接（json\_url / xml\_url / yaml\_url / xmind\_url），并附带 url\_expires\_at、artifact\_expires\_at 与 total\_tokens。

#### 3. 请求与查询响应示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-motion' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "wand-vega-motion-1.0-lite",

"type": 0,

"mode": 3,

"prompt": "梳理软件测试方法分类，树深不超过 5 层，每个叶子节点不超过 50 字",

"formats": ["json", "xml", "yaml", "xmind"]

}'
```

查询成功响应（节选）：

```
{

"task_id": "122333344-VegaMotion-998877665544332",

"status": "SUCCEEDED",

"model": "wand-vega-motion-1.0-lite",

"type": 0,

"mode": 3,

"result": {

"json_url": "https://...signed-url.../mindmap.json?...",

"xml_url": "https://...signed-url.../mindmap.xml?...",

"yaml_url": "https://...signed-url.../mindmap.yaml?...",

"xmind_url": "https://...signed-url.../mindmap.xmind?...",

"url_expires_at": 1765803600,

"artifact_expires_at": 1766322000,

"total_tokens": 18420

},

"request_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"

}
```

## 素材预签名直传（uploads/presign）

#### 1. 接口说明

请求地址：`POST https://tokenhub.tencentmaas.com/v1/wand/vega-motion/uploads/presign`

当本地参考文档、图片、音色样本或数字人头像尚无公网 URL 时，可通过本接口批量申请对象存储预签名上传地址，客户端直传后再将返回的 file\_url 填入创建任务请求。

#### 2. 接入三步流程

第一步：调用 POST /v1/wand/vega-motion/uploads/presign，传入 files[]（单次 1–20 个文件，每项含 filename、size，可选 content\_type 与 purpose）。

第二步：按响应中每项返回的 upload\_method（PUT）、upload\_url 与 upload\_headers，直接将本地文件字节上传至对象存储。

第三步：上传完成后，将响应中的 file\_url 填入 POST /v1/wand/vega-motion 的 files[].url、voice\_sample.url 或 avatar\_image.url 提交任务。

#### 3. purpose 用途与文件大小上限

|  |  |  |
| --- | --- | --- |
| **purpose** | **对应任务字段** | **单文件大小上限** |
| material（默认） | files[] 参考素材 | 文档 ≤ 40 MB、文本 ≤ 2 MB、图片 ≤ 10 MB、3D 模型 ≤ 40 MB、视频 ≤ 200 MB |
| voice\_sample | voice\_sample.url 自定义音色样本 | ≤ 30 MB |
| avatar\_image | avatar\_image.url 临时数字人形象 | ≤ 10 MB |

#### 4. 请求与响应示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/vega-motion/uploads/presign' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"files": [

{

"filename": "lesson.pdf",

"size": 2457600,

"content_type": "application/pdf",

"purpose": "material"

}

]

}'
```

响应示例：

```
{

"files": [

{

"filename": "lesson.pdf",

"purpose": "material",

"object_key": "uploads/.../lesson.pdf",

"upload_method": "PUT",

"upload_url": "https://...presigned-put-url...",

"upload_headers": {

"Content-Type": "application/pdf"

},

"file_url": "https://...presigned-get-url...",

"upload_expires_at": 1765800600,

"file_expires_at": 1765843200

}

],

"request_id": "b2c3d4e5-f6a7-8901-bcde-f12345678901"

}
```

## 常见错误

|  |  |
| --- | --- |
| **Motion 错误** | **处理方式** |
| INVALID\_PARAMETER | 根据字段提示修正参数后再提交。 |
| MODEL\_NOT\_SUPPORTED | 核对模型 ID 及模型开放权限。 |
| INPUT\_FILE\_UNSUPPORTED | 检查 URL 或 name 的文件后缀是否在白名单内，并确认文件可以正常解析。 |
| RATE\_LIMITED | 按限流响应提示退避后重试。 |

补充常见错误码说明：

`INPUT_FILE_TOO_LARGE`：单个素材文件超过对应类型大小上限，请压缩或裁剪后重试。

`too_many_tasks`（HTTP 429）：当前并发处理中的任务数已达上限，请等待部分任务完成后再提交。

`invalid_template / invalid_sfx / invalid_bgm / invalid_formats / invalid_parent_task_id / parameter_conflict`：请核对对应参数取值与模式约束（如 mode=1 模板 ID、sfx/bgm 仅支持 on/off、多轮视频编辑不可同时传入 mode 或生成规格字段）。

﻿