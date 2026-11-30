//@include common
// One row per Short for the vidgen_shorts Data Table (a browsable index of generated videos).
const { job } = $('Production Row').first().json;
const rows = (job.shorts || []).map(s => ({
  short_key: `${job.production_id}:${s.short_id}`,
  production_id: job.production_id,
  short_id: s.short_id,
  status: s.status || '',
  rank: s.rank || 0,
  engagement_score: s.engagement_score || 0,
  title: s.title || '',
  description: s.description || '',
  source_timestamps: ((s.timeline && s.timeline.video) || []).map(c => `${fmtTs(c.in)}-${fmtTs(c.in + c.dur)}`).join('; ')
    || ((s.storyline && s.storyline.source_ranges) || []).map(r => `${fmtTs(r.start)}-${fmtTs(r.end)}`).join('; '),
  duration_sec: s.duration_sec || 0,
  final_url: (s.assets && s.assets.final_url) || '',
  download_url: (s.assets && s.assets.download_url) || '',
  poster_url: (s.assets && s.assets.poster_url) || '',
  cost_usd: shortCost(job, s.short_id),
  qc_score: (s.qc && s.qc.last_score) || 0,
  review_decision: (s.review && s.review.decision) || '',
  downstream_status: (s.downstream || []).map(d => `${d.name}:${d.status}`).join(', '),
  updated_at: nowIso(),
}));
if (!rows.length) return [{ json: { _none: true } }];
return rows.map(r => ({ json: r }));
