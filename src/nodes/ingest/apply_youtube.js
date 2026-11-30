//@include common
const job = clone($('Classify Source').first().json);
delete job._route;
const res = $input.first().json || {};
const v = (res.items || [])[0];
if (v) {
  const sn = v.snippet || {};
  const iso = (v.contentDetails && v.contentDetails.duration) || '';
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || [];
  const dur = (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
  Object.assign(job.source, { title: sn.title, channel: sn.channelTitle, description: (sn.description || '').slice(0, 3000), published_at: sn.publishedAt, duration_sec: dur || null, thumbnail: ((sn.thumbnails || {}).high || {}).url || null });
} else {
  addEvent(job, 'ingest', `YouTube metadata unavailable: ${errorOf(res) || 'video not found or private'}`, 'warn');
}
job.source.youtube_watch_url = `https://www.youtube.com/watch?v=${job.source.youtube_id}`;
const dl = (job.config && job.config.youtube_downloader) || {};
return [{ json: { ...job, _downloader: Boolean(dl.enabled), _dl_body: JSON.parse(JSON.stringify(dl.body_template || {}).split('{{url}}').join(job.source.youtube_watch_url)) } }];
