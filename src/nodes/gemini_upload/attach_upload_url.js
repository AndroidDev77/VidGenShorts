//@include common
// Reads the resumable-upload session URL from the response headers of the start request.
return $input.all().map((it, i) => {
  const req = pick('Prepare Upload', i).json;
  const h = (it.json && it.json.headers) || {};
  const url = h['x-goog-upload-url'] || h['X-Goog-Upload-URL'];
  return { json: { ...req, upload_url: url || null, error: url ? null : (errorOf(it.json) || `no upload URL (HTTP ${it.json.statusCode})`) }, pairedItem: { item: i } };
});
