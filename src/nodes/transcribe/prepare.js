//@include common
// Picks the transcription provider. Gemini (default) listens to the video itself: a YouTube URL is
// passed straight through, other sources are uploaded to the Gemini Files API once (the Story Analyst
// reuses the same file).
const job = clone($input.first().json);
job.stage = 'transcribe'; job.status = 'transcribing';
const t = job.config.transcription;
const provider = t.provider || 'gemini';
const route = { assemblyai: 0, elevenlabs: 1, gemini: 2 }[provider];
if (route === undefined) throw new Error(`Unknown transcription.provider "${provider}" (use gemini, assemblyai or elevenlabs)`);
const out = { ...job, _route: route };
if (provider === 'assemblyai') {
  const body = { audio_url: job.source.media_url, speaker_labels: true, disfluencies: true };
  if (t.assemblyai && t.assemblyai.speech_model) body.speech_model = t.assemblyai.speech_model;
  if (job.input.language && job.input.language !== 'auto') body.language_code = job.input.language;
  else body.language_detection = true;
  out._aai_body = body;
}
if (provider === 'gemini') {
  const gu = job.config.gemini_upload || {};
  const fresh = job.source.gemini_file_uri && job.source.gemini_file_expires_at && Date.parse(job.source.gemini_file_expires_at) - Date.now() > 3600e3;
  out._upload = [];
  if (job.source.youtube_id || fresh) {
    // nothing to upload
  } else if (job.source.media_url && (!job.source.size_bytes || job.source.size_bytes <= (gu.max_mb || 1900) * 1e6)) {
    out._upload = [{ ref: 'source', url: job.source.media_url, mime: 'video/mp4', size_bytes: job.source.size_bytes, display_name: `${job.production_id}-source`, poll_interval_sec: gu.poll_interval_sec, max_polls: gu.max_polls }];
  } else {
    haltJob(out, 'transcribe', 'transcription_failed', 'Gemini transcription needs a YouTube URL or a media file of at most gemini_upload.max_mb');
  }
}
addEvent(out, 'transcribe', `Transcribing with ${provider}`);
return [{ json: out }];
