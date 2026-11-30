//@include common
const job = clone($input.first().json);
const s = job.config.shotstack;
job._probe_url = `${s.base_url}/edit/${s.env}/probe/${encodeURIComponent(job.source.media_url || '')}`;
return [{ json: job }];
