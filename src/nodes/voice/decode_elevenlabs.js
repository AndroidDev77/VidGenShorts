//@include common
// Turns ElevenLabs character alignment into word timings and keeps the base64 audio for upload.
return $input.all().map((it, i) => {
  const req = pick('Plan Voice', i).json;
  const r = it.json || {};
  const err = errorOf(r) || (!r.audio_base64 ? 'ElevenLabs returned no audio' : null);
  const al = r.alignment || r.normalized_alignment || {};
  const ch = al.characters || [], st = al.character_start_times_seconds || [], en = al.character_end_times_seconds || [];
  const words = [];
  let cur = null;
  ch.forEach((c, k) => {
    if (/\s/.test(c)) { if (cur) { words.push(cur); cur = null; } return; }
    if (!cur) cur = { w: '', s: st[k], e: en[k] };
    cur.w += c; cur.e = en[k];
  });
  if (cur) words.push(cur);
  return { json: { ...req, audio_base64: r.audio_base64 || '', words: words.map(w => ({ w: w.w, s: round(w.s, 3), e: round(w.e, 3) })), tts_duration: en.length ? en[en.length - 1] : null, error: err }, pairedItem: { item: i } };
});
