//@include common
// One item per narration segment that still needs audio (new scripts or targeted fixes).
const job = $input.first().json;
const v = job.config.voice;
const provider = v.provider || 'elevenlabs';
const items = [];
(job.shorts || []).forEach(short => {
  if (!short.script || ['failed', 'rejected', 'approved'].includes(short.status)) return;
  const segs = short.script.segments;
  segs.forEach((g, k) => {
    if (g.kind !== 'narration' || g.voice_status === 'done') return;
    const prev = segs.slice(0, k).filter(x => x.kind === 'narration').map(x => x.text).join(' ').slice(-300);
    const next = segs.slice(k + 1).filter(x => x.kind === 'narration').map(x => x.text).join(' ').slice(0, 300);
    items.push({
      ref: `${short.short_id}:${g.seg_id}`, short_id: short.short_id, seg_id: g.seg_id, text: g.text, provider,
      voice_id: job.input.voice_id || v.voice_id,
      eleven_body: { text: g.text, model_id: v.model_id, previous_text: prev || undefined, next_text: next || undefined,
        voice_settings: { stability: v.stability, similarity_boost: v.similarity_boost, style: v.style, speed: v.speed, use_speaker_boost: true } },
      openai_body: { model: (v.openai || {}).model || 'gpt-4o-mini-tts', voice: job.input.voice_id || (v.openai || {}).voice || 'onyx', input: g.text, instructions: (v.openai || {}).instructions || '', response_format: 'mp3' },
      public_id: `narration_${short.short_id}_${g.seg_id}_${Date.now().toString(36)}`,
      folder: `${(job.config.cloudinary || {}).folder}/${job.production_id}`,
      local_path: `${prodDir(job)}/narration_${safeSeg(short.short_id)}_${safeSeg(g.seg_id)}_${Date.now().toString(36)}.mp3`,
    });
  });
});
if (!items.length) return [{ json: { _none: true, provider_index: -1 } }];
return items.map(j => ({ json: { ...j, provider_index: provider === 'openai' ? 1 : 0 } }));
