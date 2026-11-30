// Wraps local ffprobe output in the same shape as Shotstack's probe response.
const r = $input.first().json || {};
let metadata = null, error = null;
try { metadata = JSON.parse(r.stdout || ''); } catch (e) { error = `ffprobe failed: ${(r.stderr || e.message || '').slice(0, 300)}`; }
return [{ json: error ? { error: { message: error } } : { response: { metadata } } }];
