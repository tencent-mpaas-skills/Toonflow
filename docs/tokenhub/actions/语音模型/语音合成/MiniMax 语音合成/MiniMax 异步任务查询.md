# MiniMax 异步任务查询

查询由 MiniMax 异步语音合成（`async_tts` ）/ 异步音色设计 （`async_design`）提交的任务结果，两个提交接口共用同一查询入口。

## 接口信息

|  |  |
| --- | --- |
| 项 | 值 |
| 地址 | `https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/tasks/{task_id}` |
| 方法 | GET |
| 超时 | 30s |
| 鉴权 | `Authorization: Bearer YOUR_API_KEY` |

### 请求参数

|  |  |  |  |  |
| --- | --- | --- | --- | --- |
| 位置 | 参数 | 类型 | 必选 | 说明 |
| Path | `task_id` | string | 是 | 提交接口返回的任务 ID（`id` 字段）。 |

请求 body 为空。

## 返回体

### 返回示例

**任务运行中**

```
{

"request_id": "436d4c97-75d5-4536-a378-eadb7b68a251",

"id": "th_100000000_r00c00_minimax-tts_547455c60f42e0a3924bb7fb90d88620",

"created_at": 1700469400,

"status": "in_progress",

"usage": {

"use_count": 0

}

}
```

`async_tts` **任务完成**

```
{

"request_id": "953de720-5c3c-4547-abfc-765cd6980ae0",

"id": "th_100000000_r00c00_minimax-tts_547455c60f42e0a3924bb7fb90d88620",

"created_at": 1700469400,

"status": "completed",

"output": {

"audio_url": "https://example.com/generated-speech.mp3",

"voice_id": "Chinese (Mandarin)_Reliable_Executive",

"status": "success",

"request_id": "th_100000000_r00c00_minimax-tts_547455c60f42e0a3924bb7fb90d88620",

"base_resp": {

"status_code": 0,

"status_msg": "success"

}

},

"usage": {

"chars": 50,

"duration": 5.508,

"total_tokens": 1750,

"use_count": 0

}

}
```

`async_design` **任务完成**

```
{

"request_id": "b447f363-a4bb-4607-a6bd-6174ce3304fa",

"id": "th_100000000_r00c00_minimax-tts_76e5052c229ff5ac6425c6b14c0b57af",

"created_at": 1700469440,

"status": "completed",

"output": {

"audio_url": "https://example.com/preview-audio.mp3",

"voice_id": "ttv-voice-2026010112050000-XyZ123Ab4",

"status": "success",

"request_id": "th_100000000_r00c00_minimax-tts_76e5052c229ff5ac6425c6b14c0b57af",

"base_resp": {

"status_code": 0,

"status_msg": "success"

}

},

"usage": {

"chars": 24,

"duration": 3.132,

"use_count": 0

}

}
```

**任务失败**

```
{

"error": {

"code": "502001",

"message": "content policy violation",

"message_zh": "后端语音服务返回业务错误",

"type": "CodeUpstreamError",

"source": "upstream",

"request_id": "ee2e73f1-930b-4974-9add-5d65ae0d4a53"

}

}
```

### 返回字段

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| `id` | string | 对外任务 ID（回填）。 |
| `created_at` | int | 任务创建时间，Unix 秒级时间戳。 |
| `status` | string | 任务状态：`queued` 排队中 / `in_progress` 处理中 / `completed` 已完成；失败时返回 `error` 结构。 |
| `output` | object | 任务结果，仅 `completed` 时返回。 |
| `output.audio_url` | string | 结果音频 URL。`async_design` 场景下为试听音频，仅提交时携带 `text` 时有值。 |
| `output.voice_id` | string | `async_design` 场景下为设计生成的音色 ID；`async_tts` 场景下回传提交的音色 ID。 |
| `output.status` | string | 结果状态，如 `success`。 |
| `output.request_id` | string | 任务请求标识。 |
| `output.base_resp` | object | 任务结果的状态码与详情。 |
| `output.base_resp.status_code` | int | 状态码，`0` 表示成功。 |
| `output.base_resp.status_msg` | string | 状态描述。 |
| `usage` | object | 用量。 |
| `usage.chars` | int | 计费字符数。 |
| `usage.duration` | number | 音频时长（秒）。 |
| `usage.total_tokens` | int | 换算后的 token 数。 |
| `usage.use_count` | int | 音色累计使用次数。 |
| `request_id` | string | 本次查询请求的唯一标识。 |

## 轮询建议

建议轮询间隔 ≥ 2s。

音色设计任务通常 10~60s 完成；长文本合成随字符数线性增长，建议按业务预期设置合理超时。

任务完成后仍可通过同一 `task_id` 查询。