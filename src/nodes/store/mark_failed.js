//@include common
// Called by the error handler: marks the production run by this execution as failed.
const req = $('Start').first().json._store || {};
const rows = $input.all().map(i => i.json).filter(r => r && r.data_json);
if (!rows.length) return [{ json: { found: false } }];
const job = parseJsonLoose(rows[0].data_json) || {};
job.status = 'failed';
job.errors = job.errors || [];
job.errors.push({ at: nowIso(), stage: req.stage || 'unknown', message: req.error || 'workflow error' });
addEvent(job, req.stage || 'unknown', `Run failed: ${req.error || 'workflow error'}`, 'error');
job._store = { op: 'save', message: `VidGen Shorts: production ${job.production_id} failed at ${req.stage || 'unknown'}: ${req.error || ''}` };
return [{ json: { found: true, ...job } }];
