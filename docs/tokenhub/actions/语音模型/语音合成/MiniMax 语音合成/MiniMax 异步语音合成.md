# MiniMax 异步语音合成

# 异步语音合成

以异步方式提交一条长文本语音合成任务，`text` 长度最大 **50000** 字符。相比同步接口，本接口只做“投递 + 返回任务 ID”，实际结果通过 [任务查询接口](/document/product/1823/142766) 获取。

## 接口信息

|  |  |
| --- | --- |
| 项 | 值 |
| 地址 | `https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/async_tts` |
| 方法 | POST |
| 超时 | 30s |
| Content-Type | `application/json` |
| 鉴权 | `Authorization: Bearer YOUR_API_KEY` |

## 请求体

### 请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/async_tts' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"model": "minimax-speech-2.8-hd",

"text": "这里放长文本内容……",

"voice_id": "Chinese (Mandarin)_Reliable_Executive",

"audio_setting": {

"format": "mp3",

"sample_rate": 32000

}

}'
```

### 请求参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数 | 类型 | 必选 | 说明 |
| `model` | string | 是 | 合成模型，如 `minimax-speech-2.8-hd`。 |
| `text` | string | 是 | 合成文本，最大 50000 字符。 |
| `voice_id` | string | 是 | 音色 ID。 |
| `text_lang` | string | 否 | 文本语言。 |
| `audio_setting` | object | 否 | 音频输出设置。 |
| `audio_setting.speed` | float | 否 | 语速，范围 [0.5, 2.0]。 |
| `audio_setting.vol` | float | 否 | 音量，范围 (0, 10]。 |
| `audio_setting.pitch` | int | 否 | 音调，范围 [-12, 12]。 |
| `audio_setting.emotion` | string | 否 | 情绪，取值与同步语音合成一致。 |
| `audio_setting.sample_rate` | int | 否 | 采样率。 |
| `audio_setting.format` | string | 否 | 音频格式：`wav` / `mp3`。 |
| `audio_setting.duration` | float | 否 | 目标时长（秒）。 |
| `audio_setting.cut_silence` | bool | 否 | 是否裁剪静音段。 |

## 返回体

### 返回示例

```
{

"request_id": "e670a2d3-2595-4d26-ae19-aa118bf9f0c4",

"id": "th_100000000_r00c00_minimax-tts_547455c60f42e0a3924bb7fb90d88620",

"created_at": 1700469400,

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