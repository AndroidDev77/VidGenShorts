// ---- VidGen Shorts shared helpers (inlined into Code nodes by build/build.py) ----
function nowIso() { return new Date().toISOString(); }
function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
function round(n, d = 4) { const f = Math.pow(10, d); return Math.round((Number(n) || 0) * f) / f; }
function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
// Shell-quotes one argument for Execute Command (local FFmpeg). Never build commands from raw input.
function shq(v) { return `'${String(v).replace(/'/g, `'\\''`)}'`; }
// Safe path segment (production IDs and tags can come from webhook input).
function safeSeg(v) { return String(v || 'x').replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^\.+/, '_').slice(0, 80); }
// Media storage: 'local' keeps every file on the n8n server's disk (default); 'cloudinary' is optional.
function storageLocal(cfg) { return ((cfg && cfg.storage) || {}).mode !== 'cloudinary'; }
function prodDir(job) { return `${String(((job.config.storage || {}).local_dir) || '/data/vidgen').replace(/\/+$/, '')}/${safeSeg(job.production_id)}`; }
// Link served by the Review Portal's media webhook (k = video | download | poster).
function mediaLink(job, short, k) {
  const base = String(job.config.public_base_url || '').replace(/\/$/, '');
  return `${base}/webhook/vidgen-media?p=${encodeURIComponent(job.production_id)}&t=${job.review_token}&s=${encodeURIComponent(short.short_id)}&k=${k}&v=${short.render_attempts || 0}`;
}

function addEvent(job, stage, msg, level = 'info') {
  job.events = job.events || [];
  job.events.push({ at: nowIso(), stage, level, msg: String(msg).slice(0, 1000) });
  if (job.events.length > 200) job.events = job.events.slice(-200);
}

// Adds an entry to the cost ledger and recomputes the total. Returns the entry's USD amount.
function addCost(job, entry) {
  job.costs = job.costs || { ledger: [], total_usd: 0 };
  const usd = round(entry.usd !== undefined ? entry.usd : (Number(entry.qty) || 0) * (Number(entry.unit_usd) || 0));
  job.costs.ledger.push({ ...entry, usd, estimated: entry.estimated !== false, at: nowIso() });
  job.costs.total_usd = round(job.costs.ledger.reduce((a, b) => a + (Number(b.usd) || 0), 0));
  return usd;
}

function shortCost(job, shortId) {
  return round(((job.costs && job.costs.ledger) || []).filter(e => e.short_id === shortId).reduce((a, b) => a + (b.usd || 0), 0));
}

function haltJob(job, stage, reason, message) {
  job.halt = { stage, reason, message, at: nowIso() };
  addEvent(job, stage, message, 'error');
}

// Returns a readable error from an HTTP Request node item that ran with "On Error: Continue".
function errorOf(json) {
  if (!json) return 'empty response';
  if (json.error) {
    const e = json.error;
    if (typeof e === 'string') return e.slice(0, 600);
    return String(e.message || e.description || JSON.stringify(e)).slice(0, 600);
  }
  return null;
}

// Item from another node that is linked to input item i (paired items), falling back to position.
function pick(nodeName, i) {
  try { const it = $(nodeName).itemMatching(i); if (it) return it; } catch (e) { /* fall through */ }
  try { return $(nodeName).all()[i]; } catch (e) { return undefined; }
}

function tryNode(nodeName) {
  try { return $(nodeName).all(); } catch (e) { return []; }
}

function fmtTs(sec) {
  sec = Math.max(0, Number(sec) || 0);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const ss = s.toFixed(1).padStart(4, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function getPath(obj, path) {
  return String(path || '').split('.').filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

// Parses JSON that may be wrapped in markdown fences or surrounded by prose.
function parseJsonLoose(text) {
  if (text == null) return null;
  if (typeof text === 'object') return text;
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try { return JSON.parse(t); } catch (e) { /* continue */ }
  const first = Math.min(...['{', '['].map(c => { const i = t.indexOf(c); return i < 0 ? Infinity : i; }));
  const last = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (first !== Infinity && last > first) {
    try { return JSON.parse(t.slice(first, last + 1)); } catch (e) { /* give up */ }
  }
  return null;
}

// Generic step for "poll every item together" loops. `interpret(response, state)` returns
// { state: 'done' | 'failed' | 'pending', result?, error? }. Every item keeps cycling through the
// Wait node until all are settled, so downstream nodes always receive the full batch at once.
function pollStep(waitNodeName, maxAttempts, interpret) {
  const out = [];
  const inputs = $input.all();
  inputs.forEach((item, i) => {
    const prevItem = pick(waitNodeName, i);
    const prev = prevItem ? prevItem.json : {};
    const st = { ...prev };
    if (st.state === 'done' || st.state === 'failed') { out.push({ json: st, pairedItem: { item: i } }); return; }
    st.attempt = (Number(st.attempt) || 0) + 1;
    let r;
    try { r = interpret(item.json, st) || { state: 'pending' }; } catch (e) { r = { state: 'failed', error: 'interpret error: ' + e.message }; }
    st.state = r.state;
    if (r.result !== undefined) st.result = r.result;
    if (r.error) st.error = r.error;
    if (st.state === 'pending' && st.attempt >= maxAttempts) { st.state = 'failed'; st.error = `timed out after ${st.attempt} polls`; }
    out.push({ json: st, pairedItem: { item: i } });
  });
  const allDone = out.every(o => o.json.state === 'done' || o.json.state === 'failed');
  out.forEach(o => { o.json._all_done = allDone; });
  return out;
}

const FILLER_WORDS = new Set(['um', 'uh', 'erm', 'er', 'ah', 'uhm', 'umm', 'hmm', 'mm', 'mhm', 'uh-huh']);
function normWord(w) { return String(w || '').toLowerCase().replace(/[^a-z0-9'\-]/g, ''); }
function isFiller(w) { return FILLER_WORDS.has(normWord(w)); }
// ---- end helpers ----
