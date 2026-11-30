//@include common
// One multimodal review request per rendered Short: the reviewer watches the video and compares it
// with the script and the edit decision list.
const job = $('Start').first().json;
const ai = job.config.ai.qc;
let uploads = [];
try { uploads = $('Upload Shorts To Gemini').all().map(i => i.json); } catch (e) { uploads = []; }
const pricing = job.config.pricing.llm[ai.model] || job.config.pricing.llm.default;
const out = [];
(job.shorts || []).filter(s => s.status === 'rendered').forEach(short => {
  const up = uploads.find(u => u.ref === short.short_id);
  const edl = short.timeline || { video: [], narration: [], captions: [], source_audio: [] };
  const segRows = short.script.segments.map(g => {
    const clips = edl.video.filter(c => c.seg_id === g.seg_id);
    if (!clips.length) return null;
    const t0 = clips[0].start, t1 = clips[clips.length - 1].start + clips[clips.length - 1].dur;
    return `${g.seg_id} [${t0.toFixed(1)}-${t1.toFixed(1)}s] ${g.kind.toUpperCase()}${g.kind === 'dialogue' ? ` (original line from ${g.source.start}s)` : ''}: "${g.text}" | should show: ${g.visual_intent || '-'} | clips: ${clips.map(c => `${c.id}@${c.start.toFixed(1)}s src ${c.in}s crop x=${c.crop.x}`).join(', ')}`;
  }).filter(Boolean).join('\n');
  const story = job.story;
  const facts = story.events.filter(e => short.storyline.event_ids.includes(e.id)).map(e => `${e.id}: ${e.summary}`).join('\n');
  const system = `You are a strict YouTube Shorts quality reviewer. You watch the finished video and check it against the script, the edit list and the true story facts. Report only problems you can see or hear. Every fix must target one segment or clip so it can be corrected without remaking the whole Short.`;
  const prompt = `Review this ${edl.duration ? edl.duration.toFixed(1) : '?'}-second Short: "${short.title}".

True story facts (from the source):
${facts}
Characters: ${story.characters.map(c => `${c.id} ${c.name} (${c.visual || ''})`).join('; ')}

Edit list (timeline seconds):
${segRows}

Check: narrative accuracy against the facts, storytelling (hook in the first 2 s, progression, payoff), pacing, whether the footage matches what the narrator says at each moment, caption accuracy and readability, audio/video sync, audio mix (narration intelligible, original dialogue audible, no clipping), and 9:16 framing (faces not cut off).

Return JSON:
{"scores":{"narrative_accuracy":0-10,"storytelling":0-10,"pacing":0-10,"visual_relevance":0-10,"caption_accuracy":0-10,"av_sync":0-10,"audio_mix":0-10,"framing":0-10},
 "overall":0-100,
 "issues":[{"severity":"high|medium|low","type":"wrong_footage|narration_error|caption_error|timing|audio_mix|framing|pacing","seg_id":"g03","clip_id":"v05","at_sec":number,"description":string,
   "fix":{"action":"replace_footage","feedback":"what should be shown instead"}
       | {"action":"rewrite_line","text":"corrected narration line"}
       | {"action":"adjust_crop","clip_id":"v05","x":0..1,"zoom":1..2}
       | {"action":"adjust_audio","seg_id":"g04","source_gain":0..1}
       | {"action":"fix_caption","word":"as shown","correct":"correct spelling"}
       | {"action":"none"}}],
 "summary":string}`;
  const parts = [];
  if (up && up.ok) parts.push({ media: { kind: 'file_uri', uri: up.file_uri, mime: 'video/mp4' } });
  parts.push({ text: up && up.ok ? prompt : `${prompt}\n\nNOTE: the video could not be attached (${(up && up.error) || 'reviewer cannot watch video'}); review the edit list only and keep scores conservative.` });
  out.push({ json: { ref: short.short_id, provider: ai.provider, model: ai.model, system, messages: [{ role: 'user', parts }], json: true, max_output_tokens: ai.max_output_tokens || 8000, media_resolution: ai.media_resolution, pricing } });
});
return out.length ? out : [{ json: { ref: '_none', _none: true } }];
