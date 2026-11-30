//@include common
// Pairs each downloaded file with its upload session.
return $input.all().map((it, i) => {
  const req = pick('Attach Upload URL', i).json;
  const err = req.error || errorOf(it.json) || (!it.binary || !it.binary.data ? 'download failed' : null);
  return { json: { ...req, error: err }, binary: it.binary, pairedItem: { item: i } };
});
