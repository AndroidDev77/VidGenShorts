// Accepts JSON {source_url, max_shorts, ...} or multipart with a file field.
const f = $input.first();
const b = f.json.body || {};
const q = f.json.query || {};
const v = k => (b[k] !== undefined ? b[k] : q[k]);
const id = v('production_id') || `vgs_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${Math.random().toString(36).slice(2, 8)}`;
const files = f.binary ? Object.keys(f.binary) : [];
return [{ json: {
  action: v('action') || 'new', production_id: id, short_id: v('short_id'), notes: v('notes'),
  input: { source_url: v('source_url') || v('url') || '', max_shorts: v('max_shorts'), target_min_sec: v('target_min_sec'), target_max_sec: v('target_max_sec'), notes: v('notes') || '', voice_id: v('voice_id') || '', language: v('language') || 'auto', budget_usd: v('budget_usd'), trigger: 'webhook' },
}, binary: files.length ? { data: f.binary[files[0]] } : undefined }];
