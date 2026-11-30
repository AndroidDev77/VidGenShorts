//@include common
// Turns the job into a row for the vidgen_productions Data Table.
const job = clone($input.first().json);
const st = job._store || {};
delete job._store;
job.updated_at = nowIso();
if (st.message) job._notify_text = st.message;

// Word timings are stored compactly as [word, start, end, speaker] tuples.
const stored = clone(job);
delete stored._notify_text;
if (stored.transcript && Array.isArray(stored.transcript.words)) {
  stored.transcript.words_compact = stored.transcript.words.map(w => [w.w, w.s, w.e, w.sp || null]);
  delete stored.transcript.words;
}
delete stored.halt_handled;

const row = {
  production_id: job.production_id,
  status: job.status || 'unknown',
  source_url: (job.input && job.input.source_url) || '',
  source_title: (job.source && job.source.title) || '',
  review_token: job.review_token || '',
  execution_id: String(job.execution_id || ''),
  total_cost_usd: (job.costs && job.costs.total_usd) || 0,
  shorts_count: (job.shorts || []).length,
  created_at: job.created_at || nowIso(),
  updated_at: job.updated_at,
  data_json: JSON.stringify(stored),
};
return [{ json: { row, job } }];
