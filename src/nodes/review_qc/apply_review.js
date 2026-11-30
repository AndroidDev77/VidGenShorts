//@include common
// Records scores and turns each issue into a targeted correction. Only the affected segments are
// re-voiced, re-directed or re-framed on the next pass; everything else is reused.
const job = clone($('Start').first().json);
const q = job.config.qc || {};
const maxIter = q.max_iterations ?? 2;
const passScore = q.pass_score ?? 75;
const minEach = q.min_each_score ?? 6;
const results = $input.all().map(i => i.json).filter(r => r && r.ref && r.ref !== '_none');
results.forEach(r => {
  const short = job.shorts.find(s => s.short_id === r.ref);
  if (!short) return;
  addCost(job, { stage: 'qc', provider: r.provider, item: `review ${(short.qc.iterations || []).length + 1}`, short_id: short.short_id, usd: r.cost_usd || 0, qty: (r.usage || {}).input || 0, unit: 'input_tokens' });
  const v = r.json || {};
  const scores = v.scores || {};
  const overall = Number.isFinite(+v.overall) ? +v.overall : null;
  const issues = Array.isArray(v.issues) ? v.issues : [];
  const blocking = issues.filter(x => x.severity === 'high' || (x.severity === 'medium' && x.fix && x.fix.action !== 'none'));
  const lowScores = Object.entries(scores).filter(([, s]) => +s < minEach).map(([k]) => k);
  const passed = r.ok && overall !== null && overall >= passScore && !lowScores.length && !issues.some(x => x.severity === 'high');
  short.qc.iterations = short.qc.iterations || [];
  short.qc.iterations.push({ at: nowIso(), render: short.render_attempts, ok: r.ok, error: r.error || null, scores, overall, issues, summary: v.summary || '', watched: !(r.warnings || []).length });
  short.qc.last_score = overall;
  short.qc.passed = passed;
  if (passed || !r.ok) {
    short.status = 'ready';
    if (!r.ok) addEvent(job, 'qc', `${short.short_id}: review failed (${r.error}); sent to human review unchecked`, 'warn');
    else addEvent(job, 'qc', `${short.short_id}: passed review (${overall}/100)`);
    return;
  }
  if (short.qc.iterations.length > maxIter) {
    short.status = 'ready';
    addEvent(job, 'qc', `${short.short_id}: ${overall}/100 after ${maxIter} correction rounds; sent to human review with open issues`, 'warn');
    return;
  }
  // Apply targeted fixes.
  let applied = 0;
  const feedback = [];
  (blocking.length ? blocking : issues).forEach(x => {
    const fx = x.fix || {};
    const seg = short.script.segments.find(g => g.seg_id === (fx.seg_id || x.seg_id));
    const clip = (short.timeline && short.timeline.video || []).find(c => c.id === (fx.clip_id || x.clip_id));
    const clipSeg = clip && short.script.segments.find(g => g.seg_id === clip.seg_id);
    if (fx.action === 'replace_footage' && (seg || clipSeg)) {
      const g = seg || clipSeg; g.direction_status = 'pending'; feedback.push(`${g.seg_id}: ${fx.feedback || x.description}`); applied++;
    } else if (fx.action === 'rewrite_line' && seg && seg.kind === 'narration' && fx.text) {
      seg.text = String(fx.text).trim(); seg.voice_status = 'pending'; applied++;
    } else if (fx.action === 'adjust_crop' && clip) {
      const plan = short.direction.segments[clip.seg_id];
      const shot = plan && plan.shots.find(s => Math.abs(s.in - clip.in) < 0.05) || (plan && plan.shots[0]);
      if (shot) { shot.crop = { ...(shot.crop || {}), x: clamp(+fx.x || shot.crop.x || 0.5, 0, 1), x_end: clamp(+fx.x || shot.crop.x || 0.5, 0, 1), zoom: clamp(+fx.zoom || 1, 1, 2) }; applied++; }
    } else if (fx.action === 'adjust_audio' && seg) {
      const g = clamp(+fx.source_gain, 0, 1);
      if (seg.kind === 'dialogue') seg.gain = g;
      else (short.direction.segments[seg.seg_id] || { shots: [] }).shots.forEach(s => { s.source_gain = g; });
      applied++;
    } else if (fx.action === 'fix_caption' && fx.word && fx.correct) {
      short.caption_corrections = (short.caption_corrections || []).concat({ word: fx.word, correct: fx.correct }); applied++;
    } else if (seg && ['wrong_footage', 'timing', 'pacing'].includes(x.type)) {
      seg.direction_status = 'pending'; feedback.push(`${seg.seg_id}: ${x.description}`); applied++;
    }
  });
  if (!applied) {
    short.status = 'ready';
    addEvent(job, 'qc', `${short.short_id}: ${overall}/100; no targeted fix could be applied, sent to human review`, 'warn');
    return;
  }
  if (feedback.length) short.direction_feedback = feedback.join('\n');
  short.status = 'fixing';
  addEvent(job, 'qc', `${short.short_id}: ${overall}/100, applying ${applied} targeted fix(es)`);
});
// Shorts that were rendered but could not be reviewed go straight to human review.
job.shorts.forEach(s => { if (s.status === 'rendered') s.status = 'ready'; });
job._qc_again = job.shorts.some(s => s.status === 'fixing');
return [{ json: job }];
