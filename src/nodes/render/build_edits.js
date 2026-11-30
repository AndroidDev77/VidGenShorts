//@include common
//@include edl
// Builds the deterministic EDL for every Short that is ready to render, and compiles it for the
// configured executor. The EDL is stored on the Short so any render can be reproduced exactly.
const job = clone($input.first().json);
job.stage = 'render'; job.status = 'rendering';
const cfg = job.config;
const executor = (cfg.render && cfg.render.executor) || 'rendi';
const items = [];
(job.shorts || []).forEach(short => {
  if (!['directed', 'fixing'].includes(short.status)) return;
  // Caption corrections from quality review apply to transcript (dialogue) and narration words.
  const fixes = short.caption_corrections || [];
  const fixWord = w => { const f = fixes.find(x => normWord(x.word) === normWord(w.w)); return f ? { ...w, w: w.w.replace(new RegExp(f.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), f.correct) } : w; };
  if (fixes.length) {
    short.dialogue_words = (short.dialogue_words || []).map(fixWord);
    Object.values((short.voice || {}).segments || {}).forEach(v => { v.words = (v.words || []).map(fixWord); });
  }
  const edl = buildTimeline(short, {
    source: { url: job.source.media_url, width: job.source.width, height: job.source.height, duration: job.source.duration_sec, has_audio: job.source.has_audio },
    edit: { ...(cfg.edit || {}), fps: cfg.output.fps, width: cfg.output.width, height: cfg.output.height },
    captions: cfg.captions, emphasis: short.emphasis_words,
  });
  if (!edl.video.length) { short.status = 'failed'; short.errors = (short.errors || []).concat('render: empty timeline'); return; }
  short.render_attempts = (short.render_attempts || 0) + 1;
  short.timeline = edl;
  short.duration_sec = edl.duration;
  const tag = `${short.short_id}_r${short.render_attempts}`;
  const ass = cfg.captions.style === 'none' ? '' : buildAss(edl, cfg.captions);
  const ff = compileFfmpeg(edl, ass ? { captions_key: 'in_captions', captions_url: 'PENDING' } : {});
  const ss = executor === 'shotstack' ? compileShotstack(edl, cfg.captions) : null;
  short.render = { executor, attempt: short.render_attempts, ffmpeg_command: ff.command, input_files: ff.input_files, inputs: ff.input_count };
  if (edl.warnings.length) addEvent(job, 'render', `${short.short_id}: ${edl.warnings.join('; ')}`, 'warn');
  items.push({
    short_id: short.short_id, tag, executor, duration: edl.duration,
    ass_data_uri: ass ? 'data:text/plain;base64,' + Buffer.from(ass, 'utf8').toString('base64') : null,
    ffmpeg: ff, shotstack: ss,
    folder: `${(cfg.cloudinary || {}).folder}/${job.production_id}`,
  });
});
const executorIndex = { rendi: 0, local: 1, shotstack: 2 }[executor] ?? 0;
if (!items.length) return [{ json: { _none: true, _job: job } }];
return items.map((j, k) => ({ json: { ...j, executor_index: executorIndex, has_captions: Boolean(j.ass_data_uri), ...(k === 0 ? { _job: job } : {}) } }));
