# MiniMax 上传复刻音频

在音色克隆前预先上传音频文件，返回 `file_id`。后续发起克隆时，将该 `file_id` 填入 `sync_clone` 的 `file_id` 参数即可。**该接口不参与计费**。

## 接口信息

|  |  |
| --- | --- |
| 项 | 值 |
| 地址 | `https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/resource/file_upload` |
| 方法 | POST |
| 超时 | 30s |
| Content-Type | `application/json` 或 `multipart/form-data` |
| 鉴权 | `Authorization: Bearer YOUR_API_KEY` |

## 请求体

### 请求示例

```
curl -X POST 'https://tokenhub.tencentmaas.com/v1/wand/minimax-tts/resource/file_upload' \\

-H 'Authorization: Bearer YOUR_API_KEY' \\

-H 'Content-Type: application/json' \\

-d '{

"audio_url": "https://example.com/voice_clone_sample.wav",

"purpose": "voice_clone"

}'
```

### 请求参数

|  |  |  |  |
| --- | --- | --- | --- |
| 参数 | 类型 | 必选 | 说明 |
| `audio_data` | string | 条件必填 | 音频文件 base64 内容；与 `audio_url` 至少提供一个。若同时提供，优先使用 `audio_data`。 |
| `audio_url` | string | 条件必填 | 音频文件下载 URL；与 `audio_data` 至少提供一个。 |
| `purpose` | string | 否 | 文件用途，默认 `voice_clone`。 |
| `debug` | bool | 否 | 是否开启调试模式，默认 `false`。 |
| `file` | File | 条件必填 | 表单方式提交必传，需配合 `multipart/form-data`。 |

**说明：**

Content-Type 为 `application/json` 时，`audio_data` 与 `audio_url` 至少提供一个；Content-Type 为 `multipart/form-data` 时，`file` 为必传参数。

## 返回体

### 返回示例

```
{

"file": {

"file_id": 452612885164473,

"created_at": 1700469398,

"purpose": "voice_clone"

},

"base_resp": {

"status_code": 0,

"status_msg": "success"

},

"request_id": "eb78dcad-4aab-4983-a8de-75d651622e87"

}
```

### 返回字段

|  |  |  |
| --- | --- | --- |
| 字段 | 类型 | 说明 |
| `file` | object | 上传成功的文件信息。 |
| `file.file_id` | int64 | 文件 ID，后续音色克隆时使用。 |
| `file.created_at` | int | 文件创建时间，Unix 秒级时间戳。 |
| `file.purpose` | string | 文件用途，如 `voice_clone`。 |
| `base_resp.status_code` | int | 状态码，`0` 表示成功。 |
| `base_resp.status_msg` | string | 状态描述。 |
| `request_id` | string | 请求唯一标识。 |

**说明：**

该接口仅负责上传音频文件，不创建音色。