//@include common
// Chooses how Gemini will see the source: YouTube URL, uploaded Gemini file, or transcript only.
const job = clone($input.first().json);
job.stage = 'story'; job.status = 'analyzing_story';
const ai = job.config.ai.story;
const gu = job.config.gemini_upload || {};
const durMin = (job.source.duration_sec || 0) / 60;
let mode = 'transcript_only', reason = '';
if (ai.provider !== 'gemini') reason = `${ai.provider} cannot watch video`;
else if (durMin > (ai.max_video_minutes || 90)) reason = `source longer than ai.story.max_video_minutes (${ai.max_video_minutes || 90})`;
else if (job.source.youtube_id) mode = 'youtube';
else if (job.source.gemini_file_uri && job.source.gemini_file_expires_at && Date.parse(job.source.gemini_file_expires_at) - Date.now() > 3600e3) mode = 'gemini_file';
else if (gu.enabled && (!job.source.size_bytes || job.source.size_bytes <= (gu.max_mb || 1900) * 1e6)) mode = 'upload';
else reason = 'Gemini upload disabled or file too large';
job.story_mode = mode;
addEvent(job, 'story', mode === 'transcript_only' ? `Story analysis from transcript only (${reason})` : `Story analysis watches the video (${mode})`, mode === 'transcript_only' ? 'warn' : 'info');
const upload = mode === 'upload' ? [{ ref: 'source', url: job.source.media_url, mime: 'video/mp4', size_bytes: job.source.size_bytes, display_name: `${job.production_id}-source`, poll_interval_sec: gu.poll_interval_sec, max_polls: gu.max_polls }] : [];
return [{ json: { ...job, _upload: upload } }];
