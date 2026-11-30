//@include common
const job = clone($input.first().json);
job._qc_again = undefined;
const base = (job.config.public_base_url || '').replace(/\/$/, '');
job.review_url = `${base}/webhook/vidgen-review?p=${encodeURIComponent(job.production_id)}&t=${job.review_token}`;
const ready = job.shorts.filter(s => s.status === 'ready');
job.status = ready.length ? 'review_ready' : 'failed';
job.stage = 'review';
addEvent(job, 'review', `${ready.length} Short(s) ready for review`);
const lines = ready.map(s => `- ${s.title} (${round(s.duration_sec || 0, 0)}s, QC ${s.qc.last_score ?? 'n/a'}/100)`).join('\n');
job._store = { op: 'save', message: ready.length
  ? `VidGen Shorts: ${ready.length} Short(s) ready for review from "${job.source.title || job.input.source_url}". Estimated cost so far $${job.costs.total_usd.toFixed(2)}.\n${lines}\nReview: ${job.review_url}`
  : `VidGen Shorts: no Shorts could be produced for ${job.production_id}. See the production record for errors.` };
return [{ json: JSON.parse(JSON.stringify(job)) }];
