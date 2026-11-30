// Reads ?p=<production_id>&t=<token>&s=<short_id>&k=video|download|poster from the media webhook.
const q = ($input.first().json.query) || {};
return [{ json: { _store: { op: 'load', production_id: String(q.p || '') }, req: { p: String(q.p || ''), t: String(q.t || ''), s: String(q.s || ''), k: String(q.k || 'video') } } }];
