//@include common
const job = clone($('Apply YouTube Metadata').first().json);
delete job._downloader; delete job._dl_body;
const res = $input.first().json;
const path = (job.config.youtube_downloader || {}).media_url_path || '';
// Run-sync endpoints return arrays; n8n may split them into items, so look at all items.
const all = $input.all().map(i => i.json);
const url = getPath(all.length > 1 ? all : (Array.isArray(res) ? res : res), path) || getPath(all, path) || getPath(res, path.replace(/^0\./, ''));
if (!url || !/^https?:/.test(String(url))) {
  haltJob(job, 'ingest', 'downloader_failed', `The YouTube downloader did not return a media URL at "${path}" (${errorOf(res) || 'unexpected response'}). Check youtube_downloader in Config, or upload the file instead.`);
} else {
  job.source.media_url = String(url);
  addEvent(job, 'ingest', 'Media URL obtained from downloader');
}
return [{ json: job }];
