//@include common
// Normalises an AssemblyAI transcript: words {w,s,e,sp} in seconds, utterances, text.
const job = clone($('Prepare Transcription').first().json);
delete job._route; delete job._aai_body;
const st = $input.first().json;
const res = st.result || {};
if (st.state !== 'done' || errorOf(res)) {
  haltJob(job, 'transcribe', 'transcription_failed', `Transcription failed: ${st.error || errorOf(res) || 'unknown error'}`);
  return [{ json: job }];
}
const words = (res.words || []).map(w => ({ w: w.text, s: round(w.start / 1000, 3), e: round(w.end / 1000, 3), sp: w.speaker || null }));
const utterances = (res.utterances || []).map(u => ({ sp: u.speaker, s: round(u.start / 1000, 2), e: round(u.end / 1000, 2), text: u.text }));
const dur = res.audio_duration || job.source.duration_sec || 0;
job.transcript = { provider: 'assemblyai', id: res.id, language: res.language_code || null, duration_sec: dur, text: res.text || '', words, utterances };
addCost(job, { stage: 'transcribe', provider: 'assemblyai', item: 'transcript', qty: round(dur / 3600, 4), unit: 'hour', unit_usd: job.config.pricing.assemblyai_per_hour });
addEvent(job, 'transcribe', `Transcript: ${words.length} words, ${utterances.length} utterances`);
return [{ json: job }];
