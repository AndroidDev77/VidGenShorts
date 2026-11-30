//@include common
const job = clone($('Prepare Upload').first().json);
const r = $input.first().json || {};
const path = job._upload.path;
job._upload = undefined;
const err = $('Restore Upload').first().json._mkdir_error || (r.error ? errorOf(r) : null) || (!r.fileName ? 'file was not written' : null);
if (err) {
  haltJob(job, 'ingest', 'upload_failed', `Saving the uploaded file to ${path} failed: ${err}. Check that storage.local_dir exists and n8n may write there (N8N_RESTRICT_FILE_ACCESS_TO).`);
} else {
  job.source.media_url = path;
  job.source.local_path = path;
  addEvent(job, 'ingest', `Saved the uploaded file on the server (${path})`);
}
return [{ json: JSON.parse(JSON.stringify(job)) }];
