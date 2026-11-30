//@include common
// Turns Gemini's utterance-level transcript into the shared {words, utterances} shape. Gemini gives
// utterance timings, so word timings inside an utterance are spread by word length (approximate).
const job = clone($('Gemini Ready?').first().json);
job._route = undefined; job._upload = undefined;
const reqs = $('Build Gemini Transcript').all().map(i => i.json);
const res = $input.all().map(i => i.json);
const failed = res.filter(r => !r.ok || !r.json);
if (failed.length) {
  haltJob(job, 'transcribe', 'transcription_failed', `Gemini transcription failed: ${failed.map(r => r.error || 'no JSON returned').join('; ')}`);
  return [{ json: job }];
}
const dur = job.source.duration_sec || 0;
const utterances = [], audioEvents = [];
let language = null;
res.forEach((r, k) => {
  const req = reqs.find(q => q.ref === r.ref) || reqs[k] || {};
  const [ws, we] = req._window || [0, null];
  const us = (r.json.utterances || []).filter(u => u && String(u.text || '').trim() && Number.isFinite(+u.s) && Number.isFinite(+u.e));
  const ev = (r.json.audio_events || []).filter(a => a && Number.isFinite(+a.s));
  // If the model answered relative to the clip, shift into source time.
  const maxE = Math.max(0, ...us.map(u => +u.e));
  const shift = ws > 0 && we !== null && maxE <= (we - ws) + 2 && us.some(u => +u.s < ws - 2) ? ws : 0;
  language = language || r.json.language || null;
  us.forEach(u => {
    let s = +u.s + shift, e = +u.e + shift;
    if (dur) { s = clamp(s, 0, dur); e = clamp(e, 0, dur); }
    if (e <= s) e = s + Math.max(0.3, String(u.text).split(/\s+/).length / 3);
    utterances.push({ sp: String(u.sp || 'A'), s: round(s, 2), e: round(e, 2), text: String(u.text).trim() });
  });
  ev.forEach(a => audioEvents.push({ label: String(a.label || 'sound'), s: round(+a.s + shift, 2), e: round((Number.isFinite(+a.e) ? +a.e : +a.s + 0.5) + shift, 2) }));
  addCost(job, { stage: 'transcribe', provider: 'gemini', item: `transcript ${r.ref}`, usd: r.cost_usd || 0, qty: (r.usage || {}).input || 0, unit: 'input_tokens' });
});
utterances.sort((a, b) => a.s - b.s);
const words = [];
utterances.forEach(u => {
  const toks = u.text.split(/\s+/).filter(Boolean);
  const weights = toks.map(t => t.replace(/[^\p{L}\p{N}']/gu, '').length + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const span = u.e - u.s;
  let t = u.s;
  toks.forEach((w, i) => {
    const d = span * weights[i] / total;
    words.push({ w, s: round(t, 3), e: round(t + d * 0.9, 3), sp: u.sp, approx: true });
    t += d;
  });
});
job.transcript = { provider: 'gemini', language, duration_sec: dur || (utterances.length ? utterances[utterances.length - 1].e : 0),
  text: utterances.map(u => u.text).join(' '), words, utterances, audio_events: audioEvents, word_timing: 'approximate' };
addEvent(job, 'transcribe', `Transcript: ${words.length} words, ${utterances.length} utterances (Gemini, word timings approximate)`);
return [{ json: job }];
