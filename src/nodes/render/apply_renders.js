//@include common
// Records the stored MP4, download link and poster on each Short.
const job = clone($('Build Edits').first().json._job);
const p = job.config.pricing;
const executor = (job.config.render || {}).executor || 'rendi';
const edits = $('Build Edits').all().map(x => x.json);
$input.all().forEach((it, i) => {
  const r = it.json || {};
  let meta = null;
  for (const n of ['Cloud Results', 'Local Results']) { try { meta = $(n).itemMatching(i).json; break; } catch (e) { /* other branch */ } }
  meta = meta || {};
  const short = job.shorts.find(s => s.short_id === meta.short_id);
  if (!short) return;
  const err = meta.error || (meta.state && meta.state !== 'done' ? meta.error || 'render failed' : null) || errorOf(r) || (!r.secure_url ? 'storing the render failed' : null);
  const ed = edits.find(e => e.short_id === short.short_id) || {};
  const mins = (ed.duration || short.duration_sec || 0) / 60;
  if (executor === 'shotstack') addCost(job, { stage: 'render', provider: 'shotstack', item: meta.tag, short_id: short.short_id, qty: round(mins, 3), unit: 'minute', unit_usd: p.shotstack_per_minute });
  if (executor === 'rendi') addCost(job, { stage: 'render', provider: 'rendi', item: meta.tag, short_id: short.short_id, qty: round(mins, 3), unit: 'output_minute', unit_usd: p.rendi_per_output_minute });
  if (err) {
    short.status = 'render_failed';
    short.errors = (short.errors || []).concat(`render ${meta.tag}: ${err}`);
    addEvent(job, 'render', `${short.short_id}: ${err}`, 'error');
    return;
  }
  const url = r.secure_url;
  const base = url.replace('/video/upload/', '/video/upload/{T}/');
  short.assets = {
    ...(short.assets || {}),
    final_url: url,
    download_url: base.replace('{T}', 'fl_attachment'),
    poster_url: base.replace('{T}', 'so_1').replace(/\.mp4$/, '.jpg'),
    cloudinary_public_id: r.public_id, render_tag: meta.tag, captions_url: (() => { try { return $('Attach Captions').itemMatching(i).json.captions_url; } catch (e) { return null; } })(),
  };
  short.status = 'rendered';
  addEvent(job, 'render', `${short.short_id}: rendered ${round(ed.duration || 0, 1)}s with ${executor}`);
});
return [{ json: job }];
