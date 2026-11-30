//@include common
const job = clone($('Plan Source Storage').first().json);
const r = $input.first().json || {};
const path = job._fetch_path;
job._fetch_cmd = undefined; job._fetch_path = undefined;
if (r.error || r.exitCode || !/ok/.test(String(r.stdout || ''))) {
  haltJob(job, 'ingest', 'download_failed', `Downloading the source to the server failed: ${String(r.stderr || r.error || 'unknown error').slice(0, 300)}`);
} else {
  job.source.media_url = path;
  job.source.local_path = path;
  addEvent(job, 'ingest', `Downloaded the source to the server (${path})`);
}
return [{ json: JSON.parse(JSON.stringify(job)) }];
