//@include common
// Stores narration URLs, real durations and word timings on each Short.
const job = clone($('Start').first().json);
const v = job.config.voice;
const p = job.config.pricing;
$input.all().forEach((it, i) => {
  let meta = null;
  try { meta = $('Decode ElevenLabs').itemMatching(i).json; } catch (e) { /* openai branch */ }
  if (!meta) { try { meta = $('Tag OpenAI Audio').itemMatching(i).json; } catch (e) { meta = pick('Plan Voice', i).json; } }
  const r = it.json || {};
  const short = job.shorts.find(s => s.short_id === meta.short_id);
  if (!short) return;
  const seg = short.script.segments.find(g => g.seg_id === meta.seg_id);
  const err = meta.error || errorOf(r) || (!r.secure_url ? 'Cloudinary upload failed' : null);
  if (err) {
    short.errors = (short.errors || []).concat(`voice ${meta.seg_id}: ${err}`);
    addEvent(job, 'voice', `${short.short_id} ${meta.seg_id}: ${err}`, 'error');
    return;
  }
  const dur = +r.duration || meta.tts_duration || 0;
  let words = meta.words;
  if (!words || !words.length) {
    // Providers without timestamps: spread words across the measured duration by character length.
    const ws = meta.text.split(/\s+/).filter(Boolean);
    const total = ws.reduce((a, w) => a + w.length + 1, 0);
    let t = 0;
    words = ws.map(w => { const d = dur * (w.length + 1) / total; const o = { w, s: round(t, 3), e: round(t + d * 0.92, 3) }; t += d; return o; });
  }
  short.voice = short.voice || { provider: meta.provider, segments: {} };
  short.voice.segments[meta.seg_id] = { url: r.secure_url, duration: round(dur, 3), words, provider: meta.provider, voice_id: meta.voice_id, text: meta.text };
  seg.voice_status = 'done';
  if (meta.provider === 'openai') addCost(job, { stage: 'voice', provider: 'openai', item: meta.seg_id, short_id: short.short_id, qty: round(dur / 60, 4), unit: 'minute', unit_usd: p.openai_tts_per_minute });
  else addCost(job, { stage: 'voice', provider: 'elevenlabs', item: meta.seg_id, short_id: short.short_id, qty: round(meta.text.length / 1000, 4), unit: '1k_chars', unit_usd: p.elevenlabs_tts_per_1k_chars });
});
job.shorts.forEach(s => {
  if (!s.script) return;
  const missing = s.script.segments.filter(g => g.kind === 'narration' && g.voice_status !== 'done');
  if (s.status === 'scripted') s.status = missing.length ? 'failed' : 'voiced';
  else if (s.status === 'fixing' && missing.length) s.status = 'failed';
  if (missing.length) addEvent(job, 'voice', `${s.short_id}: ${missing.length} narration segment(s) have no audio`, 'error');
});
addEvent(job, 'voice', 'Narration generated');
return [{ json: job }];
