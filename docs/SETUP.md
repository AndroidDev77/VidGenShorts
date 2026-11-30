# VidGen Shorts: setup

This guide takes you from the files in `workflows/` to a working run. Items marked **Verify** are
API details written from documentation or memory that have not yet been tested against the live
service; check them on your first run.

## 1. Requirements

- n8n 1.113 or later (Data Tables are needed). Tested offline against n8n-nodes-base 2.49.8.
- A public HTTPS URL for n8n, so review links and webhooks work from outside.
- Accounts for the services you enable (see section 3). The defaults are Gemini, AssemblyAI,
  ElevenLabs, Rendi, Shotstack (probe only) and Cloudinary.

## 2. Import the workflows

1. In n8n, import every file in `workflows/` (Workflows, then Import from File). Keep the names.
2. Open **VidGen Shorts - Util - Config** and copy its ID from the URL (`…/workflow/<ID>`).
3. Replace `REPLACE_CONFIG_WORKFLOW_ID` with that ID in the **Load Config** node of
   **0 Orchestrator**, **9 Review Portal** and **Util - Error Handler**.
   You can also do this before importing: `sed -i 's/REPLACE_CONFIG_WORKFLOW_ID/<ID>/g' workflows/*.json`.
4. Open the **Config** node in the Config workflow and fill in:
   - `public_base_url`: your n8n URL, no trailing slash.
   - `workflows.*`: the ID of each imported workflow (the comments name each one).
   - `cloudinary.cloud_name` and `cloudinary.upload_preset`.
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
| VidGen Gemini | Header Auth | Name `x-goog-api-key`, Value: your Gemini API key | LLM Gateway, Gemini File Upload |
| VidGen OpenAI | OpenAI API | API key | LLM Gateway (if a task uses `openai`), OpenAI TTS |
| VidGen Anthropic | Header Auth | Name `x-api-key`, Value: your Anthropic API key | LLM Gateway (if a task uses `anthropic`); the node adds `anthropic-version: 2023-06-01` |
| VidGen AssemblyAI | Header Auth | Name `Authorization`, Value: your AssemblyAI key | Transcriber |
| VidGen ElevenLabs | Header Auth | Name `xi-api-key`, Value: your ElevenLabs key | Voice Generator, Transcriber (Scribe option) |
| VidGen Shotstack | Header Auth | Name `x-api-key`, Value: your Shotstack key for the `shotstack.env` stage | Source Ingest (probe), Renderer (Shotstack executor) |
| VidGen Rendi | Header Auth | Name `X-API-KEY`, Value: your Rendi key. **Verify** the header name in Rendi's docs | Renderer (Rendi executor) |
| VidGen Downloader | Header Auth | Whatever your downloader expects, for example `Authorization: Bearer <token>` for Apify | Source Ingest (only if `youtube_downloader.enabled`) |
| VidGen YouTube Data API Key | Query Auth | Name `key`, Value: your YouTube Data API key | Source Ingest (video title and duration for YouTube URLs) |
| VidGen YouTube OAuth | YouTube OAuth2 API | OAuth client for the channel | 10 YouTube Publisher only |

Cloudinary needs no credential: uploads use an **unsigned upload preset**. Create one in Cloudinary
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

- **`rendi`** (default): hosted FFmpeg. Needs the VidGen Rendi credential. Inputs must be public
  URLs, which Cloudinary provides. **Verify**: the endpoints `POST /v1/run-ffmpeg-command` and
  `GET /v1/commands/{id}`, the `{{in_k}}` / `{{out_k}}` placeholder format, and the output file field.
- **`local`**: FFmpeg on the n8n host through the Execute Command node.
  - Install FFmpeg (with libass) on the host or in the n8n container.
  - Recent n8n versions disable Execute Command by default. Enable it, for example with
    `NODES_EXCLUDE="[]"`. **Verify** the exact setting for your version.
  - Set `N8N_DEFAULT_BINARY_DATA_MODE=filesystem` so large videos are not held in memory, and allow
    file access to `render.local.work_dir` (`N8N_RESTRICT_FILE_ACCESS_TO`).
  - Not available on n8n Cloud.
- **`shotstack`**: managed rendering. Crop and pan, ducking and karaoke captions are approximated
  with Shotstack's timeline. **Verify** the HTML asset caption styling and the `stage` versus `v1`
  environment in `shotstack.env`.

Shotstack's probe endpoint is also used by Source Ingest to read duration, frame rate and size, so the
Shotstack credential is needed even with the Rendi executor.

## 6. Sources

- **Uploaded file** (form or multipart webhook): uploaded to Cloudinary, then processed.
- **Direct media URL** (an `.mp4` link or similar): used as is.
- **YouTube URL**: Gemini can watch public YouTube videos directly for story analysis, but transcription
  and rendering need the media file. YouTube has no download API, so either upload the file, or set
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
