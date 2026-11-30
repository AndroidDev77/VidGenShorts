//@include common
return $input.all().map((it, i) => {
  const req = pick('Attach Captions', i).json;
  const err = errorOf(it.json) || (!it.binary || !it.binary.data ? 'FFmpeg produced no file' : null);
  return { json: { short_id: req.short_id, tag: req.tag, state: err ? 'failed' : 'done', error: err, folder: req.folder }, binary: it.binary, pairedItem: { item: i } };
});
