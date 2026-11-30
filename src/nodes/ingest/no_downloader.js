//@include common
const job = clone($input.first().json);
delete job._downloader; delete job._dl_body;
haltJob(job, 'ingest', 'youtube_needs_downloader',
  'This is a YouTube link. YouTube offers no download API, so VidGen Shorts cannot cut its footage. Upload the video file or give a direct video URL, or enable youtube_downloader in Config with a downloader you are licensed to use.');
return [{ json: job }];
