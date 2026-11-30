//@include common
const max = ($('Start').first().json.config.render || {}).max_polls || 120;
return pollStep('Wait For Shotstack', max, res => {
  const e = errorOf(res);
  if (e) return { state: 'pending', error: e };
  const r = res.response || {};
  if (r.status === 'done') return { state: 'done', result: { url: r.url, poster: r.poster || null } };
  if (r.status === 'failed') return { state: 'failed', error: r.error || 'Shotstack render failed' };
  return { state: 'pending' };
});
