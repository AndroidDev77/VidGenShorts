//@include common
// Decides how to get a fetchable media URL for the source.
const item = $input.first();
const job = clone(item.json);
const url = String((job.input && job.input.source_url) || '').trim();
const hasFile = Boolean(item.binary && item.binary.data);
let kind = 'invalid', youtubeId = null;
const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
if (hasFile) kind = 'upload';
else if (yt) { kind = 'youtube'; youtubeId = yt[1]; }
else if (/^https?:\/\//i.test(url)) kind = 'direct';
job.source = { ...(job.source || {}), kind, youtube_id: youtubeId, original_url: url || null };
job.stage = 'ingest';
job.status = 'ingesting';
addEvent(job, 'ingest', `Source type: ${kind}`);
if (kind === 'invalid') haltJob(job, 'ingest', 'no_source', 'No source video: provide a video URL or upload a file.');
const index = { youtube: 0, direct: 1, upload: 2, invalid: 3 }[kind];
return [{ json: { ...job, _route: index }, binary: item.binary }];
