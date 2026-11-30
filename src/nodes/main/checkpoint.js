//@include common
// Checkpoint after the {{STAGE}} stage: stops on errors or budget, and asks the store to save.
const job = clone($input.first().json);
const keep = new Set(['_qc_again']);
Object.keys(job).filter(k => k.startsWith('_') && !keep.has(k)).forEach(k => { job[k] = undefined; });
const stage = '{{STAGE}}';
job.stage = stage;
const budget = (job.input && job.input.budget_usd) || job.config.budget.default_max_usd;
if (!job.halt && job.costs && job.costs.total_usd > budget) {
  haltJob(job, stage, 'budget_exceeded', `Spent $${job.costs.total_usd.toFixed(2)}, over the $${budget} budget.`);
}
if (!job.halt && stage === 'script') {
  // Projected cost of voice, direction, render and review; drop the lowest-ranked Shorts until it fits.
  const p = job.config.pricing;
  const exec = (job.config.render || {}).executor || 'rendi';
  const perMin = exec === 'shotstack' ? p.shotstack_per_minute : exec === 'rendi' ? p.rendi_per_output_minute : 0;
  const rounds = 1 + ((job.config.qc || {}).max_iterations || 0);
  const est = s => {
    if (!s.script) return 0;
    const chars = s.script.segments.filter(g => g.kind === 'narration').reduce((a, g) => a + g.text.length, 0);
    const mins = (s.script.est_duration_sec || 45) / 60;
    return (chars / 1000) * p.elevenlabs_tts_per_1k_chars + mins * perMin * rounds + (p.qc_estimate_per_review || 0.05) * rounds + (p.director_estimate_per_short || 0.1);
  };
  const live = job.shorts.filter(s => s.status === 'scripted').sort((a, b) => b.rank - a.rank);
  let projected = job.costs.total_usd + live.reduce((a, s) => a + est(s), 0);
  while (projected > budget && live.length) {
    const s = live.shift();
    s.status = 'skipped_budget';
    projected -= est(s);
    addEvent(job, stage, `${s.short_id} skipped to stay within the $${budget} budget`, 'warn');
  }
  job.costs.projected_usd = round(projected, 3);
}
const dead = ['failed', 'skipped_budget', 'render_failed', 'rejected'];
const active = (job.shorts || []).filter(s => !dead.includes(s.status));
if (!job.halt && ['script', 'voice', 'direct', 'render'].includes(stage) && job.shorts.length && !active.length) {
  haltJob(job, stage, 'all_shorts_failed', `Every Short failed at the ${stage} stage: ${job.shorts.flatMap(s => s.errors || []).slice(-3).join(' | ')}`);
}
let message = '';
if (job.halt) {
  job.status = 'halted';
  message = `VidGen Shorts stopped (${job.production_id}, ${stage}): ${job.halt.message}`;
}
job._store = { op: 'save', message };
return [{ json: JSON.parse(JSON.stringify(job)) }];
