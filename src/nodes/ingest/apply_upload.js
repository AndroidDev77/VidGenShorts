//@include common
const job = clone($('Prepare Upload').first().json);
job._upload = undefined;
const r = $input.first().json || {};
const err = errorOf(r) || (!r.secure_url ? 'Cloudinary returned no URL' : null);
if (err) {
  haltJob(job, 'ingest', 'upload_failed', `Uploading the source to Cloudinary failed: ${err}. Unsigned uploads are limited to 100 MB; for bigger files give a direct URL.`);
} else {
  job.source.media_url = r.secure_url;
  job.source.cloudinary_public_id = r.public_id;
  Object.assign(job.source, { size_bytes: r.bytes, duration_sec: r.duration, width: r.width, height: r.height, fps: r.frame_rate || null });
  addEvent(job, 'ingest', 'Uploaded source to Cloudinary');
}
return [{ json: job }];
