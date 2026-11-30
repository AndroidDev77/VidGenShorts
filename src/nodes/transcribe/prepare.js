//@include common
const job = clone($input.first().json);
job.stage = 'transcribe'; job.status = 'transcribing';
const t = job.config.transcription;
const provider = t.provider || 'assemblyai';
const body = { audio_url: job.source.media_url, speaker_labels: true, disfluencies: true };
if (t.assemblyai && t.assemblyai.speech_model) body.speech_model = t.assemblyai.speech_model;
if (job.input.language && job.input.language !== 'auto') body.language_code = job.input.language;
else body.language_detection = true;
addEvent(job, 'transcribe', `Transcribing with ${provider}`);
return [{ json: { ...job, _route: provider === 'elevenlabs' ? 1 : 0, _aai_body: body } }];
