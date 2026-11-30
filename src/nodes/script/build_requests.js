//@include common
// One scriptwriting request per Short that needs a script.
const job = $input.first().json;
const ai = job.config.ai.script;
const sh = job.config.shorts;
const minS = job.input.target_min_sec || sh.target_min_sec, maxS = job.input.target_max_sec || sh.target_max_sec;
const wps = job.config.voice.words_per_second || 2.6;
const pricing = job.config.pricing.llm[ai.model] || job.config.pricing.llm.default;
const s = job.story;
const chars = s.characters.map(c => `${c.id} ${c.name}: ${c.role || ''}; ${c.personality || ''}; wants ${c.motivations || '?'}`).join('\n');
const out = [];
(job.shorts || []).forEach(short => {
  if (!['planned', 'rewrite'].includes(short.status)) return;
  const st = short.storyline;
  const evs = s.events.filter(e => st.event_ids.includes(e.id));
  const ranges = st.source_ranges.length ? st.source_ranges : evs.map(e => ({ start: e.start, end: e.end }));
  const utter = (job.transcript.utterances || []).filter(u => ranges.some(r => u.e >= r.start - 5 && u.s <= r.end + 5))
    .map(u => `[${u.s}-${u.e}] ${u.sp}: ${u.text}`).join('\n').slice(0, 40000);
  const target = clamp(st.target_duration_sec || (minS + maxS) / 2, minS, maxS);
  const system = `You write narration for YouTube Shorts that retell a story using the original footage. Voice: vivid, specific, spoken English, present tense where it helps tension. No greetings, no "in this video", no channel talk, no questions to the audience at the end.
Every claim must be supported by the story map or dialogue; never invent events, names or motives.`;
  const prompt = `Storyline: ${st.title}
Logline: ${st.logline}
Hook idea: ${st.hook}
Suspense: ${st.suspense || ''}
Payoff: ${st.payoff}

Characters:
${chars}

Events in this storyline (seconds in source):
${evs.map(e => `${e.id} [${e.start}-${e.end}] (${e.kind}) ${e.summary}${e.key_quote ? ` | quote: "${e.key_quote}"` : ''}`).join('\n')}

Candidate original dialogue (keep 1-3 of the strongest, verbatim, 2-8 s each):
${(st.key_dialogue || []).map(d => `[${d.start}-${d.end}] ${d.speaker}: ${d.text}`).join('\n') || '(none suggested)'}

Transcript around these events:
${utter}

Write a ${target}-second Short (${minS}-${maxS} s allowed). Narration is read at about ${wps} words per second.
Structure: a hook in the first sentence (under 2 seconds, no setup), then rising tension, a turn, and a satisfying payoff in the last segment.
Alternate narration with original dialogue where the dialogue lands harder than narration would.
${short.rewrite_feedback ? `\nFix these problems from the previous draft: ${short.rewrite_feedback}\n` : ''}
Return JSON:
{"title": "YouTube title under 70 characters, no hashtags",
 "description": "2-3 sentence YouTube description",
 "hashtags": ["#Shorts", ...up to 5],
 "emphasis_words": ["words to highlight in captions"],
 "segments": [
   {"seg_id":"g01","kind":"narration","beat":"hook|setup|rising|turn|climax|payoff","text":"narration line","visual_intent":"what the viewer should be seeing","characters":["c1"]},
   {"seg_id":"g02","kind":"dialogue","beat":"...","source":{"start":number,"end":number},"speaker":"c2","text":"exact words spoken","visual_intent":"..."}
 ]}
Narration segments are 1-2 sentences each (4-10 per Short).`;
  out.push({ json: { ref: short.short_id, provider: ai.provider, model: ai.model, system, messages: [{ role: 'user', parts: [{ text: prompt }] }], json: true, max_output_tokens: ai.max_output_tokens || 8000, pricing } });
});
if (!out.length) return [{ json: { ref: '_none', _none: true } }];
return out;
