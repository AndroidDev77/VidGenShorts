//@include common
// Builds the Gemini request that maps the whole story: characters, relationships, events, conflicts and a shot log.
const job = clone($input.first().json);
delete job._upload;
const ai = job.config.ai.story;
const dur = job.source.duration_sec || job.transcript.duration_sec || 0;
const maxShots = clamp(Math.round(dur / 6), 60, ai.max_shots || 400);
const lines = (job.transcript.utterances && job.transcript.utterances.length
  ? job.transcript.utterances
  : [{ sp: '?', s: 0, e: dur, text: job.transcript.text || '' }]
).map(u => `[${fmtTs(u.s)}-${fmtTs(u.e)}] ${u.sp || '?'}: ${u.text}`).join('\n');
const events = (job.transcript.audio_events || []).slice(0, 300).map(a => `[${fmtTs(a.s)}] (${a.label})`).join('\n');
const system = `You are a story editor who studies long-form video in detail before it is cut into narrated YouTube Shorts.
Report only what is actually in the video and transcript. Never invent characters, events or dialogue. If something cannot be determined, list it under "unobservable".
All timestamps are seconds from the start of the source (numbers, not strings). The source is ${round(dur, 1)} seconds long.`;
const prompt = `Analyse the entire source${job.story_mode === 'transcript_only' ? ' (you only have the transcript; describe visuals only where the dialogue makes them certain, and set subject_x to 0.5)' : ' video and its transcript'}.
Title: ${job.source.title || 'unknown'}
${job.input.notes ? `Creator notes: ${job.input.notes}\n` : ''}
Return JSON with exactly these keys:
{
 "summary": string, "genre": string, "tone": string,
 "characters": [{"id":"c1","name":string,"aliases":[string],"role":string,"personality":string,"motivations":string,"visual":"how to recognise them on screen","speaker_labels":["transcript speaker letters"]}],
 "relationships": [{"a":"c1","b":"c2","relation":string}],
 "events": [{"id":"e1","start":number,"end":number,"summary":string,"characters":["c1"],"kind":"setup|inciting|conflict|escalation|twist|climax|resolution|aside","importance":1-5,"emotion":string,"key_quote":string|null}],
 "conflicts": [{"id":"k1","description":string,"characters":["c1"],"event_ids":["e1"],"resolution_event_id":string|null}],
 "shots": [{"id":"s001","start":number,"end":number,"desc":"what is visible","characters":["c1"],"shot":"close|medium|wide|insert|establishing","subject_x":0..1,"subject_y":0..1,"motion":"static|pan|handheld|action","audio":"dialogue|music|sfx|ambient|silence","sfx":string|null,"visual_interest":1-5}],
 "unobservable": [string]
}
Rules: events cover the whole runtime in order. "shots" is a log of up to ${maxShots} distinct, story-relevant shots (1-8 s each), spread across the whole video, favouring faces, reactions, actions and establishing shots. subject_x/subject_y give the horizontal/vertical centre of the main subject as a fraction of the frame (used to crop to 9:16).

TRANSCRIPT (speaker letters are from automatic diarisation):
${lines}
${events ? `\nAUDIO EVENTS:\n${events}` : ''}`;
const parts = [];
if (job.story_mode === 'youtube') parts.push({ media: { kind: 'file_uri', uri: job.source.youtube_watch_url } });
if (job.story_mode === 'gemini_file') parts.push({ media: { kind: 'file_uri', uri: job.source.gemini_file_uri, mime: 'video/mp4' } });
parts.push({ text: prompt });
const pricing = job.config.pricing.llm[ai.model] || job.config.pricing.llm.default;
return [{ json: {
  ref: 'story_map', provider: ai.provider, model: ai.model, system, messages: [{ role: 'user', parts }], json: true,
  max_output_tokens: ai.max_output_tokens || 32000, media_resolution: ai.media_resolution, pricing,
} }];
