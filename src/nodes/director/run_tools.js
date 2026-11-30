//@include common
//@include director_tools
// Executes the model's tool calls, validates submitted plans and decides whether to loop again.
const st = clone($('Turn State').first().json);
const job = st.job;
const maxTurns = job.config.ai.director.max_turns || 8;
const responses = $input.all().map(i => i.json).filter(r => r && r.ref && r.ref !== '_none');
st.convs.forEach(c => {
  if (c.done) return;
  const r = responses.find(x => x.ref === c.short_id);
  c.turns += 1;
  if (!r) { c.done = true; c.error = 'no response'; return; }
  addCost(job, { stage: 'direct', provider: r.provider, item: `director turn ${c.turns}`, short_id: c.short_id, usd: r.cost_usd || 0, qty: (r.usage || {}).input || 0, unit: 'input_tokens' });
  if (!r.ok) { c.error = r.error; if (c.turns >= maxTurns) c.done = true; return; }
  c.messages.push(r.assistant_message);
  const short = job.shorts.find(s => s.short_id === c.short_id);
  const ctx = { story: job.story, transcript: job.transcript, sourceDur: job.source.duration_sec || 1e9, eventIds: short.storyline.event_ids };
  if (!r.tool_calls || !r.tool_calls.length) {
    c.messages.push({ role: 'user', parts: [{ text: 'Use the tools to look up footage, then call submit_edit_plan.' }] });
    if (c.turns >= maxTurns) c.done = true;
    return;
  }
  const results = r.tool_calls.map(tc => {
    if (tc.name === 'submit_edit_plan') {
      const v = validatePlan(tc.args, ctx, c.pending_segs);
      if (!v.errors.length) { c.result = v.segments; c.done = true; c.pacing_notes = (tc.args || {}).pacing_notes || ''; return { id: tc.id, name: tc.name, result: 'accepted' }; }
      c.last_errors = v.errors;
      c.partial = v.segments;
      return { id: tc.id, name: tc.name, result: { status: 'rejected', errors: v.errors } };
    }
    return { id: tc.id, name: tc.name, result: runDirectorTool(tc.name, tc.args, ctx) };
  });
  c.messages.push({ role: 'tool', results });
  if (!c.done && c.turns >= maxTurns) c.done = true;
});
st.all_done = st.convs.every(c => c.done);
return [{ json: st }];
