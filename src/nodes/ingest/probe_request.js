//@include common
// Reads the source's metadata with ffprobe: locally when rendering locally (no extra service),
// otherwise through Shotstack's probe endpoint.
const job = clone($input.first().json);
const s = job.config.shotstack;
const url = job.source.media_url || '';
job._probe_local = (job.config.render || {}).executor === 'local';
job._probe_url = `${s.base_url}/edit/${s.env}/probe/${encodeURIComponent(url)}`;
job._ffprobe_cmd = `ffprobe -v error -print_format json -show_format -show_streams ${shq(url)}`;
return [{ json: job }];
