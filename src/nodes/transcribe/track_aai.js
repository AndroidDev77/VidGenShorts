//@include common
const job = $('Prepare Transcription').first().json;
const r = $input.first().json || {};
const err = errorOf(r) || (!r.id ? 'AssemblyAI returned no transcript id' : null);
return [{ json: {
  ref: 'transcript', id: r.id || null, state: err ? 'failed' : 'pending', error: err, attempt: 0,
  poll_interval_sec: job.config.transcription.poll_interval_sec || 20,
  status_url: `https://api.assemblyai.com/v2/transcript/${r.id || 'none'}`,
} }];
