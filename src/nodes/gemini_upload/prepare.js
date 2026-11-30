//@include common
// Input items: { ref, url, mime, size_bytes, display_name, poll_interval_sec, max_polls }
return $input.all().map((it, i) => ({
  json: {
    ref: it.json.ref, url: it.json.url, mime: it.json.mime || 'video/mp4',
    size_bytes: it.json.size_bytes || null,
    display_name: String(it.json.display_name || it.json.ref || 'vidgen').slice(0, 120),
    poll_interval_sec: it.json.poll_interval_sec || 10, max_polls: it.json.max_polls || 90,
  },
  pairedItem: { item: i },
}));
