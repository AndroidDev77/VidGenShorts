//@include common
//@include director_tools
// Writes the edit plans into each Short; falls back to a deterministic plan where the model failed.
const st = clone($input.first().json);
const job = st.job;
st.convs.forEach(c => {
  const short = job.shorts.find(s => s.short_id === c.short_id);
  short.direction = short.direction || { segments: {} };
  const ctx = { story: job.story, transcript: job.transcript, sourceDur: job.source.duration_sec || 1e9, eventIds: short.storyline.event_ids };
  const used = new Set();
  let fallback = 0;
  c.pending_segs.forEach(seg => {
    let plan = (c.result && c.result[seg.seg_id]) || null;
    if (!plan && c.partial && c.partial[seg.seg_id] && c.partial[seg.seg_id].shots.length) plan = c.partial[seg.seg_id];
    if (!plan || !plan.shots.length) { plan = autoPlan(seg, ctx, used); fallback += 1; }
    short.direction.segments[seg.seg_id] = plan;
    const sg = short.script.segments.find(g => g.seg_id === seg.seg_id);
    if (sg) sg.direction_status = 'done';
  });
  short.direction.pacing_notes = c.pacing_notes || short.direction.pacing_notes || '';
  short.direction.turns = c.turns;
  delete short.direction_feedback;
  short.status = 'directed';
  addEvent(job, 'direct', `${short.short_id}: footage chosen in ${c.turns} turn(s)${c.result ? '' : ` (model plan incomplete: ${(c.last_errors || []).join('; ') || c.error || 'no plan'})`}${fallback ? `, ${fallback} segment(s) used the automatic fallback` : ''}`, c.result ? 'info' : 'warn');
});
return [{ json: job }];
