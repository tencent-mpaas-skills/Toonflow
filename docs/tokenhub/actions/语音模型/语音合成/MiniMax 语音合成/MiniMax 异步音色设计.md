# MiniMax 异步音色设计

以异步方式提交一条音色设计任务。相比同步 `sync_design`，本接口只做“投递 + 返回任务 ID”，实际结果通过 [任务查询接口](/document/product/1823/142766) 获取。

**适用场景****：**音色设计任务耗时较长（几十秒到分钟级），若客户端希望快速拿到任务 ID 后再异步查询，避免长连接阻塞，可以调用本异步设计接口。

**说明：**

设计得到的临时音色若 7 天内未正式调用，系统会删除该音色。

调用本接口获得设计音色时，不会立即收取音色设计费用。音色的设计费用将在首次使用此音色进行语音合成时收取。试听按字符计费。具体价格请参见 [模型价格](/document/product/1823/130055)。

## 接口信息

|  |  |
| --- | --- |
| 项 | 值 |
| 地址 | `https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/async_design` |
| 方法 | POST |
| 超时 | 30s |
| Content-Type | `application/json` |
| 鉴权 | `Authorization: Bearer YOUR_API_KEY` |

## 请求体

### 请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/async_design' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"prompt": "讲述悬疑故事的播音员，声音低沉富有磁性，语速时快时慢。",

"text": "夜深了，古屋里只有他一人。",

"voice_profile": {

"name": "suspense-narrator",

"gender": "male",

"age": "middle_aged",

"languages": ["zh"],

"labels": ["磁性", "低沉"],

"scenes": ["有声书"]

}

}'
```

### 请求参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数 | 类型 | 必选 | 说明 |
| `prompt` | string | 是 | 音色描述文本。 |
| `text` | string | 否 | 试听合成文本，最大 500 字符；缺省则不生成试听音频。 |
| `voice_profile` | object | 否 | 音色画像，字段见 [音色画像](/document/product/1823/142780#8b2aca08-ca25-41f8-b43b-2bfac6c354df)。 |

**说明：**

与同步 `sync_design` 的差异：音色画像的参数名在本接口为 `voice_profile`，同步接口为 `voice_settings`；试听文本在本接口为 `text`，同步接口为 `preview_text`。

### 音色画像

本接口的 `voice_profile` 字段结构如下：

|  |  |  |
| --- | --- | --- |
| 参数 | 类型 | 说明 |
| name | string | 音色名称。 |
| description | string | 音色描述。 |
| gender | string | 性别：male / female / unknown。 |
| age | string | 年龄段：child / teenager / youth / middle\_aged / senior / unknown。 |
| languages | 字符串数组 | 支持语言列表，如 ["zh", "en"]。 |
| labels | 字符串数组 | 标签列表，如 ["磁性"]。 |
| scenes | 字符串数组 | 场景列表，如 ["解说"]。 |

## 返回体

### 返回示例

```
{

"request_id": "7a87aa15-e5d5-4d85-a33b-d069aec6616e",

"id": "th_100000000_r00c00_minimax-tts_76e5052c229ff5ac6425c6b14c0b57af",

"created_at": 1700469440,

"status": "queued"

}
```

### 返回字段

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| `id` | string | 对外任务 ID，作为任务查询接口的路径参数 `task_id` 使用。 |
| `created_at` | int | 任务创建时间，Unix 秒级时间戳。 |
| `status` | string | 任务状态，提交成功时为 `queued`。 |
| `request_id` | string | 请求唯一标识。 |
| `trace_id` | string | 链路追踪 ID。 |