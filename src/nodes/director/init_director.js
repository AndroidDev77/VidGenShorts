//@include common
//@include director_tools
// Starts one tool-calling conversation per Short whose footage still needs choosing.
const job = clone($input.first().json);
job.stage = 'direct'; job.status = 'directing';
const ai = job.config.ai.director;
const s = job.story;
const convs = [];
(job.shorts || []).forEach(short => {
  if (!short.script || ['failed', 'rejected', 'approved'].includes(short.status)) return;
  const segs = short.script.segments.map(g => ({
    ...g, duration: g.kind === 'narration' ? (((short.voice || {}).segments || {})[g.seg_id] || {}).duration || 0 : round(g.source.end - g.source.start, 3),
  }));
  const pending = segs.filter(g => g.direction_status !== 'done' && (g.kind === 'dialogue' || g.duration > 0));
  if (!pending.length) return;
  const st = short.storyline;
  const chars = s.characters.map(c => `${c.id} ${c.name}: looks like ${c.visual || '?'}`).join('\n');
  const evs = s.events.filter(e => st.event_ids.includes(e.id)).map(e => `${e.id} [${e.start}-${e.end}] ${e.summary}`).join('\n');
  const fixed = segs.filter(g => g.direction_status === 'done').map(g => `${g.seg_id}: already edited`).join('\n');
  const system = `You are the film editor for a narrated YouTube Short built only from original source footage.
For each script segment choose source shots so the picture always matches what the narrator is saying at that moment, using the tools to find exact timestamps. Never pick footage you have not looked up.
Editing rules:
- Narration segments: 1-4 shots, each 1.2-4 s, total at least the segment duration. Prefer close-ups and reactions for emotion, wide shots to establish place, action shots for events.
- Dialogue segments play the original line at full volume. Give one shot of the speaker covering the line, or the speaker then a reaction cutaway (J/L cut).
- Framing for 9:16: set crop.x to the horizontal centre of the subject (0-1) from the shot log; zoom 1-1.6; set x_end different from x only for a slow pan across the subject.
- Use "fade" only for time jumps; otherwise "cut". Mark keep_sfx for impactful sounds (crashes, slams, laughter, gunshots) under narration.
- Pace: faster cuts in the hook and climax, longer holds for emotional beats.
When done, call submit_edit_plan once with every requested segment. If it returns errors, fix them and submit again.`;
  const prompt = `Short: "${short.title}" (${st.logline})
Characters:
${chars}
Storyline events (source seconds):
${evs}
${fixed ? `\nSegments already edited (do not resubmit):\n${fixed}\n` : ''}
Segments to edit, in order:
${pending.map(g => g.kind === 'narration'
    ? `${g.seg_id} NARRATION ${g.duration.toFixed(2)}s [${g.beat}] "${g.text}" | show: ${g.visual_intent || ''}`
    : `${g.seg_id} DIALOGUE ${g.duration.toFixed(2)}s source ${g.source.start}-${g.source.end} ${g.speaker || ''}: "${g.text}" | show: ${g.visual_intent || ''}`).join('\n')}
${short.direction_feedback ? `\nReviewer feedback to fix:\n${short.direction_feedback}` : ''}`;
  convs.push({
    short_id: short.short_id, turns: 0, done: false, result: null, last_errors: [],
    pending_segs: pending.map(g => ({ seg_id: g.seg_id, kind: g.kind, duration: g.duration, source: g.source || null, text: g.text, visual_intent: g.visual_intent })),
    request: { provider: ai.provider, model: ai.model, system, max_output_tokens: ai.max_output_tokens || 8000, effort: ai.effort, pricing: job.config.pricing.llm[ai.model] || job.config.pricing.llm.default },
    messages: [{ role: 'user', parts: [{ text: prompt }] }],
  });
});
addEvent(job, 'direct', `Director working on ${convs.length} Short(s)`);
return [{ json: { job, convs, turn: 0, all_done: convs.length === 0 } }];
