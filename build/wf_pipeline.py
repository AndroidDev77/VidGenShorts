"""Pipeline sub-workflows 1-8."""
from n8n import Workflow

GW = "={{ $('Start').first().json.config.workflows.llm_gateway }}"
GU = "={{ $('Start').first().json.config.workflows.gemini_upload }}"
CLOUD_VIDEO = "=https://api.cloudinary.com/v1_1/{{ $('Start').first().json.config.cloudinary.cloud_name }}/video/upload"
CLOUD_RAW = "=https://api.cloudinary.com/v1_1/{{ $('Start').first().json.config.cloudinary.cloud_name }}/raw/upload"
PRESET = "={{ $('Start').first().json.config.cloudinary.upload_preset }}"


def ingest_wf():
    w = Workflow("ingest", "VidGen Shorts - 1 Source Ingest")
    w.subflow_trigger()
    w.code("Classify Source", "ingest/classify.js")
    w.switch("Route", "={{ $json._route }}", 4)
    w.http("YouTube Metadata", "GET", "https://www.googleapis.com/youtube/v3/videos", cred="youtube_key",
           query=[("part", "snippet,contentDetails"), ("id", "={{ $json.source.youtube_id }}")], timeout=30000)
    w.code("Apply YouTube Metadata", "ingest/apply_youtube.js")
    w.if_true("Downloader Enabled?", "={{ $json._downloader }}")
    w.http("Run Downloader", "POST", "={{ $json.config.youtube_downloader.endpoint }}", cred="downloader",
           json_body="={{ JSON.stringify($json._dl_body) }}", timeout=1800000, retry=False)
    w.code("Pick Media URL", "ingest/pick_media_url.js")
    w.code("No Downloader", "ingest/no_downloader.js")
    w.code("Direct URL", "ingest/direct_url.js")
    w.code("Prepare Upload", "ingest/prepare_upload.js")
    w.http("Upload To Cloudinary", "POST", "={{ $json._upload.url }}", body_kind="multipart", binary_field="data",
           body_params=[("file", "__binary__"), ("upload_preset", "={{ $json._upload.preset }}"),
                        ("folder", "={{ $json._upload.folder }}"), ("public_id", "={{ $json._upload.public_id }}")],
           timeout=1800000)
    w.code("Apply Upload", "ingest/apply_upload.js")
    w.if_true("Upload To Cloud?", "={{ $json._upload.cloud }}")
    w.add("Make Source Folder", "n8n-nodes-base.executeCommand", 1, {"command": "={{ $json._upload.mkdir_cmd }}"}, onError="continueRegularOutput")
    w.code("Restore Upload", "ingest/restore_upload.js")
    w.add("Save Upload To Disk", "n8n-nodes-base.readWriteFile", 1,
          {"operation": "write", "fileName": "={{ $json._upload.path }}", "dataPropertyName": "data"}, onError="continueRegularOutput")
    w.code("Apply Local Upload", "ingest/apply_local_upload.js")
    w.if_true("Has Media?", "={{ !$json.halt }}")
    w.code("Plan Source Storage", "ingest/plan_storage.js")
    w.if_true("Download To Server?", "={{ !!$json._fetch_cmd }}")
    w.add("Download Source", "n8n-nodes-base.executeCommand", 1, {"command": "={{ $json._fetch_cmd }}"}, onError="continueRegularOutput")
    w.code("Apply Download", "ingest/apply_download.js")
    w.if_true("Source Ready?", "={{ !$json.halt }}")
    w.code("Probe Request", "ingest/probe_request.js")
    w.if_true("Probe Locally?", "={{ $json._probe_local }}")
    w.add("Run ffprobe", "n8n-nodes-base.executeCommand", 1, {"command": "={{ $json._ffprobe_cmd }}"}, onError="continueRegularOutput")
    w.code("Parse ffprobe", "ingest/parse_ffprobe.js")
    w.http("Probe Source", "GET", "={{ $json._probe_url }}", cred="shotstack", timeout=120000)
    w.code("Source Info", "ingest/source_info.js")
    w.code("Return", "ingest/return.js")
    w.chain("Start", "Classify Source", "Route")
    w.connect("Route", "YouTube Metadata", out=0)
    w.connect("Route", "Direct URL", out=1)
    w.connect("Route", "Prepare Upload", out=2)
    w.connect("Route", "Return", out=3)
    w.chain("YouTube Metadata", "Apply YouTube Metadata", "Downloader Enabled?")
    w.connect("Downloader Enabled?", "Run Downloader", out=0)
    w.connect("Downloader Enabled?", "No Downloader", out=1)
    w.chain("Run Downloader", "Pick Media URL", "Has Media?")
    w.connect("No Downloader", "Has Media?")
    w.connect("Direct URL", "Has Media?")
    w.chain("Prepare Upload", "Upload To Cloud?")
    w.connect("Upload To Cloud?", "Upload To Cloudinary", out=0)
    w.connect("Upload To Cloud?", "Make Source Folder", out=1)
    w.chain("Upload To Cloudinary", "Apply Upload", "Has Media?")
    w.chain("Make Source Folder", "Restore Upload", "Save Upload To Disk", "Apply Local Upload", "Has Media?")
    w.connect("Has Media?", "Plan Source Storage", out=0)
    w.connect("Has Media?", "Return", out=1)
    w.chain("Plan Source Storage", "Download To Server?")
    w.connect("Download To Server?", "Download Source", out=0)
    w.connect("Download To Server?", "Probe Request", out=1)
    w.chain("Download Source", "Apply Download", "Source Ready?")
    w.connect("Source Ready?", "Probe Request", out=0)
    w.connect("Source Ready?", "Return", out=1)
    w.chain("Probe Request", "Probe Locally?")
    w.connect("Probe Locally?", "Run ffprobe", out=0)
    w.connect("Probe Locally?", "Probe Source", out=1)
    w.chain("Run ffprobe", "Parse ffprobe", "Source Info")
    w.chain("Probe Source", "Source Info", "Return")
    w.note("About", "## 1 Source Ingest\nGets the source onto this server (default, `storage.mode: local`) or Cloudinary, plus real metadata (size, duration, fps, audio), for:\n- uploaded files\n- direct video URLs (downloaded once to the server)\n- YouTube URLs (metadata via YouTube Data API; media only through an optional downloader you are licensed to use)\n\nMetadata comes from local ffprobe (or Shotstack's probe endpoint with a cloud executor).", height=300)
    return w


def transcribe_wf():
    w = Workflow("transcribe", "VidGen Shorts - 2 Transcriber")
    w.subflow_trigger()
    w.code("Prepare Transcription", "transcribe/prepare.js")
    w.switch("Provider", "={{ $json._route }}", 3)
    w.http("Submit To AssemblyAI", "POST", "https://api.assemblyai.com/v2/transcript", cred="assemblyai",
           json_body="={{ JSON.stringify($json._aai_body) }}", timeout=60000)
    w.code("Track Transcript", "transcribe/track_aai.js")
    w.wait("Wait For Transcript", "={{ $json.poll_interval_sec || 20 }}")
    w.http("Get Transcript", "GET", "={{ $json.status_url }}", cred="assemblyai", timeout=120000)
    w.code("Evaluate Transcript", "transcribe/eval_aai.js")
    w.if_true("Transcript Done?", "={{ $json._all_done }}")
    w.code("Normalize AssemblyAI", "transcribe/normalize_aai.js")
    w.http("ElevenLabs Scribe", "POST", "https://api.elevenlabs.io/v1/speech-to-text", cred="elevenlabs",
           body_kind="multipart", body_params=[("model_id", "={{ $json.config.transcription.elevenlabs.model_id }}"),
                                               ("cloud_storage_url", "={{ $json.source.media_url }}"),
                                               ("diarize", "true"), ("timestamps_granularity", "word"),
                                               ("tag_audio_events", "true")], timeout=3600000, retry=False)
    w.code("Normalize Scribe", "transcribe/normalize_scribe.js")
    w.if_true("Gemini Needs Upload?", "={{ ($json._upload || []).length > 0 }}")
    w.code("Gemini Upload Items", "story/upload_items.js")
    w.execute("Upload Source To Gemini", GU)
    w.code("Apply Gemini Upload", "transcribe/gemini_apply_upload.js")
    w.if_true("Gemini Ready?", "={{ !$json.halt }}")
    w.code("Build Gemini Transcript", "transcribe/build_gemini.js")
    w.execute("Gemini Transcribe", GW)
    w.code("Normalize Gemini", "transcribe/normalize_gemini.js")
    w.code("Return", "common/return_input.js")
    w.chain("Start", "Prepare Transcription", "Provider")
    w.connect("Provider", "Gemini Needs Upload?", out=2)
    w.connect("Gemini Needs Upload?", "Gemini Upload Items", out=0)
    w.connect("Gemini Needs Upload?", "Gemini Ready?", out=1)
    w.chain("Gemini Upload Items", "Upload Source To Gemini", "Apply Gemini Upload", "Gemini Ready?")
    w.connect("Gemini Ready?", "Build Gemini Transcript", out=0)
    w.connect("Gemini Ready?", "Return", out=1)
    w.chain("Build Gemini Transcript", "Gemini Transcribe", "Normalize Gemini", "Return")
    w.connect("Provider", "Submit To AssemblyAI", out=0)
    w.connect("Provider", "ElevenLabs Scribe", out=1)
    w.chain("Submit To AssemblyAI", "Track Transcript", "Wait For Transcript", "Get Transcript", "Evaluate Transcript", "Transcript Done?")
    w.connect("Transcript Done?", "Normalize AssemblyAI", out=0)
    w.connect("Transcript Done?", "Wait For Transcript", out=1)
    w.connect("Normalize AssemblyAI", "Return")
    w.chain("ElevenLabs Scribe", "Normalize Scribe", "Return")
    w.note("About", "## 2 Transcriber\nTranscript with speakers. Default: Gemini listens to the video (YouTube URL or uploaded file, in time windows); word timings are approximate. Options: AssemblyAI (exact word timings, disfluencies) or ElevenLabs Scribe (audio events). Output `job.transcript = {words[{w,s,e,sp}], utterances[], text}`.")
    return w


def story_wf():
    w = Workflow("story", "VidGen Shorts - 3 Story Analyst")
    w.subflow_trigger()
    w.code("Plan Analysis", "story/plan_analysis.js")
    w.if_true("Needs Upload?", "={{ $json._upload.length > 0 }}")
    w.code("Upload Items", "story/upload_items.js")
    w.execute("Upload Source To Gemini", GU)
    w.code("Apply Upload", "story/apply_upload.js")
    w.code("Job Ready", "story/job_ready.js")
    w.code("Build Analysis Request", "story/build_analysis.js")
    w.execute("Analyse Story", GW)
    w.code("Parse Story Map", "story/parse_story_map.js")
    w.if_true("Story OK?", "={{ !$json.halt }}")
    w.code("Build Storylines Request", "story/build_storylines.js")
    w.execute("Select Storylines", GW)
    w.code("Parse Storylines", "story/parse_storylines.js")
    w.code("Return", "common/return_input.js")
    w.chain("Start", "Plan Analysis", "Needs Upload?")
    w.connect("Needs Upload?", "Upload Items", out=0)
    w.connect("Needs Upload?", "Job Ready", out=1)
    w.chain("Upload Items", "Upload Source To Gemini", "Apply Upload", "Job Ready")
    w.chain("Job Ready", "Build Analysis Request", "Analyse Story", "Parse Story Map", "Story OK?")
    w.connect("Story OK?", "Build Storylines Request", out=0)
    w.connect("Story OK?", "Return", out=1)
    w.chain("Build Storylines Request", "Select Storylines", "Parse Storylines", "Return")
    w.note("About", "## 3 Story Analyst (multimodal)\n1. Gemini watches the whole source (YouTube URL or Files API upload) with the transcript and returns a **story map**: characters, relationships, events, conflicts and a **shot log** with subject positions.\n2. A second call proposes storylines (non-consecutive events allowed), scored for engagement and standalone clarity. The top ones become Shorts.\n\nIf the model cannot watch the video it says so; nothing is invented.", height=300)
    return w


def script_wf():
    w = Workflow("script", "VidGen Shorts - 4 Scriptwriter")
    w.subflow_trigger()
    w.code("Script Job", "script/script_job.js")
    w.code("Build Script Requests", "script/build_requests.js")
    w.if_true("Has Requests?", "={{ !$json._none }}")
    w.execute("Write Scripts", GW)
    w.code("Parse Scripts", "script/parse_scripts.js")
    w.if_true("Rewrite Needed?", "={{ $json._again }}")
    w.code("Return", "common/return_clean.js")
    w.chain("Start", "Script Job", "Build Script Requests", "Has Requests?")
    w.connect("Has Requests?", "Write Scripts", out=0)
    w.connect("Has Requests?", "Parse Scripts", out=1)
    w.chain("Write Scripts", "Parse Scripts", "Rewrite Needed?")
    w.connect("Rewrite Needed?", "Script Job", out=0)
    w.connect("Rewrite Needed?", "Return", out=1)
    w.note("About", "## 4 Scriptwriter\nWrites original narration per storyline: hook in the first line, rising tension, turn, payoff, with 1-3 original dialogue lines kept verbatim. Dialogue is snapped to transcript word boundaries; scripts outside the duration window are sent back with feedback (iterative evaluation).")
    return w


def voice_wf():
    w = Workflow("voice", "VidGen Shorts - 5 Voice Generator")
    w.subflow_trigger()
    w.code("Plan Voice", "voice/plan_voice.js")
    w.switch("Provider", "={{ $json.provider_index < 0 ? 2 : $json.provider_index }}", 3)
    w.http("ElevenLabs TTS", "POST",
           "=https://api.elevenlabs.io/v1/text-to-speech/{{ $json.voice_id }}/with-timestamps",
           cred="elevenlabs", query=[("output_format", "={{ $('Start').first().json.config.voice.output_format }}")],
           json_body="={{ JSON.stringify($json.eleven_body) }}", timeout=120000, batch=(3, 1000))
    w.code("Decode ElevenLabs", "voice/decode_elevenlabs.js")
    w.add("Audio To File", "n8n-nodes-base.convertToFile", 1.1, {
        "operation": "toBinary", "sourceProperty": "audio_base64", "binaryPropertyName": "data",
        "options": {"fileName": "={{ $json.ref.replace(':', '_') }}.mp3", "mimeType": "audio/mpeg"}})
    w.http("OpenAI TTS", "POST", "https://api.openai.com/v1/audio/speech", cred="openai", predefined="openAiApi",
           json_body="={{ JSON.stringify($json.openai_body) }}", response_format="file", output_property="data",
           timeout=120000, batch=(3, 1000))
    w.code("Tag OpenAI Audio", "voice/tag_openai.js")
    w.http("Upload Narration", "POST", CLOUD_VIDEO, body_kind="multipart", binary_field="data",
           body_params=[("file", "__binary__"), ("upload_preset", PRESET),
                        ("folder", "={{ $('Plan Voice').item.json.folder }}"),
                        ("public_id", "={{ $('Plan Voice').item.json.public_id }}")], timeout=120000, batch=(4, 500))
    w.if_true("Store Narration In Cloud?", "={{ $('Start').first().json.config.storage && $('Start').first().json.config.storage.mode === 'cloudinary' }}")
    w.add("Save Narration To Disk", "n8n-nodes-base.readWriteFile", 1,
          {"operation": "write", "fileName": "={{ $('Plan Voice').item.json.local_path }}", "dataPropertyName": "data"}, onError="continueRegularOutput")
    w.code("Apply Voice", "voice/apply_voice.js")
    w.code("No Voice Work", "voice/no_voice_work.js")
    w.chain("Start", "Plan Voice", "Provider")
    w.connect("Provider", "ElevenLabs TTS", out=0)
    w.connect("Provider", "OpenAI TTS", out=1)
    w.connect("Provider", "No Voice Work", out=2)
    w.chain("ElevenLabs TTS", "Decode ElevenLabs", "Audio To File", "Store Narration In Cloud?")
    w.chain("OpenAI TTS", "Tag OpenAI Audio", "Store Narration In Cloud?")
    w.connect("Store Narration In Cloud?", "Upload Narration", out=0)
    w.connect("Store Narration In Cloud?", "Save Narration To Disk", out=1)
    w.connect("Upload Narration", "Apply Voice")
    w.connect("Save Narration To Disk", "Apply Voice")
    w.note("About", "## 5 Voice Generator\nOne TTS request per narration segment (only segments marked pending, so corrections re-voice single lines). ElevenLabs `with-timestamps` gives character timings that become word timings for captions; the measured duration of each clip drives the edit timeline. Audio is saved on the server (or Cloudinary with `storage.mode: cloudinary`).", height=280)
    return w


def director_wf():
    w = Workflow("director", "VidGen Shorts - 6 AI Director")
    w.subflow_trigger()
    w.code("Init Director", "director/init_director.js")
    w.if_true("Anything To Direct?", "={{ !$json.all_done }}")
    w.code("Turn State", "director/turn_state.js")
    w.code("Next Turn", "director/next_turn.js")
    w.execute("Call Model", GW)
    w.code("Run Tools", "director/run_tools.js")
    w.if_true("All Plans Done?", "={{ $json.all_done }}")
    w.code("Finalize Direction", "director/finalize.js")
    w.chain("Start", "Init Director", "Anything To Direct?")
    w.connect("Anything To Direct?", "Turn State", out=0)
    w.connect("Anything To Direct?", "Finalize Direction", out=1)
    w.chain("Turn State", "Next Turn", "Call Model", "Run Tools", "All Plans Done?")
    w.connect("All Plans Done?", "Finalize Direction", out=0)
    w.connect("All Plans Done?", "Turn State", out=1)
    w.note("About", "## 6 AI Director (tool calling)\nA tool-calling loop per Short. The model searches the shot log and transcript (`search_shots`, `get_shots_in_range`, `search_transcript`, `get_events`) and must call `submit_edit_plan`. Plans are validated (ranges inside the source, footage covers each narration line, no flash cuts); errors go back to the model to fix. Up to `ai.director.max_turns` turns, then a deterministic fallback.\n\nOutput per segment: shots with source in/out, crop/pan for 9:16, transition, keep_sfx.", height=330)
    return w


def renderer_wf():
    w = Workflow("renderer", "VidGen Shorts - 7 Edit Compiler and Renderer")
    w.subflow_trigger()
    w.code("Build Edits", "render/build_edits.js")
    w.if_true("Anything To Render?", "={{ !$json._none }}")
    w.http("Upload Captions", "POST", CLOUD_RAW, body_kind="form-urlencoded",
           body_params=[("file", "={{ $json.ass_data_uri || 'data:text/plain;base64,' }}"), ("upload_preset", PRESET),
                        ("folder", "={{ $json.folder }}"), ("public_id", "=captions_{{ $json.tag }}.ass")], timeout=60000)
    w.if_true("Captions To Cloud?", "={{ $('Start').first().json.config.storage && $('Start').first().json.config.storage.mode === 'cloudinary' }}")
    w.code("Attach Captions", "render/attach_captions.js")
    w.switch("Executor", "={{ $json.executor_index }}", 3)
    # Rendi (FFmpeg as a service)
    w.http("Submit To Rendi", "POST", "https://api.rendi.dev/v1/run-ffmpeg-command", cred="rendi",
           json_body="={{ JSON.stringify($json.rendi_body) }}", timeout=60000, batch=(2, 1000))
    w.code("Track Rendi", "render/track_rendi.js")
    w.wait("Wait For Rendi", "={{ $json.poll_interval_sec || 10 }}")
    w.http("Get Rendi Status", "GET", "={{ $json.status_url }}", cred="rendi", timeout=30000)
    w.code("Evaluate Rendi", "render/eval_rendi.js")
    w.if_true("Rendi Done?", "={{ $json._all_done }}")
    # Local FFmpeg (self-hosted n8n only)
    w.add("Run FFmpeg", "n8n-nodes-base.executeCommand", 1, {"command": "={{ $json.local_command }}"},
          onError="continueRegularOutput")
    w.add("Read Output", "n8n-nodes-base.readWriteFile", 1,
          {"operation": "read", "fileSelector": "={{ $('Attach Captions').item.json.local_output }}",
           "options": {"dataPropertyName": "data"}}, onError="continueRegularOutput")
    w.if_true("Keep On Server?", "={{ $('Attach Captions').item.json.keep_local }}")
    w.code("Local Stored Results", "render/local_stored_results.js")
    w.code("Local Results", "render/local_results.js")
    w.http("Upload Local Render", "POST", CLOUD_VIDEO, body_kind="multipart", binary_field="data",
           body_params=[("file", "__binary__"), ("upload_preset", PRESET), ("folder", "={{ $json.folder }}"),
                        ("public_id", "={{ $json.tag }}")], timeout=600000)
    # Shotstack
    w.http("Submit To Shotstack", "POST",
           "={{ $('Start').first().json.config.shotstack.base_url }}/edit/{{ $('Start').first().json.config.shotstack.env }}/render",
           cred="shotstack", json_body="={{ JSON.stringify($json.shotstack_body) }}", timeout=60000, batch=(2, 1000))
    w.code("Track Shotstack", "render/track_shotstack.js")
    w.wait("Wait For Shotstack", "={{ $json.poll_interval_sec || 10 }}")
    w.http("Get Shotstack Status", "GET", "={{ $json.status_url }}", cred="shotstack", timeout=30000)
    w.code("Evaluate Shotstack", "render/eval_shotstack.js")
    w.if_true("Shotstack Done?", "={{ $json._all_done }}")
    # Store results
    w.code("Cloud Results", "render/cloud_results.js")
    w.http("Store Render On Cloudinary", "POST", CLOUD_VIDEO, body_kind="form-urlencoded",
           body_params=[("file", "={{ $json.url || 'missing' }}"), ("upload_preset", PRESET), ("folder", "={{ $json.folder }}"),
                        ("public_id", "={{ $json.tag }}")], timeout=600000)
    w.code("Apply Renders", "render/apply_renders.js")
    w.code("Nothing To Render", "render/nothing_to_render.js")
    w.chain("Start", "Build Edits", "Anything To Render?")
    w.connect("Anything To Render?", "Captions To Cloud?", out=0)
    w.connect("Captions To Cloud?", "Upload Captions", out=0)
    w.connect("Captions To Cloud?", "Attach Captions", out=1)
    w.connect("Anything To Render?", "Nothing To Render", out=1)
    w.chain("Upload Captions", "Attach Captions", "Executor")
    w.connect("Executor", "Submit To Rendi", out=0)
    w.connect("Executor", "Run FFmpeg", out=1)
    w.connect("Executor", "Submit To Shotstack", out=2)
    w.chain("Submit To Rendi", "Track Rendi", "Wait For Rendi", "Get Rendi Status", "Evaluate Rendi", "Rendi Done?")
    w.connect("Rendi Done?", "Cloud Results", out=0)
    w.connect("Rendi Done?", "Wait For Rendi", out=1)
    w.chain("Run FFmpeg", "Keep On Server?")
    w.connect("Keep On Server?", "Local Stored Results", out=0)
    w.connect("Keep On Server?", "Read Output", out=1)
    w.connect("Local Stored Results", "Apply Renders")
    w.chain("Read Output", "Local Results", "Upload Local Render", "Apply Renders")
    w.chain("Submit To Shotstack", "Track Shotstack", "Wait For Shotstack", "Get Shotstack Status", "Evaluate Shotstack", "Shotstack Done?")
    w.connect("Shotstack Done?", "Cloud Results", out=0)
    w.connect("Shotstack Done?", "Wait For Shotstack", out=1)
    w.chain("Cloud Results", "Store Render On Cloudinary", "Apply Renders")
    w.note("About", "## 7 Edit Compiler and Renderer\n**Build Edits** turns script + voice + director plan into a deterministic **EDL** (video, source-audio, narration and caption tracks with frame-accurate times, crops, ducking gains). The EDL is compiled to:\n- an FFmpeg command (run by **Rendi**, or locally with Execute Command on self-hosted n8n), with ASS karaoke captions and EBU R128 loudness normalisation, or\n- a Shotstack timeline.\n\nFinished MP4s and posters stay on the server under `storage.local_dir` (served by the Review Portal), or are copied to Cloudinary with `storage.mode: cloudinary`.", height=340)
    return w


def qc_wf():
    w = Workflow("qc", "VidGen Shorts - 8 Quality Reviewer")
    w.subflow_trigger()
    w.code("Plan Review", "review_qc/plan_review.js")
    w.if_true("Upload Needed?", "={{ $json._uploads.length > 0 }}")
    w.code("Upload Items", "review_qc/upload_items.js")
    w.execute("Upload Shorts To Gemini", GU)
    w.code("Build Review Requests", "review_qc/build_requests.js")
    w.if_true("Has Requests?", "={{ !$json._none }}")
    w.execute("Review Shorts", GW)
    w.code("Apply Review", "review_qc/apply_review.js")
    w.chain("Start", "Plan Review", "Upload Needed?")
    w.connect("Upload Needed?", "Upload Items", out=0)
    w.connect("Upload Needed?", "Build Review Requests", out=1)
    w.chain("Upload Items", "Upload Shorts To Gemini", "Build Review Requests", "Has Requests?")
    w.connect("Has Requests?", "Review Shorts", out=0)
    w.connect("Has Requests?", "Apply Review", out=1)
    w.connect("Review Shorts", "Apply Review")
    w.note("About", "## 8 Quality Reviewer (multimodal)\nGemini watches each finished Short and scores narrative accuracy, storytelling, pacing, visual relevance, captions, A/V sync, audio mix and framing. Each issue carries a targeted fix (replace footage for one segment, rewrite one line, adjust a crop, change a ducking gain, correct a caption word). Only those parts are redone on the next pass.", height=300)
    return w
