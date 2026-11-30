//@include common
// Normalises an ElevenLabs Scribe transcript.
const job = clone($('Prepare Transcription').first().json);
delete job._route; delete job._aai_body;
const res = $input.first().json || {};
const err = errorOf(res);
if (err || !res.words) {
  haltJob(job, 'transcribe', 'transcription_failed', `Transcription failed: ${err || 'no words returned'}`);
  return [{ json: job }];
}
const words = res.words.filter(w => w.type === 'word').map(w => ({ w: w.text, s: round(w.start, 3), e: round(w.end, 3), sp: w.speaker_id || null }));
const audioEvents = res.words.filter(w => w.type === 'audio_event').map(w => ({ label: w.text, s: round(w.start, 2), e: round(w.end, 2) }));
const utterances = [];
words.forEach(w => {
  const u = utterances[utterances.length - 1];
  if (u && u.sp === w.sp && w.s - u.e < 1.5) { u.e = w.e; u.text += ' ' + w.w; }
  else utterances.push({ sp: w.sp, s: w.s, e: w.e, text: w.w });
});
const dur = job.source.duration_sec || (words.length ? words[words.length - 1].e : 0);
job.transcript = { provider: 'elevenlabs', language: res.language_code || null, duration_sec: dur, text: res.text || '', words, utterances, audio_events: audioEvents };
addCost(job, { stage: 'transcribe', provider: 'elevenlabs', item: 'transcript', qty: round(dur / 3600, 4), unit: 'hour', unit_usd: job.config.pricing.elevenlabs_stt_per_hour });
addEvent(job, 'transcribe', `Transcript: ${words.length} words, ${audioEvents.length} audio events`);
return [{ json: job }];
