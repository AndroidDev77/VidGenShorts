//@include common
const job = clone($('Job Ready').first().json);
const r = $input.first().json || {};
addCost(job, { stage: 'story', provider: r.provider, item: 'story_map', usd: r.cost_usd || 0, qty: (r.usage || {}).input || 0, unit: 'input_tokens' });
const m = r.json;
const dur = job.source.duration_sec || job.transcript.duration_sec || 1e9;
if (!r.ok || !m || !Array.isArray(m.events) || !m.events.length) {
  haltJob(job, 'story', 'story_analysis_failed', `Story analysis failed: ${r.error || 'the model did not return a usable story map'}${r.finish ? ` (${r.finish})` : ''}.`);
  return [{ json: job }];
}
const okRange = x => Number.isFinite(+x.start) && Number.isFinite(+x.end) && +x.end > +x.start && +x.start >= 0 && +x.start < dur;
const fix = x => ({ ...x, start: round(+x.start, 2), end: round(Math.min(+x.end, dur), 2) });
const events = m.events.filter(okRange).map(fix);
const shots = (m.shots || []).filter(okRange).map(fix).map((s, k) => ({ ...s, id: s.id || `s${String(k + 1).padStart(3, '0')}`, subject_x: clamp(+s.subject_x || 0.5, 0, 1), subject_y: clamp(+s.subject_y || 0.45, 0, 1) }));
const dropped = (m.events.length - events.length) + ((m.shots || []).length - shots.length);
job.story = {
  mode: job.story_mode, summary: m.summary || '', genre: m.genre || '', tone: m.tone || '',
  characters: m.characters || [], relationships: m.relationships || [], events, conflicts: m.conflicts || [], shots,
  unobservable: m.unobservable || [], model: r.model,
};
if (dropped) addEvent(job, 'story', `Dropped ${dropped} events/shots with invalid timestamps`, 'warn');
addEvent(job, 'story', `Story map: ${job.story.characters.length} characters, ${events.length} events, ${shots.length} shots`);
return [{ json: job }];
