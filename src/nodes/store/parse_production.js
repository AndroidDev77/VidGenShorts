//@include common
// Output: { found, job } for the requested production.
const rows = $input.all().map(i => i.json).filter(r => r && r.data_json);
if (!rows.length) return [{ json: { found: false, job: null } }];
const job = parseJsonLoose(rows[0].data_json);
if (job && job.transcript && Array.isArray(job.transcript.words_compact)) {
  job.transcript.words = job.transcript.words_compact.map(([w, s, e, sp]) => ({ w, s, e, sp }));
  delete job.transcript.words_compact;
}
return [{ json: { found: Boolean(job), job } }];
