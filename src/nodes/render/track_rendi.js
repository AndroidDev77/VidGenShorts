//@include common
return $input.all().map((it, i) => {
  const req = pick('Attach Captions', i).json;
  const r = it.json || {};
  const err = errorOf(r) || (!r.command_id ? 'Rendi returned no command id' : null);
  return { json: { short_id: req.short_id, tag: req.tag, id: r.command_id || null, state: err ? 'failed' : 'pending', error: err, attempt: 0, poll_interval_sec: req.poll_interval_sec, status_url: `https://api.rendi.dev/v1/commands/${r.command_id || 'none'}` }, pairedItem: { item: i } };
});
