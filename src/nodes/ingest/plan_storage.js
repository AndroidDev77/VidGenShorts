//@include common
// With local storage, a source given by URL is downloaded once to this server, so FFmpeg, ffprobe
// and the Gemini upload all read the same local file.
const job = clone($input.first().json);
const url = job.source.media_url || '';
job._fetch_cmd = null;
if (storageLocal(job.config) && /^https?:\/\//i.test(url)) {
  const dir = prodDir(job);
  const ext = (url.split('?')[0].match(/\.(mp4|mov|mkv|webm|m4v|avi)$/i) || [, 'mp4'])[1].toLowerCase();
  job._fetch_path = `${dir}/source.${ext}`;
  job._fetch_cmd = `mkdir -p ${shq(dir)} && curl -sSfL --proto =http,https --retry 3 -o ${shq(job._fetch_path)} ${shq(url)} && echo ok`;
}
return [{ json: job }];
