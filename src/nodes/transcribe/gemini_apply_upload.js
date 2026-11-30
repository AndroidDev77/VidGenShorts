//@include common
// Records the Gemini file so the Story Analyst can reuse it.
const job = clone($('Prepare Transcription').first().json);
const r = $input.first().json || {};
job._upload = [];
if (r.ok) {
  job.source.gemini_file_uri = r.file_uri; job.source.gemini_file_name = r.file_name; job.source.gemini_file_expires_at = r.expires_at;
} else {
  haltJob(job, 'transcribe', 'transcription_failed', `Gemini upload failed: ${r.error || 'unknown error'}`);
}
return [{ json: job }];
