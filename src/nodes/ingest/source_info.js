//@include common
// Reads ffprobe metadata from Shotstack's probe endpoint and validates the source.
const job = clone($('Probe Request').first().json);
const res = $input.first().json || {};
const meta = (res.response && res.response.metadata) || {};
const streams = meta.streams || [];
const v = streams.find(s => s.codec_type === 'video');
const a = streams.find(s => s.codec_type === 'audio');
const fmt = meta.format || {};
const err = errorOf(res) || (!v ? 'no video stream found' : null);
if (err && !job.source.width) {
  haltJob(job, 'ingest', 'probe_failed', `Could not read the source video (${err}). Check that the URL is a direct, publicly reachable video file.`);
  return [{ json: job }];
}
if (v) {
  let w = +v.width, h = +v.height;
  const rot = Math.abs(+((v.tags || {}).rotate || ((v.side_data_list || []).find(s => s.rotation !== undefined) || {}).rotation || 0));
  if (rot === 90 || rot === 270) [w, h] = [h, w];
  const [fn, fd] = String(v.r_frame_rate || '30/1').split('/').map(Number);
  Object.assign(job.source, { width: w, height: h, fps: fd ? round(fn / fd, 3) : null, video_codec: v.codec_name });
}
job.source.duration_sec = +fmt.duration || job.source.duration_sec || +(v && v.duration) || null;
job.source.size_bytes = +fmt.size || job.source.size_bytes || null;
job.source.has_audio = Boolean(a);
const maxMin = job.config.shorts.max_source_minutes || 180;
if (job.source.duration_sec && job.source.duration_sec > maxMin * 60) {
  haltJob(job, 'ingest', 'too_long', `The source is ${Math.round(job.source.duration_sec / 60)} minutes long; the limit is ${maxMin} minutes (shorts.max_source_minutes).`);
} else if (!job.source.has_audio) {
  addEvent(job, 'ingest', 'Source has no audio track; original dialogue cannot be used', 'warn');
}
addEvent(job, 'ingest', `Source ${job.source.width}x${job.source.height}, ${round(job.source.duration_sec || 0, 1)}s`);
return [{ json: job }];
