//@include common
// An uploaded file is saved to this server's disk (default) or sent to Cloudinary.
const item = $input.first();
const job = clone(item.json);
job._route = undefined;
const name = (item.binary && item.binary.data && item.binary.data.fileName) || 'source.mp4';
const ext = (String(name).match(/\.([A-Za-z0-9]{2,5})$/) || [, 'mp4'])[1].toLowerCase();
let upload;
if (storageLocal(job.config)) {
  const dir = prodDir(job);
  upload = { cloud: false, dir, path: `${dir}/source.${ext}`, mkdir_cmd: `mkdir -p ${shq(dir)}` };
} else {
  const c = job.config.cloudinary;
  upload = { cloud: true, url: `https://api.cloudinary.com/v1_1/${c.cloud_name}/video/upload`, preset: c.upload_preset, folder: `${c.folder}/${job.production_id}`, public_id: 'source' };
}
return [{ json: JSON.parse(JSON.stringify({ ...job, _upload: upload })), binary: item.binary }];
