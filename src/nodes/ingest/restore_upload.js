// The folder now exists; hand the uploaded file on to be written into it.
const up = $('Prepare Upload').first();
const r = $input.first().json || {};
const err = r.error || (r.exitCode ? (r.stderr || 'mkdir failed') : null);
return [{ json: { ...up.json, _mkdir_error: err ? String(err).slice(0, 300) : null }, binary: up.binary }];
