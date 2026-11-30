//@include common
const max = ($('Start').first().json.config.render || {}).max_polls || 120;
return pollStep('Wait For Rendi', max, res => {
  const e = errorOf(res);
  if (e) return { state: 'pending', error: e };
  const s = String(res.status || '').toUpperCase();
  if (s === 'SUCCESS') {
    const o = (res.output_files || {}).out_1 || {};
    return o.storage_url ? { state: 'done', result: { url: o.storage_url, seconds: res.total_processing_seconds || null } } : { state: 'failed', error: 'Rendi finished without an output file' };
  }
  if (s === 'FAILED') return { state: 'failed', error: res.error_message || res.error_status || 'FFmpeg command failed' };
  return { state: 'pending' };
});
