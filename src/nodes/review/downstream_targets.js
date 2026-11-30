// One item per enabled downstream target (animation, stylization, editing, publishing, ...).
const d = $('Apply Decision').first().json;
const job = d.job;
const s = job.shorts.find(x => x.short_id === d.short_id);
const payload = {
  event: 'short_approved', production_id: job.production_id,
  short: { short_id: s.short_id, title: s.title, description: s.description, hashtags: s.hashtags, duration_sec: s.duration_sec,
    final_url: s.assets.final_url, final_path: s.assets.final_path || null, download_url: s.assets.download_url, poster_url: s.assets.poster_url, captions_url: s.assets.captions_url,
    script: s.script, timeline: s.timeline, storyline: s.storyline },
  source: { title: job.source.title, url: job.input.source_url, media_url: job.source.media_url },
  workflows: job.config.workflows, youtube: job.config.youtube,
};
const targets = (job.config.downstream || []).filter(t => t.enabled);
if (!targets.length) return [{ json: { _none: true } }];
return targets.map(t => ({ json: { ...payload, _target: t } }));
