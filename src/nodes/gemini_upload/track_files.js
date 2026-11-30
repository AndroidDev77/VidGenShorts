//@include common
return $input.all().map((it, i) => {
  const req = pick('Merge Binary', i).json;
  const f = (it.json && it.json.file) || {};
  const err = req.error || errorOf(it.json) || (!f.name ? 'upload returned no file' : null);
  return {
    json: {
      ref: req.ref, mime: req.mime, poll_interval_sec: req.poll_interval_sec, max_polls: req.max_polls,
      file_name: f.name || null, file_uri: f.uri || null, expires_at: f.expirationTime || null,
      state: err ? 'failed' : (f.state === 'ACTIVE' ? 'done' : 'pending'), error: err, attempt: 0,
      status_url: f.name ? `https://generativelanguage.googleapis.com/v1beta/${f.name}` : null,
    },
    pairedItem: { item: i },
  };
});
