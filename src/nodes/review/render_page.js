//@include common
// Review page: preview, source timestamps, scores, title/description, cost, download, and actions.
const res = $input.first().json;
const req = $('Read Review Request').first().json.req;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
:root{--bg:#f6f6f4;--card:#fff;--ink:#1d1d1b;--mute:#6b6b66;--line:#e3e2dd;--ok:#1f7a4d;--bad:#b3261e;--acc:#3b5bdb}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--card:#1e1e1c;--ink:#ececea;--mute:#a3a39e;--line:#33332f;--ok:#5cc28d;--bad:#ff8a80;--acc:#8ea2ff}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px}h1{font-size:22px;margin:0 0 4px}.sub{color:var(--mute);margin:0 0 20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin:0 0 18px;display:grid;grid-template-columns:270px 1fr;gap:18px}
@media (max-width:720px){.card{grid-template-columns:1fr}}
video{width:100%;aspect-ratio:9/16;background:#000;border-radius:8px}
h2{font-size:18px;margin:0 0 6px}.meta{color:var(--mute);font-size:13px}.pill{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:1px 9px;margin:0 6px 6px 0;font-size:12px}
table{border-collapse:collapse;width:100%;font-size:13px;margin:8px 0}td,th{border-bottom:1px solid var(--line);padding:4px 6px;text-align:left;vertical-align:top}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}a.btn,button{border:1px solid var(--line);background:var(--card);color:var(--ink);padding:7px 14px;border-radius:8px;text-decoration:none;font:inherit;cursor:pointer}
a.ok{border-color:var(--ok);color:var(--ok)}a.bad{border-color:var(--bad);color:var(--bad)}textarea{width:100%;min-height:52px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);padding:6px;font:inherit}
details{margin-top:6px}summary{cursor:pointer;color:var(--acc)}
</style></head><body><main>${body}</main></body></html>`;
if (!res.found || !res.job || res.job.review_token !== req.t) {
  return [{ json: { status: 404, html: page('Not found', '<h1>Production not found</h1><p class="sub">The link is wrong or has expired.</p>') } }];
}
const job = res.job;
const base = (job.config.public_base_url || '').replace(/\/$/, '');
const act = (s, a) => `${base}/webhook/vidgen-review-action?p=${encodeURIComponent(job.production_id)}&t=${job.review_token}&s=${s.short_id}&a=${a}`;
const cards = job.shorts.filter(s => s.assets && s.assets.final_url).map(s => {
  const edl = s.timeline || { video: [], source_audio: [] };
  const rows = s.script.segments.map(g => {
    const clips = edl.video.filter(c => c.seg_id === g.seg_id);
    if (!clips.length) return '';
    const src = g.kind === 'dialogue' ? `${fmtTs(g.source.start)}-${fmtTs(g.source.end)} (audio)` : '';
    return `<tr><td>${fmtTs(clips[0].start)}</td><td>${g.kind === 'dialogue' ? 'Original line' : 'Narration'}</td><td>${esc(g.text)}</td><td>${src}${clips.map(c => `<div>${fmtTs(c.in)}-${fmtTs(c.in + c.dur)}</div>`).join('')}</td></tr>`;
  }).join('');
  const qc = s.qc && s.qc.iterations && s.qc.iterations[s.qc.iterations.length - 1];
  const scores = qc && qc.scores ? Object.entries(qc.scores).map(([k, v]) => `<span class="pill">${esc(k.replace(/_/g, ' '))}: ${esc(v)}</span>`).join('') : '';
  const issues = qc && qc.issues && qc.issues.length ? `<details><summary>${qc.issues.length} reviewer note(s)</summary><ul>${qc.issues.map(x => `<li>${esc(x.severity)}: ${esc(x.description)}</li>`).join('')}</ul></details>` : '';
  const decision = s.review && s.review.decision ? `<span class="pill">Decision: ${esc(s.review.decision)}</span>` : '';
  const downstream = (s.downstream || []).map(d => `<span class="pill">${esc(d.name)}: ${esc(d.status)}</span>`).join('');
  return `<section class="card"><div><video controls preload="metadata" poster="${esc(s.assets.poster_url)}" src="${esc(s.assets.final_url)}"></video></div><div>
<h2>${esc(s.title)}</h2>
<p class="meta">${esc(s.short_id)} · ${round(s.duration_sec || 0, 1)} s · engagement ${esc(s.engagement_score)}/100 · QC ${esc(s.qc && s.qc.last_score != null ? s.qc.last_score : 'n/a')}/100 · est. cost $${shortCost(job, s.short_id).toFixed(2)} · status ${esc(s.status)}</p>
<p>${decision}${downstream}</p>
<p><strong>Storyline:</strong> ${esc(s.storyline && s.storyline.logline)}</p>
<p><strong>Description:</strong> ${esc(s.description)}<br>${esc((s.hashtags || []).join(' '))}</p>
<p>${scores}</p>${issues}
<details><summary>Edit list and original source timestamps</summary><table><tr><th>At</th><th>Type</th><th>Text</th><th>Source</th></tr>${rows}</table></details>
<div class="actions"><a class="btn" href="${esc(s.assets.download_url)}">Download MP4</a><a class="btn ok" href="${esc(act(s, 'approve'))}" target="_top">Approve</a><a class="btn bad" href="${esc(act(s, 'reject'))}" target="_top">Reject</a></div>
<form method="get" action="${esc(base)}/webhook/vidgen-review-action" target="_top" style="margin-top:10px">
<input type="hidden" name="p" value="${esc(job.production_id)}"><input type="hidden" name="t" value="${esc(job.review_token)}"><input type="hidden" name="s" value="${esc(s.short_id)}"><input type="hidden" name="a" value="regenerate">
<textarea name="notes" placeholder="What should change? (for regenerate)"></textarea><div class="actions"><button type="submit">Regenerate this Short</button></div></form>
</div></section>`;
}).join('');
const body = `<h1>${esc(job.source.title || 'VidGen Shorts review')}</h1>
<p class="sub">${esc(job.production_id)} · ${esc(job.status)} · total estimated cost $${(job.costs.total_usd || 0).toFixed(2)}</p>${cards || '<p>No rendered Shorts yet.</p>'}`;
return [{ json: { status: 200, html: page('VidGen Shorts review', body) } }];
