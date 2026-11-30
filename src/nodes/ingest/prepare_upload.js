//@include common
const item = $input.first();
const job = clone(item.json);
delete job._route;
const c = job.config.cloudinary;
return [{ json: { ...job, _upload: { url: `https://api.cloudinary.com/v1_1/${c.cloud_name}/video/upload`, preset: c.upload_preset, folder: `${c.folder}/${job.production_id}`, public_id: 'source' } }, binary: item.binary }];
