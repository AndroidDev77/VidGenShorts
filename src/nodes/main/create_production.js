//@include common
// Creates the production record (new runs) or a load request (regenerate / publish an existing run).
const raw = $('Raw Input').first();
const cfg = $('Load Config').first().json;
const r = raw.json;
const action = r.action || 'new';
if (action !== 'new') {
  return [{ json: { _store: { op: 'load', production_id: r.production_id }, _action: action, _req: r } }];
}
if (storageLocal(cfg) && ((cfg.render || {}).executor || 'local') !== 'local') {
  throw new Error(`Config: storage.mode 'local' keeps files on this server, so render.executor must be 'local' (it is '${cfg.render.executor}'). Use storage.mode 'cloudinary' with Rendi or Shotstack.`);
}
if (storageLocal(cfg) && ['assemblyai', 'elevenlabs'].includes((cfg.transcription || {}).provider)) {
  throw new Error(`Config: transcription.provider '${cfg.transcription.provider}' needs a public file URL; use 'gemini' with storage.mode 'local', or switch storage.mode to 'cloudinary'.`);
}
const sh = cfg.shorts;
const n = v => (v === undefined || v === null || v === '' || isNaN(+v) ? undefined : +v);
const i = r.input || {};
const token = Array.from({ length: 24 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');
const job = {
  schema_version: '3.0',
  production_id: r.production_id || `vgs_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${Math.random().toString(36).slice(2, 8)}`,
  review_token: token,
  created_at: nowIso(), execution_id: String($execution.id), status: 'created', stage: 'input',
  input: {
    source_url: String(i.source_url || '').trim(), max_shorts: clamp(n(i.max_shorts) || sh.max_shorts, 1, 10),
    target_min_sec: n(i.target_min_sec) || sh.target_min_sec, target_max_sec: n(i.target_max_sec) || sh.target_max_sec,
    language: i.language || 'auto', notes: i.notes || '', voice_id: i.voice_id || '',
    budget_usd: n(i.budget_usd) || cfg.budget.default_max_usd, trigger: i.trigger || 'unknown',
  },
  config: cfg, source: {}, shorts: [], costs: { ledger: [], total_usd: 0 }, events: [], errors: [],
};
if (job.input.target_max_sec < job.input.target_min_sec) job.input.target_max_sec = job.input.target_min_sec;
addEvent(job, 'input', `Production created from ${job.input.trigger}`);
return [{ json: { ...job, _action: 'new' }, binary: raw.binary }];
