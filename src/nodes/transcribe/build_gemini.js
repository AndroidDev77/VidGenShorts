//@include common
// One Gemini request per time window (transcription.gemini.chunk_minutes), so long sources stay within
// the output-token limit. Each window is clipped with videoMetadata offsets.
const job = $input.first().json;
const g = job.config.transcription.gemini || {};
const dur = job.source.duration_sec || 0;
const chunk = Math.max(60, (g.chunk_minutes || 20) * 60);
const uri = job.source.youtube_id ? `https://www.youtube.com/watch?v=${job.source.youtube_id}` : job.source.gemini_file_uri;
const pricing = (job.config.pricing.llm || {})[g.model] || job.config.pricing.llm.default;
const lang = job.input.language && job.input.language !== 'auto' ? `The spoken language is ${job.input.language}.` : 'Detect the spoken language.';
const system = `You are a verbatim transcriber for video editing. Transcribe every spoken word exactly as said, including filler words (um, uh, like) and false starts. Never summarise, translate or invent speech. ${lang}
Timestamps are seconds from the very start of the full source video (not from the start of the clip you are given), as numbers with one decimal.`;
const windows = [];
for (let s = 0; s < Math.max(dur, 1); s += chunk) windows.push([s, dur ? Math.min(dur, s + chunk) : null]);
const items = windows.map(([s, e], k) => ({ json: {
  ref: `w${k}`, provider: 'gemini', model: g.model || 'gemini-2.5-flash', system, json: true,
  max_output_tokens: g.max_output_tokens || 60000, media_resolution: g.media_resolution || 'MEDIA_RESOLUTION_LOW', pricing,
  messages: [{ role: 'user', parts: [
    { media: { kind: 'file_uri', uri, mime: job.source.youtube_id ? undefined : 'video/mp4', start_sec: windows.length > 1 ? s : undefined, end_sec: windows.length > 1 && e !== null ? e : undefined } },
    { text: `Transcribe the speech${windows.length > 1 ? ` between ${round(s, 1)}s and ${round(e, 1)}s of the source` : ''}.
Split it into utterances of at most about 12 seconds, starting a new one whenever the speaker changes.
Label speakers A, B, C… consistently by voice. Also list clearly audible non-speech sounds that matter to the story (gunshot, door slam, laughter, crash).
Return JSON: {"language":"en","utterances":[{"s":12.3,"e":15.8,"sp":"A","text":"exact words"}],"audio_events":[{"s":20.1,"e":20.6,"label":"door slam"}]}
Return {"utterances":[]} if nobody speaks.` },
  ] }],
  _window: [s, e],
} }));
return items;
