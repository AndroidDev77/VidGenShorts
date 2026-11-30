//@include common
// Asks the model to pick self-contained storylines that can be told as narrated Shorts.
const job = $input.first().json;
const ai = job.config.ai.story;
const sh = job.config.shorts;
const want = Math.max(1, Number(job.input.max_shorts) || sh.max_shorts);
const n = Math.ceil(want * (sh.candidates_multiplier || 2));
const minS = job.input.target_min_sec || sh.target_min_sec, maxS = job.input.target_max_sec || sh.target_max_sec;
const s = job.story;
const compact = {
  summary: s.summary, genre: s.genre, tone: s.tone, characters: s.characters, relationships: s.relationships, conflicts: s.conflicts,
  events: s.events.map(e => ({ id: e.id, start: e.start, end: e.end, kind: e.kind, importance: e.importance, characters: e.characters, summary: e.summary, emotion: e.emotion, key_quote: e.key_quote })),
};
const quotes = (job.transcript.utterances || []).filter(u => u.text && u.text.split(' ').length >= 4).map(u => `[${u.s}-${u.e}] ${u.sp}: ${u.text}`).join('\n').slice(0, 120000);
const system = `You are a showrunner who turns long videos into narrated YouTube Shorts (${minS}-${maxS} seconds each). A narrator explains the story over original footage, and the best original lines of dialogue are kept and played at full volume.
Only use events that exist in the story map. Storylines may combine events from non-consecutive parts of the video, but must be understandable on their own.`;
const prompt = `Story map:
${JSON.stringify(compact)}

Dialogue with timestamps (seconds):
${quotes}

Propose ${n} different storylines, each a distinct story (avoid overlapping the same events where possible). Score them honestly.
Return JSON: {"storylines":[{"id":"st1","title":string,"logline":string,"event_ids":["e3","e7"],"source_ranges":[{"start":number,"end":number}],"hook":"the opening line idea that grabs attention in under 2 seconds","suspense":string,"payoff":string,"key_dialogue":[{"start":number,"end":number,"speaker":string,"text":string,"why":string}],"standalone_score":0-100,"engagement_score":0-100,"scores":{"hook":0-100,"emotion":0-100,"conflict":0-100,"clarity":0-100,"payoff":0-100},"reason":string,"target_duration_sec":number}]}
key_dialogue lists 1-3 original lines worth hearing verbatim (2-8 s each) with exact transcript timestamps.${job.input.notes ? `\nCreator notes: ${job.input.notes}` : ''}`;
const pricing = job.config.pricing.llm[ai.model] || job.config.pricing.llm.default;
return [{ json: { ref: 'storylines', provider: ai.provider, model: ai.model, system, messages: [{ role: 'user', parts: [{ text: prompt }] }], json: true, max_output_tokens: 16000, pricing } }];
