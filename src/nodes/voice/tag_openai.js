//@include common
return $input.all().map((it, i) => {
  const req = pick('Plan Voice', i).json;
  const err = errorOf(it.json) || (!it.binary || !it.binary.data ? 'OpenAI returned no audio' : null);
  return { json: { ...req, words: null, error: err }, binary: it.binary, pairedItem: { item: i } };
});
