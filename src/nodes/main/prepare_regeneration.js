//@include common
// Re-opens one Short (or all) for a new script, keeping the story analysis and the source.
const res = $input.first().json;
const req = $('Create Production').first().json._req || {};
if (!res.found) throw new Error(`Production ${req.production_id} not found`);
const job = clone(res.job);
const cfg = $('Load Config').first().json;
job.config = cfg;
job.execution_id = String($execution.id);
job.halt = undefined;
const targets = job.shorts.filter(s => !req.short_id || s.short_id === req.short_id);
if (!targets.length) throw new Error(`Short ${req.short_id} not found in ${job.production_id}`);
targets.forEach(s => {
  s.status = 'rewrite';
  s.rewrites = 0;
  s.rewrite_feedback = req.notes ? `Reviewer notes: ${req.notes}` : 'Reviewer asked for a fresh version with a different angle.';
  s.review = { decision: 'regenerate', notes: req.notes || '', at: nowIso() };
  s.qc = { iterations: [], passed: null };
  s.voice = { provider: null, segments: {} };
  s.direction = { segments: {} };
  s.caption_corrections = [];
});
job.status = 'regenerating';
addEvent(job, 'review', `Regenerating ${targets.map(s => s.short_id).join(', ')}${req.notes ? `: ${req.notes}` : ''}`);
return [{ json: JSON.parse(JSON.stringify(job)) }];
