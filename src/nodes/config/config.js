// VidGen Shorts configuration. This is the ONLY place you edit settings.
// No secrets live here: API keys are n8n credentials (see docs/SETUP.md).
// Values marked ESTIMATE are guesses; replace them with your own plan's prices.
const config = {
  version: '3.0',

  // Public base URL of your n8n instance (no trailing slash), used to build review links.
  public_base_url: 'https://YOUR-N8N-HOST',

  // Workflow IDs, copied from each imported workflow's URL (.../workflow/<ID>).
  workflows: {
    orchestrator: 'REPLACE_WITH_ID',     // VidGen Shorts - 0 Orchestrator
    store: 'REPLACE_WITH_ID',            // VidGen Shorts - Util - Production Store
    llm_gateway: 'REPLACE_WITH_ID',      // VidGen Shorts - Util - LLM Gateway
    gemini_upload: 'REPLACE_WITH_ID',    // VidGen Shorts - Util - Gemini File Upload
    ingest: 'REPLACE_WITH_ID',           // VidGen Shorts - 1 Source Ingest
    transcribe: 'REPLACE_WITH_ID',       // VidGen Shorts - 2 Transcriber
    story: 'REPLACE_WITH_ID',            // VidGen Shorts - 3 Story Analyst
    script: 'REPLACE_WITH_ID',           // VidGen Shorts - 4 Scriptwriter
    voice: 'REPLACE_WITH_ID',            // VidGen Shorts - 5 Voice Generator
    director: 'REPLACE_WITH_ID',         // VidGen Shorts - 6 AI Director
    renderer: 'REPLACE_WITH_ID',         // VidGen Shorts - 7 Edit Compiler and Renderer
    qc: 'REPLACE_WITH_ID',               // VidGen Shorts - 8 Quality Reviewer
  },

  // AI per task. provider: 'gemini' | 'openai' | 'anthropic'. Only Gemini can watch video, so
  // story analysis and QC fall back to transcript/edit-list review with the other providers.
  ai: {
    story: { provider: 'gemini', model: 'gemini-2.5-pro', max_output_tokens: 60000, media_resolution: 'MEDIA_RESOLUTION_LOW', max_video_minutes: 90, max_shots: 400 },
    script: { provider: 'gemini', model: 'gemini-2.5-pro', max_output_tokens: 8000, max_rewrites: 2 },
    director: { provider: 'gemini', model: 'gemini-2.5-pro', max_output_tokens: 8000, max_turns: 8 },
    qc: { provider: 'gemini', model: 'gemini-2.5-pro', max_output_tokens: 8000, media_resolution: 'MEDIA_RESOLUTION_MEDIUM' },
  },

  transcription: {
    provider: 'gemini',                  // 'gemini' (uses your Gemini key; word timings approximate) | 'assemblyai' | 'elevenlabs'
    gemini: { model: 'gemini-2.5-flash', chunk_minutes: 20, max_output_tokens: 60000, media_resolution: 'MEDIA_RESOLUTION_LOW' },
    assemblyai: { speech_model: '' },    // '' = account default
    elevenlabs: { model_id: 'scribe_v1' },
    poll_interval_sec: 20,
    max_polls: 180,
  },

  voice: {
    provider: 'elevenlabs',              // 'elevenlabs' (word timestamps) | 'openai' (timings estimated)
    voice_id: '21m00Tcm4TlvDq8ikWAM',     // ElevenLabs voice; pick your own in the Voice Library
    model_id: 'eleven_multilingual_v2',
    stability: 0.4, similarity_boost: 0.8, style: 0.35, speed: 1.05,
    output_format: 'mp3_44100_128',
    words_per_second: 2.6,               // used to size scripts before audio exists
    openai: { model: 'gpt-4o-mini-tts', voice: 'onyx', instructions: 'Gripping documentary storyteller, brisk pace, clear diction.' },
  },

  // Getting the media behind a YouTube URL. YouTube has no download API; plug in a downloader
  // you are licensed to use, or upload the file / give a direct URL instead.
  youtube_downloader: {
    enabled: false,
    endpoint: 'https://api.apify.com/v2/acts/REPLACE_ACTOR_ID/run-sync-get-dataset-items',
    body_template: { videoUrls: ['{{url}}'] },
    media_url_path: '0.downloadUrl',
  },

  gemini_upload: { enabled: true, max_mb: 1900, poll_interval_sec: 10, max_polls: 90 },

  shotstack: { env: 'stage', base_url: 'https://api.shotstack.io' },   // probe endpoint (and optional executor)

  // Where media lives. 'local' (default): every file stays on the n8n server under local_dir, one
  // folder per production, and the review page streams it through n8n. Needs render.executor 'local'.
  // 'cloudinary': files are uploaded to Cloudinary (needed for the rendi/shotstack executors).
  storage: { mode: 'local', local_dir: '/data/vidgen' },

  // Only used when storage.mode is 'cloudinary'.
  cloudinary: { cloud_name: 'REPLACE_CLOUD_NAME', upload_preset: 'REPLACE_UNSIGNED_PRESET', folder: 'vidgen-shorts' },

  shorts: {
    max_shorts: 3,
    candidates_multiplier: 2,
    target_min_sec: 30,
    target_max_sec: 60,
    min_score: 55,
    max_source_minutes: 180,
  },

  // Deterministic editing parameters used by the EDL builder.
  edit: {
    gap_after_narration: 0.12,
    duck_gain: 0.15,                     // source audio under narration
    sfx_gain: 0.4,                       // source audio for shots marked keep_sfx
    dialogue_gain: 1.0,                  // original dialogue segments
    narration_gain: 1.0,
    min_shot: 0.7,
    fade_dur: 0.3,
    audio_edge_fade: 0.04,
    loudness_target: -14,                // LUFS, YouTube's reference level
  },

  captions: {
    style: 'karaoke',                    // 'karaoke' | 'block' | 'none'
    words_per_caption: 3,
    max_chars: 22,
    uppercase: true,
    font_family: 'Montserrat',
    font_size: 64,
    color: '#FFFFFF',
    active_color: '#FFE14D',
    emphasis_color: '#4DFF88',
    position: 'center',                  // 'top' | 'center' | 'bottom'
    offset_y: -0.18,
  },

  render: {
    executor: 'local',                   // 'local' (FFmpeg on your self-hosted n8n) | 'rendi' (FFmpeg API) | 'shotstack'
    rendi: { vcpu_count: 8, max_command_run_seconds: 900 },
    local: { work_dir: '/tmp/vidgen' },  // scratch space when storage.mode is 'cloudinary'
    poll_interval_sec: 10,
    max_polls: 120,
  },

  qc: {
    max_iterations: 2,                   // targeted correction rounds per Short
    pass_score: 75,
    min_each_score: 6,
  },

  output: { width: 1080, height: 1920, fps: 30, format: 'mp4' },

  budget: { default_max_usd: 10 },

  // ESTIMATE prices (USD). Replace with your plan's pricing.
  pricing: {
    llm: {
      'gemini-2.5-pro': { in_per_m: 1.25, out_per_m: 10 },
      'gemini-2.5-flash': { in_per_m: 0.30, out_per_m: 2.5 },
      'gpt-5': { in_per_m: 1.25, out_per_m: 10 },
      'gpt-5-mini': { in_per_m: 0.25, out_per_m: 2 },
      'claude-opus-5-5': { in_per_m: 4, out_per_m: 20 },
      'claude-sonnet-5-5': { in_per_m: 2, out_per_m: 10 },
      'claude-haiku-5-5': { in_per_m: 0.10, out_per_m: 0.50 },
      default: { in_per_m: 2, out_per_m: 10 },
    },
    assemblyai_per_hour: 0.27,
    elevenlabs_stt_per_hour: 0.40,
    elevenlabs_tts_per_1k_chars: 0.30,
    openai_tts_per_minute: 0.015,
    rendi_per_output_minute: 0.10,
    shotstack_per_minute: 0.30,
    qc_estimate_per_review: 0.05,
    director_estimate_per_short: 0.10,
  },

  notify: { webhook_url: '' },           // optional Slack/Discord incoming webhook

  // Runs only after a human approves a Short. type 'workflow' = n8n workflow ID, 'webhook' = URL.
  downstream: [
    { name: 'youtube_publish', enabled: false, type: 'workflow', workflow_id: 'REPLACE_WITH_ID' },
    { name: 'ai_animation', enabled: false, type: 'workflow', workflow_id: 'REPLACE_WITH_ID' },
    { name: 'stylization', enabled: false, type: 'webhook', url: '' },
    { name: 'additional_editing', enabled: false, type: 'webhook', url: '' },
  ],

  youtube: { privacy_status: 'private', category_id: '22', region_code: 'US', made_for_kids: false },
};

return [{ json: config }];
