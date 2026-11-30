//@include common
const job = $('Start').first().json;
return $input.all().map((it, i) => {
  const req = pick('Attach Captions', i).json;
  const r = it.json || {};
  const id = r.response && r.response.id;
  const err = errorOf(r) || (!id ? `Shotstack rejected the timeline: ${r.message || JSON.stringify(r).slice(0, 300)}` : null);
  const s = job.config.shotstack;
  return { json: { short_id: req.short_id, tag: req.tag, id: id || null, state: err ? 'failed' : 'pending', error: err, attempt: 0, poll_interval_sec: req.poll_interval_sec, status_url: `${s.base_url}/edit/${s.env}/render/${id || 'none'}` }, pairedItem: { item: i } };
});
