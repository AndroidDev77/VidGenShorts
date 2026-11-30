// Records the YouTube result on the Short in the production record.
const req = $('Prepare Upload').first().json;
const up = $('Upload To YouTube').first().json || {};
const loaded = $input.first().json;
const err = up.error ? (up.error.message || String(up.error)) : null;
const videoId = up.id || up.uploadId || (up.snippet && up.id) || null;
if (!loaded.found) return [{ json: { ok: false, error: `production ${req.production_id} not found`, youtube_video_id: videoId } }];
const job = loaded.job;
const s = job.shorts.find(x => x.short_id === req.short.short_id);
if (s) {
  s.downstream = (s.downstream || []).filter(d => d.name !== 'youtube_publish');
  s.downstream.push({ name: 'youtube_publish', type: 'workflow', status: err ? 'failed' : 'published', at: new Date().toISOString(), youtube_video_id: videoId, youtube_url: videoId ? `https://youtube.com/shorts/${videoId}` : null, error: err });
  if (!err) s.status = 'published';
}
job._store = { op: 'save', message: err ? `VidGen Shorts: YouTube upload failed for "${req.yt_title}": ${err}` : `VidGen Shorts: published "${req.yt_title}" (${req.yt_privacy}) https://youtube.com/shorts/${videoId}` };
return [{ json: job }];
