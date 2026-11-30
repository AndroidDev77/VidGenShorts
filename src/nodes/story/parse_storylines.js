//@include common
// Ranks storylines and creates one Short per selected storyline.
const job = clone($('Parse Story Map').first().json);
const r = $input.first().json || {};
addCost(job, { stage: 'story', provider: r.provider, item: 'storylines', usd: r.cost_usd || 0, qty: (r.usage || {}).input || 0, unit: 'input_tokens' });
const list = (r.json && r.json.storylines) || [];
const sh = job.config.shorts;
const want = Math.max(1, Number(job.input.max_shorts) || sh.max_shorts);
const evIds = new Set(job.story.events.map(e => e.id));
const dur = job.source.duration_sec || 1e9;
const valid = list.map(s => ({
  ...s,
  event_ids: (s.event_ids || []).filter(id => evIds.has(id)),
  source_ranges: (s.source_ranges || []).filter(x => +x.end > +x.start && +x.start >= 0 && +x.start < dur),
  key_dialogue: (s.key_dialogue || []).filter(d => +d.end > +d.start && +d.end - +d.start <= 15 && +d.start < dur),
  rank_score: round(0.6 * (+s.engagement_score || 0) + 0.4 * (+s.standalone_score || 0), 1),
})).filter(s => s.event_ids.length || s.source_ranges.length);
if (!r.ok || !valid.length) {
  haltJob(job, 'story', 'no_storylines', `No usable storylines were found: ${r.error || 'the model returned none that match the story map'}.`);
  return [{ json: job }];
}
valid.sort((a, b) => b.rank_score - a.rank_score);
const minScore = sh.min_score || 0;
const chosen = valid.filter(s => s.rank_score >= minScore).slice(0, want);
if (!chosen.length) chosen.push(valid[0]);
job.story.storylines = valid;
job.shorts = chosen.map((s, k) => ({
  short_id: `sh${String(k + 1).padStart(2, '0')}`, storyline_id: s.id, rank: k + 1, status: 'planned', attempts: 0,
  storyline: s, engagement_score: Math.round(s.engagement_score || 0), title: s.title,
  qc: { iterations: [], passed: null }, review: { decision: null }, downstream: [],
}));
addEvent(job, 'story', `Selected ${job.shorts.length} of ${valid.length} storylines: ${chosen.map(s => `${s.title} (${s.rank_score})`).join('; ')}`);
return [{ json: job }];
