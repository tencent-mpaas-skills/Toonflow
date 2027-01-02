# MiniMax 音色管理

查询、更新、删除账号下的音色。三个接口均**不涉及计费**。

**前置条件：**

**音色需先入库****：**

音色克隆与音色设计生成的 `voice_id`，只有在 **首次正式用于语音合成** 后才会入库。入库前属于临时音色：

查询音色接口查不到该 `voice_id`；

更新音色、删除音色接口会返回 `502001`。

使用该 `voice_id` 完成一次 MiniMax 语音合成后，音色即入库，三个接口均可正常调用。音色入库可通过查询音色接口的 `voice_slot.used` 观察。

## 查询音色

`POST /v1/wand/minimax-tts/resource/voice_query`

查询当前账号下可用的音色列表，支持按音色 ID、名称、性别、年龄、语言、标签、场景等条件过滤。所有过滤字段均为可选，全部缺省时返回账号下全部音色。

### 请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/resource/voice_query' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"gender": "male",

"languages": ["zh"],

"labels": ["磁性"]

}'
```

请求体可全为空对象 `{}`，等价于不加任何过滤条件。

### 请求参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数 | 类型 | 必选 | 说明 |
| `voice_id` | string | 否 | 音色 ID 精确过滤。 |
| `voice_type` | string | 否 | 音色类型过滤：系统 `system` / 克隆 `clone` / 设计 `design`。 |
| `voice_name` | string | 否 | 音色名称过滤，支持模糊匹配。 |
| `description` | string | 否 | 音色描述过滤。 |
| `gender` | string | 否 | 性别过滤：`male` / `female` / `unknown`。 |
| `age` | string | 否 | 年龄段过滤：`child` / `teenager` / `youth` / `middle_aged` / `senior` / `unknown`。 |
| `languages` | array<string\\> | 否 | 语言过滤，如 `["zh", "en"]`。 |
| `labels` | array<string\\> | 否 | 标签过滤，如 `["磁性"]`。 |
| `scenes` | array<string\\> | 否 | 场景过滤，如 `["解说"]`。 |

### 返回示例

```
{

"base_resp": {

"status_code": 0,

"status_msg": "success"

},

"request_id": "ef70d1b4-28f2-48b6-a828-448875004195",

"total_count": 1,

"voice_slot": {

"limit": 100,

"remaining": 92,

"used": 8

},

"voices": [

{

"voice_id": "Chinese (Mandarin)_Reliable_Executive",

"name": "沉稳高管",

"description": "一位沉稳可靠的中年男性高管声音，标准普通话，传递出值得信赖的感觉。",

"category": "system",

"gender": "male",

"age": "middle_aged",

"languages": ["zh"],

"labels": ["沉稳"],

"scenes": ["通用"],

"audio_url": "https://example.com/sample.wav"

}

]

}
```

### 返回字段

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| `total_count` | int | 满足条件的音色总数。 |
| `voice_slot` | object | 音色配额信息。 |
| `voice_slot.limit` | int | 音色数量上限。 |
| `voice_slot.used` | int | 已使用的音色数量。 |
| `voice_slot.remaining` | int | 剩余可创建音色数量。 |
| `voices[]` | array | 音色列表，`total_count=0` 时省略。 |
| `voices[].voice_id` | string | 音色 ID。 |
| `voices[].name` | string | 音色名称。 |
| `voices[].description` | string | 音色描述。 |
| `voices[].category` | string | 音色分类：`system` / `clone` / `design`。 |
| `voices[].gender` | string | 性别。 |
| `voices[].age` | string | 年龄段。 |
| `voices[].languages` | array<string\\> | 支持语言。 |
| `voices[].labels` | array<string\\> | 标签。 |
| `voices[].scenes` | array<string\\> | 场景。 |
| `voices[].audio_url` | string | 试听音频 URL。 |
| `base_resp.status_code` | int | 状态码，`0` 表示成功。 |
| `base_resp.status_msg` | string | 状态描述。 |
| `request_id` | string | 请求唯一标识。 |

## 更新音色

`POST /v1/wand/minimax-tts/resource/voice_update`

更新指定音色的信息，可更新名称、描述、性别、年龄、语言、标签、场景等字段。

### 请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/resource/voice_update' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"voice_id": "minimax_55e81114-ce7e-4ca1",

"voice_fields": {

"name": "update-test",

"description": "This is an updated voice description",

"age": "youth",

"languages": ["zh"]

}

}'
```

### 请求参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数 | 类型 | 必选 | 说明 |
| `voice_id` | string | 是 | 待更新的音色 ID。 |
| `voice_fields` | object | 是 | 待更新的音色字段，至少提供一个可更新字段。 |

`voice_fields`**对象字段**

|  |  |  |  |
| --- | --- | --- | --- |
| 参数 | 类型 | 必选 | 说明 |
| `name` | string | 否 | 音色名称。 |
| `description` | string | 否 | 音色描述。 |
| `gender` | string | 否 | 性别：`male` / `female` / `unknown`。 |
| `age` | string | 否 | 年龄段：`child` / `teenager` / `youth` / `middle_aged` / `senior` / `unknown`。 |
| `languages` | array<string\\> | 否 | 语言，如 `["zh", "en"]`。 |
| `labels` | array<string\\> | 否 | 标签，如 `["磁性"]`。 |
| `scenes` | array<string\\> | 否 | 场景，如 `["解说"]`。 |

### 返回示例

```
{

"base_resp": {

"status_code": 0,

"status_msg": "success"

},

"voice": {

"voice_id": "minimax_55e81114-ce7e-4ca1",

"name": "update-test",

"description": "This is an updated voice description",

"category": "clone",

"gender": "female",

"age": "youth",

"languages": ["zh"],

"labels": [],

"scenes": [],

"audio_url": "https://example.com/update-test-preview.mp3"

},

"request_id": "e8af7402-5b5a-4e32-bb72-55886391d270"

}
```

### 返回字段

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| `voice` | object | 更新后的音色信息。 |
| `voice.voice_id` | string | 音色 ID。 |
| `voice.name` | string | 音色名称。 |
| `voice.description` | string | 音色描述。 |
| `voice.category` | string | 音色分类。 |
| `voice.gender` | string | 性别。 |
| `voice.age` | string | 年龄段。 |
| `voice.languages` | array<string\\> | 支持语言。 |
| `voice.labels` | array<string\\> | 标签。 |
| `voice.scenes` | array<string\\> | 场景。 |
| `voice.audio_url` | string | 试听音频 URL。 |
| `base_resp.status_code` | int | 状态码，`0` 表示成功。 |
| `base_resp.status_msg` | string | 状态描述。 |
| `request_id` | string | 请求唯一标识。 |

**说明：**

只能更新本账号下的音色；系统预置音色不支持更新。

## 删除音色

`POST /v1/wand/minimax-tts/resource/voice_delete`

按音色 ID 删除音色。删除后该音色不可用于后续接口且**不可恢复**。

### 请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/resource/voice_delete' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{ "voice_id": "minimax_55e81114-ce7e-4ca1" }'
```

### 请求参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数 | 类型 | 必选 | 说明 |
| `voice_id` | string | 是 | 待删除的音色 ID。 |

### 返回示例

**成功**

```
{

"base_resp": {

"status_code": 0,

"status_msg": "success"

},

"request_id": "0e2c1d3f-8a2a-4f4a-91a1-5f7f2f0b1c2a"

}
```

**失败（如**`voice_id`**不存在）**

```
{

"error": {

"code": "502001",

"message": "voice_id not found",

"message_zh": "后端语音服务返回业务错误",

"type": "CodeUpstreamError",

"source": "upstream",

"request_id": "0e2c1d3f-8a2a-4f4a-91a1-5f7f2f0b1c2a"

}

}
```

### 返回字段

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| `base_resp.status_code` | int | 状态码，`0` 表示成功。 |
| `base_resp.status_msg` | string | 状态描述。 |
| `request_id` | string | 请求唯一标识。 |

**说明：**

只能删除本账号下的音色；系统预置音色不支持删除。