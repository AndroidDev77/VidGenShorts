# VidGen Shorts: setup

This guide takes you from the files in `workflows/` to a working run. Items marked **Verify** are
API details written from documentation or memory that have not yet been tested against the live
service; check them on your first run.

## 1. Requirements

- **Self-hosted** n8n 1.113 or later (Data Tables are needed), with FFmpeg and ffprobe installed on
  the same machine or container, and the Execute Command node enabled (see section 5). n8n Cloud
  can't run FFmpeg; use the Rendi or Shotstack executor there.
- A public HTTPS URL for n8n, so review links and webhooks work from outside.
- With the defaults you need only two accounts:
  - **Gemini**: transcription, story analysis, scriptwriting, directing and quality review.
  - **ElevenLabs**: the narration voice, with exact word timings for captions.

  All media stays on the n8n server's disk (section 5a). Cloudinary, AssemblyAI, ElevenLabs Scribe,
  Rendi, Shotstack, OpenAI and Anthropic are optional switches in Config.

## 2. Import the workflows

1. In n8n, import every file in `workflows/` (Workflows, then Import from File). Keep the names.
2. Open **VidGen Shorts - Util - Config** and copy its ID from the URL (`…/workflow/<ID>`).
3. Replace `REPLACE_CONFIG_WORKFLOW_ID` with that ID in the **Load Config** node of
   **0 Orchestrator**, **9 Review Portal** and **Util - Error Handler**.
   You can also do this before importing: `sed -i 's/REPLACE_CONFIG_WORKFLOW_ID/<ID>/g' workflows/*.json`.
4. Open the **Config** node in the Config workflow and fill in:
   - `public_base_url`: your n8n URL, no trailing slash.
   - `workflows.*`: the ID of each imported workflow (the comments name each one).
   - `storage.local_dir`: the folder on the server for media (default `/data/vidgen`; see section 5a).
   - Optional: `voice.voice_id`, `shorts.*`, `captions.*`, `render.executor`, `budget.default_max_usd`,
     `notify.webhook_url`, and the `downstream` targets.
5. In each workflow's settings, set **Error workflow** to **VidGen Shorts - Util - Error Handler**
   (at least for 0 Orchestrator). It marks crashed productions as failed and sends a notification.
6. Activate **0 Orchestrator** (for the form and webhook) and **9 Review Portal**.

Config is the only place to edit settings. It holds no secrets.

## 3. Credentials

All keys are n8n credentials; nothing is stored in workflow JSON. After import, each HTTP node shows
a placeholder credential (`REPLACE_…`). Create the credential once and select it in every node that
uses it (n8n offers to apply it to the others).

| Credential name | n8n type | Setting | Used by |
|---|---|---|---|
| VidGen Gemini | Header Auth | Name `x-goog-api-key`, Value: your Gemini API key | LLM Gateway (all AI stages and transcription), Gemini File Upload |
| VidGen OpenAI | OpenAI API | API key | LLM Gateway (if a task uses `openai`), OpenAI TTS |
| VidGen Anthropic | Header Auth | Name `x-api-key`, Value: your Anthropic API key | LLM Gateway (if a task uses `anthropic`); the node adds `anthropic-version: 2023-06-01` |
| VidGen AssemblyAI | Header Auth | Name `Authorization`, Value: your AssemblyAI key | Transcriber, only if `transcription.provider` is `assemblyai` |
| VidGen ElevenLabs | Header Auth | Name `xi-api-key`, Value: your ElevenLabs key | Voice Generator, Transcriber (Scribe option) |
| VidGen Shotstack | Header Auth | Name `x-api-key`, Value: your Shotstack key for the `shotstack.env` stage | Only with the `rendi` or `shotstack` executor (probe and Shotstack renders); local rendering probes with ffprobe |
| VidGen Rendi | Header Auth | Name `X-API-KEY`, Value: your Rendi key. **Verify** the header name in Rendi's docs | Renderer, only with the `rendi` executor |
| VidGen Downloader | Header Auth | Whatever your downloader expects, for example `Authorization: Bearer <token>` for Apify | Source Ingest (only if `youtube_downloader.enabled`) |
| VidGen YouTube Data API Key | Query Auth | Name `key`, Value: your YouTube Data API key | Source Ingest (video title and duration for YouTube URLs) |
| VidGen YouTube OAuth | YouTube OAuth2 API | OAuth client for the channel | 10 YouTube Publisher only |

Cloudinary is only used with `storage.mode: 'cloudinary'`. It needs no credential: uploads use an **unsigned upload preset**. Create one in Cloudinary
(Settings, Upload, Upload presets, Signing mode: Unsigned), allow video, audio and raw files, and put
its name in `cloudinary.upload_preset`. Anyone who learns the preset name can upload to your account,
so restrict it to a folder and consider a size limit.

## 4. Data Tables

Create two Data Tables (Overview, Data tables) with these columns. Then open each Data Table node
in **Util - Production Store** and pick the table from the list; imported nodes only carry the
table name, not its ID.

**vidgen_productions**: `production_id` (string), `status` (string), `source_url` (string),
`source_title` (string), `review_token` (string), `execution_id` (string), `total_cost_usd` (number),
`shorts_count` (number), `created_at` (string), `updated_at` (string), `data_json` (string).

**vidgen_shorts**: `short_key` (string), `production_id` (string), `short_id` (string), `status` (string),
`rank` (number), `engagement_score` (number), `title` (string), `description` (string),
`source_timestamps` (string), `duration_sec` (number), `final_url` (string), `download_url` (string),
`poster_url` (string), `cost_usd` (number), `qc_score` (number), `review_decision` (string),
`downstream_status` (string), `updated_at` (string).

`data_json` holds the whole job, with transcript words stored compactly. **Verify** that your n8n's Data
Table string columns accept the size of a long video's job (a 2-hour transcript is a few hundred KB).

## 5. Rendering

Pick one executor in `render.executor`. All three render the same edit list; see
[ARCHITECTURE.md](ARCHITECTURE.md#rendering-trade-off-ffmpeg-without-a-backend) for the trade-off.

- **`local`** (default): FFmpeg on your n8n machine through the Execute Command node. Free, and the
  only executor with no extra account.
  - Install FFmpeg with libass (for captions), ffprobe and curl where n8n runs. With the official
    Docker image, build a small image `FROM n8nio/n8n` that adds them
    (`USER root`, `RUN apk add --no-cache ffmpeg curl`, `USER node`). **Verify** the package manager
    for your image version.
  - Recent n8n versions disable Execute Command by default. Enable it, for example with
    `NODES_EXCLUDE="[]"`. **Verify** the exact setting for your version.
  - Set `N8N_DEFAULT_BINARY_DATA_MODE=filesystem` so large videos are not held in memory, and allow
    file access to `storage.local_dir` (see section 5a).
  - Give the machine a few CPU cores and some free disk: each Short is encoded as 1080×1920 H.264.
  - Every value placed in a command (URLs, IDs) is shell-quoted, so user input can't run commands.
- **`rendi`**: hosted FFmpeg. Needs the VidGen Rendi credential and `storage.mode: 'cloudinary'`,
  because Rendi must download the inputs from public URLs. **Verify**: the endpoints `POST /v1/run-ffmpeg-command` and
  `GET /v1/commands/{id}`, the `{{in_k}}` / `{{out_k}}` placeholder format, and the output file field.
- **`shotstack`**: managed rendering (also needs `storage.mode: 'cloudinary'`). Crop and pan, ducking and karaoke captions are approximated
  with Shotstack's timeline. **Verify** the HTML asset caption styling and the `stage` versus `v1`
  environment in `shotstack.env`.

Source Ingest reads duration, frame rate and size with ffprobe when rendering locally. With the
Rendi or Shotstack executor it uses Shotstack's probe endpoint instead, so those need the Shotstack credential.

## 5a. Media storage

`storage.mode: 'local'` (default) keeps every file on the n8n server. Each production gets a folder
`<storage.local_dir>/<production id>/` holding:

- `source.mp4` (or the uploaded file's extension): uploads are written here, and a source given by
  URL is downloaded here once with curl;
- `narration_<short>_<segment>_<id>.mp3`: one file per narration line;
- `<short>_r<n>/out.mp4`, `poster.jpg` and `captions.ass`: each render attempt.

Setup:

1. Create the folder and let n8n write to it, for example a Docker volume `-v vidgen-media:/data/vidgen`.
   The folder itself must exist (n8n's file node does not create parent folders; the workflows create
   the per-production folders with `mkdir -p`).
2. If you use `N8N_RESTRICT_FILE_ACCESS_TO`, include `storage.local_dir`. Symlinked folders are refused by n8n.
3. Set `public_base_url` correctly: the review page plays, downloads and shows posters through the
   Review Portal's `GET /webhook/vidgen-media` webhook, which only serves files recorded on that
   production and only with its review token. Browsers may not be able to seek within a preview,
   because n8n's webhook response doesn't support range requests; Download always works.
4. Gemini still needs a copy of each video to watch it: the Gemini File Upload workflow reads the file
   from disk and uploads it to the Gemini Files API, where Google deletes it after 48 hours.
5. Nothing is deleted automatically. A 60-minute 1080p source is around 1–3 GB, and each Short adds
   about 20–60 MB per render attempt; delete old production folders when you no longer need them.

`storage.mode: 'cloudinary'` uploads everything to Cloudinary instead. Use it with the Rendi or
Shotstack executor, or with AssemblyAI / ElevenLabs Scribe, which all need public URLs. The workflow
refuses to start if local storage is combined with one of those.

## 5b. Transcription

`transcription.provider` picks who writes the transcript:

- **`gemini`** (default): uses your Gemini key. Gemini listens to the video (a YouTube link directly,
  other sources through the same Gemini upload the Story Analyst reuses), in windows of
  `transcription.gemini.chunk_minutes` so long videos fit the output limit. It returns timings per
  utterance; word timings inside an utterance are spread evenly, so they can be a few tenths of a
  second off. That mainly loosens how tightly original dialogue clips are trimmed; narration captions
  use the voice's exact timings and are unaffected. **Verify** that `videoMetadata` start and end
  offsets are honoured for your sources.
- **`assemblyai`**: exact word timings, speakers and filler words. Needs the AssemblyAI credential and `storage.mode: 'cloudinary'`.
- **`elevenlabs`**: ElevenLabs Scribe, exact word timings plus sound events. Uses the ElevenLabs credential and needs `storage.mode: 'cloudinary'`.

## 6. Sources

- **Uploaded file** (form or multipart webhook): saved to the production folder (or Cloudinary).
- **Direct media URL** (an `.mp4` link or similar): downloaded to the production folder (or used as is with Cloudinary storage).
- **YouTube URL**: Gemini can watch public YouTube videos directly for transcription and story
  analysis, but rendering needs the media file. YouTube has no download API, so either upload the file, or set
  `youtube_downloader` to a service you are licensed to use. With neither, the run stops with a clear
  message instead of guessing.

Gemini files uploaded through the Files API expire after 48 hours; regenerating a production later
uploads the source again.

## 7. Running

- **Form**: open the form URL shown on the **Form** trigger of 0 Orchestrator.
- **Webhook**: `POST https://<n8n>/webhook/vidgen-shorts` with JSON
  `{ "source_url": "…", "max_shorts": 3, "target_min_sec": 30, "target_max_sec": 60, "budget_usd": 10 }`,
  or multipart with a file field. Regenerate with `{ "action": "regenerate", "production_id": "…" }`.
- **From another workflow**: Execute Workflow with the same fields.

When the Shorts are ready, the review link (`/webhook/vidgen-review?p=…&t=…`) is sent to
`notify.webhook_url` and saved on the production. Approve, Reject or Regenerate each Short there.
Approved Shorts go to the enabled `downstream` targets; nothing is published before approval.

The review page is served by an n8n webhook. Some n8n versions sandbox HTML webhook responses
(`N8N_INSECURE_DISABLE_WEBHOOK_IFRAME_SANDBOX`); if the buttons do nothing, check that setting.

## 8. Things to verify on the first run

- Rendi request and response fields (section 5).
- Shotstack HTML caption assets and probe response shape.
- Data Table node parameters after re-selecting the tables (`filters` and the column mapping).
- The YouTube node's output field for the new video ID, in 10 YouTube Publisher.
- Gemini JSON mode (`responseMimeType: application/json`) with long outputs at `max_output_tokens`.
- ElevenLabs `with-timestamps` alignment fields, and AssemblyAI disfluency and speaker settings.
- Real costs against the `pricing` estimates in Config.

## 9. Developing

The JSON in `workflows/` is generated. Edit `build/*.py` (workflow structure) or `src/` (node code),
then:

```
npm run build        # regenerate workflows/
npm test             # structure, node logic, gateway, FFmpeg render (needs ffmpeg)
N8N_NODES=/path/to/node_modules/n8n-nodes-base npm run check:n8n   # compare against real n8n nodes
```
