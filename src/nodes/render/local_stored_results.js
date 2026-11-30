//@include common
// Local storage: the render stays where FFmpeg wrote it; nothing is uploaded.
return $input.all().map((it, i) => {
  const req = pick('Attach Captions', i).json;
  const r = it.json || {};
  const err = r.error ? errorOf(r) : (r.exitCode ? `FFmpeg failed: ${String(r.stderr || '').slice(-400)}` : (!String(r.stdout || '').includes(req.local_output) ? 'FFmpeg produced no file' : null));
  return { json: { short_id: req.short_id, tag: req.tag, state: err ? 'failed' : 'done', error: err,
    local_path: req.local_output, poster_path: req.local_poster, captions_path: req.local_captions }, pairedItem: { item: i } };
});
