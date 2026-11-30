//@include common
// Applies approve / reject / regenerate for one Short and prepares the follow-up work.
const res = $input.first().json;
const req = $('Read Action Request').first().json.req;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const done = (msg, back) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VidGen Shorts</title><style>body{font:16px system-ui,sans-serif;max-width:560px;margin:60px auto;padding:0 16px;background:#f6f6f4;color:#1d1d1b}@media (prefers-color-scheme:dark){body{background:#141413;color:#ececea}a{color:#8ea2ff}}</style></head><body><p>${esc(msg)}</p>${back ? `<p><a href="${esc(back)}" target="_top">Back to review</a></p>` : ''}</body></html>`;
const valid = res.found && res.job && res.job.review_token === req.t && ['approve', 'reject', 'regenerate'].includes(req.a);
if (!valid) return [{ json: { route: 3, html: done('That review link is not valid.'), status: 400 } }];
const job = clone(res.job);
const short = job.shorts.find(s => s.short_id === req.s);
if (!short) return [{ json: { route: 3, html: done('That Short was not found.'), status: 404 } }];
const base = (job.config.public_base_url || '').replace(/\/$/, '');
const back = `${base}/webhook/vidgen-review?p=${encodeURIComponent(job.production_id)}&t=${job.review_token}`;
short.review = { decision: req.a, notes: req.notes, at: nowIso() };
let msg = '';
if (req.a === 'approve') {
  short.status = 'approved';
  const targets = (job.config.downstream || []).filter(d => d.enabled);
  short.downstream = targets.map(d => ({ name: d.name, type: d.type, status: 'dispatched', at: nowIso() }));
  msg = targets.length ? `Approved. Sent to: ${targets.map(d => d.name).join(', ')}.` : 'Approved. No downstream workflows are enabled in Config.';
} else if (req.a === 'reject') {
  short.status = 'rejected';
  msg = 'Rejected. The Short stays stored but will not be published.';
} else {
  short.status = 'regenerating';
  msg = 'Regenerating this Short. You will be notified when the new version is ready (usually a few minutes).';
}
addEvent(job, 'review', `${short.short_id} ${req.a}${req.notes ? `: ${req.notes}` : ''}`);
job._store = { op: 'save', message: `VidGen Shorts: "${short.title}" ${req.a === 'approve' ? 'approved' : req.a === 'reject' ? 'rejected' : 'sent back for regeneration'}.` };
const route = { approve: 0, reject: 1, regenerate: 2 }[req.a];
return [{ json: { route, html: done(msg, back), status: 200, job, short_id: short.short_id, notes: req.notes } }];
