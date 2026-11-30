// Reads ?p=<production_id>&t=<token>[&s=<short_id>&a=<action>&notes=...] from the webhook.
const q = ($input.first().json.query) || {};
return [{ json: { _store: { op: 'load', production_id: String(q.p || '') }, req: { p: String(q.p || ''), t: String(q.t || ''), s: String(q.s || ''), a: String(q.a || ''), notes: String(q.notes || '').slice(0, 1000) } } }];
