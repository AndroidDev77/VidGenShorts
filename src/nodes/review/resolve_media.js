//@include common
// Serves only files recorded on the production, and only to holders of its review token,
// so the URL can never name an arbitrary path on the server.
const res = $input.first().json;
const req = $('Read Media Request').first().json.req;
const no = (status, msg) => [{ json: { ok: false, status, message: msg } }];
if (!res.found || !res.job || !req.t || res.job.review_token !== req.t) return no(404, 'Not found');
const job = res.job;
const short = (job.shorts || []).find(s => s.short_id === req.s);
const a = (short && short.assets) || {};
const path = req.k === 'poster' ? a.poster_path : a.final_path;
if (!path || !path.startsWith(prodDir(job) + '/')) return no(404, 'Not found');
const name = `${safeSeg(job.production_id)}_${safeSeg(short.short_id)}${req.k === 'poster' ? '.jpg' : '.mp4'}`;
return [{ json: { ok: true, path, status: 200,
  mime: req.k === 'poster' ? 'image/jpeg' : 'video/mp4',
  disposition: `${req.k === 'download' ? 'attachment' : 'inline'}; filename="${name}"` } }];
