//@include common
// Validates scripts, snaps dialogue to transcript word boundaries and estimates duration.
const job = clone($('Script Job').first().json);
const results = $input.all().map(i => i.json).filter(r => r && r.ref && r.ref !== '_none');
const sh = job.config.shorts;
const minS = job.input.target_min_sec || sh.target_min_sec, maxS = job.input.target_max_sec || sh.target_max_sec;
const wps = job.config.voice.words_per_second || 2.6;
const words = job.transcript.words || [];
const maxRewrites = job.config.ai.script.max_rewrites ?? 2;
const snap = (s0, s1) => {
  const inside = words.filter(w => w.e > s0 - 0.25 && w.s < s1 + 0.25);
  if (!inside.length) return null;
  return { start: round(inside[0].s - 0.05, 3), end: round(inside[inside.length - 1].e + 0.1, 3), words: inside };
};
results.forEach(r => {
  const short = job.shorts.find(s => s.short_id === r.ref);
  if (!short) return;
  addCost(job, { stage: 'script', provider: r.provider, item: 'script', short_id: short.short_id, usd: r.cost_usd || 0, qty: (r.usage || {}).output || 0, unit: 'output_tokens' });
  const sc = r.json;
  short.attempts = (short.attempts || 0);
  if (!r.ok || !sc || !Array.isArray(sc.segments) || !sc.segments.length) {
    short.status = 'failed'; short.errors = (short.errors || []).concat(`script: ${r.error || 'no segments returned'}`);
    return;
  }
  const problems = [];
  const dialogueWords = [];
  const segs = [];
  sc.segments.forEach((g, k) => {
    const seg = { ...g, seg_id: `g${String(k + 1).padStart(2, '0')}`, voice_status: 'pending', direction_status: 'pending' };
    if (seg.kind === 'dialogue') {
      const snapped = seg.source && snap(+seg.source.start, +seg.source.end);
      if (!snapped || snapped.end - snapped.start > 15) { problems.push(`dialogue "${(seg.text || '').slice(0, 40)}" has no matching transcript words`); return; }
      seg.source = { start: snapped.start, end: snapped.end };
      seg.transcript_text = snapped.words.map(w => w.w).join(' ');
      seg.voice_status = 'n/a';
      dialogueWords.push(...snapped.words);
    } else {
      seg.kind = 'narration';
      seg.text = String(seg.text || '').trim();
      if (!seg.text) return;
    }
    segs.push(seg);
  });
  const narrWords = segs.filter(g => g.kind === 'narration').reduce((a, g) => a + g.text.split(/\s+/).length, 0);
  const est = narrWords / wps + segs.filter(g => g.kind === 'dialogue').reduce((a, g) => a + (g.source.end - g.source.start), 0) + segs.length * 0.12;
  if (est < minS * 0.8) problems.push(`too short: about ${Math.round(est)} s, needs ${minS}-${maxS} s`);
  if (est > maxS * 1.2) problems.push(`too long: about ${Math.round(est)} s, needs ${minS}-${maxS} s`);
  if (!segs.length || segs[0].kind !== 'narration' && !(segs[0].text || '').length) problems.push('missing opening hook');
  short.rewrites = short.rewrites || 0;
  if (problems.length && short.rewrites < maxRewrites) {
    short.status = 'rewrite'; short.rewrites += 1; short.rewrite_feedback = problems.join('; ');
    addEvent(job, 'script', `${short.short_id}: rewriting (${short.rewrite_feedback})`, 'warn');
    return;
  }
  if (problems.length) addEvent(job, 'script', `${short.short_id}: accepted with issues: ${problems.join('; ')}`, 'warn');
  delete short.rewrite_feedback;
  short.script = { segments: segs, est_duration_sec: round(est, 1), narration_words: narrWords };
  short.title = String(sc.title || short.title || '').slice(0, 100);
  short.description = sc.description || '';
  short.hashtags = (sc.hashtags || ['#Shorts']).slice(0, 6);
  short.emphasis_words = (sc.emphasis_words || []).slice(0, 20);
  short.dialogue_words = dialogueWords.map(w => ({ w: w.w, s: w.s, e: w.e, sp: w.sp }));
  short.status = 'scripted';
  addEvent(job, 'script', `${short.short_id}: script ready, about ${Math.round(est)} s, ${segs.length} segments`);
});
const again = job.shorts.some(s => s.status === 'rewrite');
return [{ json: { ...job, _again: again } }];
