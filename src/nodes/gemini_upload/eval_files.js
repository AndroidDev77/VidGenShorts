//@include common
const max = ($('Track Files').first().json.max_polls) || 90;
return pollStep('Wait For Processing', max, (res, st) => {
  const e = errorOf(res);
  if (e) return { state: 'pending', error: e };
  if (res.state === 'ACTIVE') return { state: 'done', result: { uri: res.uri } };
  if (res.state === 'FAILED') return { state: 'failed', error: (res.error && res.error.message) || 'Gemini could not process the file' };
  return { state: 'pending' };
});
