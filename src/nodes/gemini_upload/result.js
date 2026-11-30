//@include common
// Output: { ref, ok, file_uri, file_name, mime, expires_at, error }
return $input.all().map((it, i) => ({
  json: {
    ref: it.json.ref, ok: it.json.state === 'done', file_uri: it.json.file_uri, file_name: it.json.file_name,
    mime: it.json.mime, expires_at: it.json.expires_at, error: it.json.state === 'done' ? null : it.json.error,
  },
  pairedItem: { item: i },
}));
