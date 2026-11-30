//@include common
const max = $('Prepare Transcription').first().json.config.transcription.max_polls || 180;
return pollStep('Wait For Transcript', max, res => {
  const e = errorOf(res);
  if (e) return { state: 'pending', error: e };
  if (res.status === 'completed') return { state: 'done', result: res };
  if (res.status === 'error') return { state: 'failed', error: res.error || 'AssemblyAI error' };
  return { state: 'pending' };
});
