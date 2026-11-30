//@include common
// Rendered files from Rendi/Shotstack are temporary; copy finished ones to Cloudinary.
const job = $('Start').first().json;
return $input.all().map((it, i) => ({ json: {
  ...it.json, url: (it.json.result || {}).url || null,
  folder: `${job.config.cloudinary.folder}/${job.production_id}`,
  upload_ok: it.json.state === 'done',
}, pairedItem: { item: i } }));
