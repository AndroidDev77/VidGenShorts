// ---- Director tools (shared by Init/Run Tools) ----
const DIRECTOR_TOOLS = [
  { name: 'search_shots', description: 'Search the shot log of the source video. Returns shots with exact timestamps, visible characters, framing (subject_x/subject_y) and audio type.',
    parameters: { type: 'object', properties: {
      query: { type: 'string', description: 'Keywords describing what should be visible' },
      characters: { type: 'array', items: { type: 'string' }, description: 'Character ids that should be visible' },
      start_after: { type: 'number' }, end_before: { type: 'number' },
      limit: { type: 'integer', description: 'Max results (default 12)' } }, required: ['query'] } },
  { name: 'get_shots_in_range', description: 'List logged shots overlapping a time range of the source (seconds).',
    parameters: { type: 'object', properties: { start: { type: 'number' }, end: { type: 'number' } }, required: ['start', 'end'] } },
  { name: 'search_transcript', description: 'Find what was said, with exact timestamps and speakers.',
    parameters: { type: 'object', properties: { query: { type: 'string' }, start_after: { type: 'number' }, end_before: { type: 'number' } }, required: ['query'] } },
  { name: 'get_events', description: 'Get story events by id, or all events involving a character.',
    parameters: { type: 'object', properties: { event_ids: { type: 'array', items: { type: 'string' } }, character: { type: 'string' } } } },
  { name: 'submit_edit_plan', description: 'Submit the final footage plan for the requested segments. Returns validation errors to fix, or "accepted".',
    parameters: { type: 'object', properties: {
      segments: { type: 'array', items: { type: 'object', properties: {
        seg_id: { type: 'string' },
        shots: { type: 'array', items: { type: 'object', properties: {
          shot_id: { type: 'string' }, in: { type: 'number', description: 'source start second' }, out: { type: 'number', description: 'source end second' },
          crop: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, zoom: { type: 'number' }, x_end: { type: 'number' } } },
          transition: { type: 'string', enum: ['cut', 'fade'] },
          keep_sfx: { type: 'boolean', description: 'keep source sound louder under narration (impacts, crashes, laughter)' },
          note: { type: 'string' } }, required: ['in', 'out'] } } }, required: ['seg_id', 'shots'] } },
      pacing_notes: { type: 'string' } }, required: ['segments'] } },
];

function tokens(s) { return String(s || '').toLowerCase().split(/[^a-z0-9']+/).filter(t => t.length > 2); }

function runDirectorTool(name, args, ctx) {
  const { story, transcript, sourceDur } = ctx;
  args = args || {};
  const inRange = (s, e) => (args.start_after === undefined || e >= +args.start_after) && (args.end_before === undefined || s <= +args.end_before);
  const shotOut = s => ({ shot_id: s.id, start: s.start, end: s.end, desc: s.desc, characters: s.characters, shot: s.shot, subject_x: s.subject_x, subject_y: s.subject_y, audio: s.audio, sfx: s.sfx || null });
  if (name === 'search_shots') {
    const q = tokens(args.query);
    const chars = new Set(args.characters || []);
    const names = Object.fromEntries((story.characters || []).map(c => [c.id, `${c.name} ${(c.aliases || []).join(' ')}`.toLowerCase()]));
    const scored = (story.shots || []).filter(s => inRange(s.start, s.end)).map(s => {
      const hay = `${s.desc} ${(s.characters || []).map(c => names[c] || c).join(' ')} ${s.sfx || ''} ${s.shot || ''}`.toLowerCase();
      let score = q.reduce((a, t) => a + (hay.includes(t) ? 1 : 0), 0);
      if (chars.size) score += (s.characters || []).filter(c => chars.has(c)).length * 1.5;
      score += (s.visual_interest || 0) * 0.1;
      return { s, score };
    }).filter(x => x.score > 0.5).sort((a, b) => b.score - a.score).slice(0, clamp(+args.limit || 12, 1, 30));
    return { results: scored.map(x => shotOut(x.s)), total_shots_logged: (story.shots || []).length };
  }
  if (name === 'get_shots_in_range') {
    return { results: (story.shots || []).filter(s => s.end >= +args.start && s.start <= +args.end).slice(0, 40).map(shotOut) };
  }
  if (name === 'search_transcript') {
    const q = tokens(args.query);
    const res = (transcript.utterances || []).filter(u => inRange(u.s, u.e)).map(u => ({ u, score: q.reduce((a, t) => a + (u.text.toLowerCase().includes(t) ? 1 : 0), 0) }))
      .filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 12).map(x => ({ start: x.u.s, end: x.u.e, speaker: x.u.sp, text: x.u.text }));
    return { results: res };
  }
  if (name === 'get_events') {
    let ev = story.events || [];
    if (args.event_ids && args.event_ids.length) ev = ev.filter(e => args.event_ids.includes(e.id));
    else if (args.character) ev = ev.filter(e => (e.characters || []).includes(args.character));
    return { results: ev.slice(0, 40) };
  }
  return { error: `unknown tool ${name}` };
}

// Validates a submitted plan. Returns { errors[], segments{} } with crops filled from the shot log.
function validatePlan(args, ctx, pendingSegs) {
  const errors = [];
  const out = {};
  const byId = Object.fromEntries((ctx.story.shots || []).map(s => [s.id, s]));
  const segMap = Object.fromEntries((args.segments || []).map(s => [s.seg_id, s]));
  pendingSegs.forEach(seg => {
    const p = segMap[seg.seg_id];
    if (!p || !Array.isArray(p.shots) || !p.shots.length) { errors.push(`${seg.seg_id}: no shots given`); return; }
    const shots = [];
    p.shots.forEach((s, k) => {
      const i = +s.in, o = +s.out;
      if (!(o > i) || i < 0 || o > ctx.sourceDur + 0.01) { errors.push(`${seg.seg_id} shot ${k + 1}: invalid range ${s.in}-${s.out} (source is ${ctx.sourceDur}s)`); return; }
      const logged = s.shot_id && byId[s.shot_id];
      const crop = { x: 0.5, y: 0.45, zoom: 1, ...(logged ? { x: logged.subject_x, y: logged.subject_y } : {}), ...(s.crop || {}) };
      shots.push({ shot_id: s.shot_id || null, in: round(i, 3), out: round(o, 3), crop, transition: s.transition === 'fade' ? 'fade' : 'cut', keep_sfx: Boolean(s.keep_sfx), note: s.note || '' });
    });
    const total = shots.reduce((a, s) => a + (s.out - s.in), 0);
    if (seg.kind === 'narration' && total < seg.duration * 0.8) errors.push(`${seg.seg_id}: shots total ${total.toFixed(1)}s but the narration lasts ${seg.duration.toFixed(1)}s; add footage`);
    if (seg.kind === 'narration' && shots.some(s => s.out - s.in < 0.8)) errors.push(`${seg.seg_id}: shots under 0.8s flash too fast`);
    if (seg.kind === 'dialogue' && total < (seg.source.end - seg.source.start) * 0.8) errors.push(`${seg.seg_id}: cutaway shots must cover the ${(seg.source.end - seg.source.start).toFixed(1)}s dialogue`);
    out[seg.seg_id] = { shots, notes: p.note || '' };
  });
  return { errors, segments: out };
}

// Deterministic fallback when the model cannot produce a valid plan: walk the storyline's events.
function autoPlan(seg, ctx, used) {
  const events = (ctx.story.events || []).filter(e => (ctx.eventIds || []).includes(e.id));
  const want = seg.kind === 'dialogue' ? 0 : seg.duration;
  if (seg.kind === 'dialogue') return { shots: [{ in: seg.source.start, out: seg.source.end, crop: { x: 0.5, y: 0.45, zoom: 1 }, transition: 'cut', note: 'auto: speaker' }], notes: 'auto' };
  const q = tokens(`${seg.visual_intent || ''} ${seg.text || ''}`);
  const cands = (ctx.story.shots || []).filter(s => events.some(e => s.end >= e.start && s.start <= e.end) && !used.has(s.id))
    .map(s => ({ s, score: q.reduce((a, t) => a + (String(s.desc).toLowerCase().includes(t) ? 1 : 0), 0) })).sort((a, b) => b.score - a.score);
  const shots = [];
  let total = 0;
  for (const c of cands) {
    if (total >= want) break;
    used.add(c.s.id);
    shots.push({ shot_id: c.s.id, in: c.s.start, out: Math.max(c.s.end, c.s.start + 1.5), crop: { x: c.s.subject_x, y: c.s.subject_y, zoom: 1 }, transition: 'cut', note: 'auto' });
    total += Math.max(c.s.end - c.s.start, 1.5);
  }
  if (!shots.length && events.length) shots.push({ in: events[0].start, out: Math.min(events[0].start + want, ctx.sourceDur), crop: { x: 0.5, y: 0.45, zoom: 1 }, transition: 'cut', note: 'auto' });
  return { shots, notes: 'auto' };
}
// ---- end director tools ----
