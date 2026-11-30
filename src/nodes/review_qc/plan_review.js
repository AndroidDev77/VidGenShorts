//@include common
// Uploads each freshly rendered Short to Gemini so the reviewer can watch it.
const job = $input.first().json;
const ai = job.config.ai.qc;
const gu = job.config.gemini_upload || {};
const todo = (job.shorts || []).filter(s => s.status === 'rendered');
const canWatch = ai.provider === 'gemini';
const uploads = canWatch ? todo.map(s => ({ ref: s.short_id, url: s.assets.final_path || s.assets.final_url, mime: 'video/mp4', display_name: `${job.production_id}-${s.short_id}-${s.render_attempts}`, poll_interval_sec: 5, max_polls: gu.max_polls || 90 })) : [];
return [{ json: { _uploads: uploads, _count: todo.length, _can_watch: canWatch } }];
