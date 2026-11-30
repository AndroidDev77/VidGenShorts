//@include common
const job = clone($('Plan Analysis').first().json);
const r = $input.first().json || {};
if (r.ok) {
  job.source.gemini_file_uri = r.file_uri; job.source.gemini_file_name = r.file_name; job.source.gemini_file_expires_at = r.expires_at;
  job.story_mode = 'gemini_file';
} else {
  job.story_mode = 'transcript_only';
  addEvent(job, 'story', `Gemini upload failed (${r.error}); continuing from the transcript only`, 'warn');
}
return [{ json: job }];
