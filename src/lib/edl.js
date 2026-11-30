// ---- VidGen Shorts edit-decision-list (EDL) library ----
// Pure, deterministic functions: same inputs always produce the same EDL, FFmpeg command and
// Shotstack timeline. Inlined into Code nodes by build/build.py and unit-tested in tests/.

const EDL_DEFAULTS = {
  fps: 30, width: 1080, height: 1920,
  gap_after_narration: 0.12, duck_gain: 0.15, sfx_gain: 0.4, dialogue_gain: 1.0, narration_gain: 1.0,
  min_shot: 0.7, max_extend_ratio: 0.6, fade_dur: 0.3, audio_edge_fade: 0.04, loudness_target: -14,
};

function r3(n) { return Math.round(n * 1000) / 1000; }

// Splits `dur` seconds across the director's shots, in whole frames, keeping each shot's in-point.
function fitShots(shots, dur, fps, srcDur, minShot, warnings, segId) {
  let list = shots.filter(s => s && Number.isFinite(+s.in) && Number.isFinite(+s.out) && +s.out > +s.in)
    .map(s => ({ ...s, in: +s.in, out: +s.out }));
  if (!list.length) return [];
  const totalFrames = Math.max(1, Math.round(dur * fps));
  // Drop shots that would become shorter than minShot.
  while (list.length > 1) {
    const desired = list.reduce((a, s) => a + (s.out - s.in), 0);
    const scale = dur / desired;
    const tooShort = list.map((s, i) => ({ i, len: (s.out - s.in) * scale })).filter(x => x.len < minShot);
    if (!tooShort.length) break;
    tooShort.sort((a, b) => a.len - b.len);
    warnings.push(`${segId}: dropped a shot that would last only ${tooShort[0].len.toFixed(2)}s`);
    list.splice(tooShort[0].i, 1);
  }
  const desired = list.reduce((a, s) => a + (s.out - s.in), 0);
  const scale = dur / desired;
  if (scale > 1 + EDL_DEFAULTS.max_extend_ratio) {
    warnings.push(`${segId}: footage stretched ${(scale * 100 - 100).toFixed(0)}% past the director's out-points`);
  }
  let used = 0;
  return list.map((s, i) => {
    let frames = i === list.length - 1 ? totalFrames - used : Math.max(1, Math.round((s.out - s.in) * scale * fps));
    if (i < list.length - 1 && used + frames > totalFrames - (list.length - 1 - i)) frames = Math.max(1, totalFrames - used - (list.length - 1 - i));
    used += frames;
    let inPt = s.in;
    const len = frames / fps;
    if (srcDur && inPt + len > srcDur) {
      warnings.push(`${segId}: shot moved earlier to stay inside the source`);
      inPt = Math.max(0, srcDur - len);
    }
    return { ...s, in: r3(inPt), frames, len: r3(len) };
  });
}

function chunkCaptions(words, cap) {
  const maxWords = cap.words_per_caption || 3, maxChars = cap.max_chars || 22;
  const chunks = [];
  let cur = [];
  const flush = () => { if (cur.length) chunks.push(cur); cur = []; };
  words.forEach((w, i) => {
    const prev = cur[cur.length - 1];
    const len = cur.reduce((a, x) => a + x.w.length + 1, 0) + w.w.length;
    if (cur.length && (cur.length >= maxWords || len > maxChars || (prev && w.s - prev.e > 0.35))) flush();
    cur.push(w);
    if (/[.!?]$/.test(w.w)) flush();
  });
  flush();
  return chunks.map((c, i) => {
    const next = chunks[i + 1];
    const end = next ? Math.min(next[0].s, c[c.length - 1].e + 0.3) : c[c.length - 1].e + 0.3;
    return { start: r3(c[0].s), end: r3(Math.max(end, c[0].s + 0.2)), words: c };
  });
}

// short: { short_id, script.segments[], direction.segments{seg_id:{shots[]}}, voice.segments{seg_id:{url,duration,words[]}}, dialogue_words[] }
// ctx:   { source: {url,width,height,duration,has_audio}, edit: {...EDL_DEFAULTS overrides}, captions: {...}, emphasis: [] }
function buildTimeline(short, ctx) {
  const o = { ...EDL_DEFAULTS, ...(ctx.edit || {}) };
  const fps = o.fps;
  const warnings = [];
  const edl = {
    version: '1.0', short_id: short.short_id, fps, width: o.width, height: o.height, duration: 0,
    source: { url: ctx.source.url, width: ctx.source.width || 1920, height: ctx.source.height || 1080, duration: ctx.source.duration || 0, has_audio: ctx.source.has_audio !== false },
    video: [], source_audio: [], narration: [], captions: [],
    mix: { duck_gain: o.duck_gain, dialogue_gain: o.dialogue_gain, narration_gain: o.narration_gain, loudness_target: o.loudness_target, audio_edge_fade: o.audio_edge_fade },
    warnings,
  };
  const emphasis = new Set((ctx.emphasis || short.emphasis_words || []).map(normWordEdl));
  const dialogueWords = (short.dialogue_words || []).slice().sort((a, b) => a.s - b.s);
  let tFrames = 0;
  let vN = 0, aN = 0, nN = 0;
  const capWords = [];
  const segs = ((short.script && short.script.segments) || []);
  segs.forEach(seg => {
    const dir = (short.direction && short.direction.segments && short.direction.segments[seg.seg_id]) || { shots: [] };
    const t0 = tFrames / fps;
    let segFrames;
    if (seg.kind === 'narration') {
      const v = short.voice && short.voice.segments && short.voice.segments[seg.seg_id];
      if (!v || !v.url || !(v.duration > 0)) { warnings.push(`${seg.seg_id}: no narration audio, segment skipped`); return; }
      segFrames = Math.round((v.duration + o.gap_after_narration) * fps);
      const shots = fitShots(dir.shots || [], segFrames / fps, fps, edl.source.duration, o.min_shot, warnings, seg.seg_id);
      if (!shots.length) { warnings.push(`${seg.seg_id}: no footage chosen, segment skipped`); return; }
      edl.narration.push({ id: `n${String(++nN).padStart(2, '0')}`, seg_id: seg.seg_id, start: r3(t0), dur: r3(v.duration), url: v.url, gain: o.narration_gain });
      let f = tFrames;
      shots.forEach(s => {
        const start = r3(f / fps);
        const vid = `v${String(++vN).padStart(2, '0')}`;
        edl.video.push({ id: vid, seg_id: seg.seg_id, start, dur: s.len, in: s.in, crop: normCrop(s.crop), transition: s.transition || 'cut', note: s.note || '' });
        const gain = Number.isFinite(+s.source_gain) ? +s.source_gain : (s.keep_sfx ? o.sfx_gain : o.duck_gain);
        edl.source_audio.push({ id: `a${String(++aN).padStart(2, '0')}`, seg_id: seg.seg_id, start, dur: s.len, in: s.in, gain: r3(gain), video_ref: vid, role: 'ambient' });
        f += s.frames;
      });
      (v.words || []).forEach(w => capWords.push({ w: w.w, s: r3(t0 + w.s), e: r3(t0 + w.e), kind: 'narration' }));
    } else {
      const src = seg.source || {};
      const s0 = +src.start, s1 = +src.end;
      if (!(s1 > s0)) { warnings.push(`${seg.seg_id}: dialogue segment has no valid source range`); return; }
      segFrames = Math.round((s1 - s0) * fps);
      const segDur = segFrames / fps;
      const wanted = (dir.shots && dir.shots.length) ? dir.shots : [{ in: s0, out: s1, crop: seg.crop }];
      const shots = fitShots(wanted, segDur, fps, edl.source.duration, o.min_shot, warnings, seg.seg_id);
      let f = tFrames;
      shots.forEach(s => {
        edl.video.push({ id: `v${String(++vN).padStart(2, '0')}`, seg_id: seg.seg_id, start: r3(f / fps), dur: s.len, in: s.in, crop: normCrop(s.crop), transition: s.transition || 'cut', note: s.note || '' });
        f += s.frames;
      });
      edl.source_audio.push({ id: `a${String(++aN).padStart(2, '0')}`, seg_id: seg.seg_id, start: r3(t0), dur: r3(segDur), in: r3(s0), gain: Number.isFinite(+seg.gain) ? +seg.gain : o.dialogue_gain, role: 'dialogue' });
      dialogueWords.filter(w => w.s >= s0 - 0.05 && w.e <= s1 + 0.05)
        .forEach(w => capWords.push({ w: w.w, s: r3(t0 + w.s - s0), e: r3(t0 + w.e - s0), kind: 'dialogue' }));
    }
    tFrames += segFrames;
  });
  edl.duration = r3(tFrames / fps);
  // Fades come from transition decisions: a 'fade' on clip k dips out of k-1 and into k.
  edl.video.forEach((c, i) => {
    c.fade_in = 0; c.fade_out = 0;
    if (i === 0) c.fade_in = Math.min(0.2, c.dur / 3);
  });
  edl.video.forEach((c, i) => {
    if (c.transition === 'fade' && i > 0) {
      const d = Math.min(o.fade_dur / 2, c.dur / 3, edl.video[i - 1].dur / 3);
      c.fade_in = r3(d); edl.video[i - 1].fade_out = r3(d);
    }
  });
  if (edl.video.length) { const last = edl.video[edl.video.length - 1]; last.fade_out = r3(Math.max(last.fade_out, Math.min(0.3, last.dur / 3))); }
  const cap = ctx.captions || {};
  if (cap.style !== 'none') {
    edl.captions = chunkCaptions(capWords.filter(w => w.w && w.e > w.s), cap).map(c => ({
      start: c.start, end: c.end, kind: c.words[0].kind,
      words: c.words.map(w => ({ w: w.w, s: w.s, e: w.e, emph: emphasis.has(normWordEdl(w.w)) || /^\d/.test(w.w) })),
    }));
  }
  return edl;
}

function normWordEdl(w) { return String(w || '').toLowerCase().replace(/[^a-z0-9']/g, ''); }

function normCrop(c) {
  c = c || {};
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const cx = Math.min(1, Math.max(0, num(c.x, 0.5)));
  return {
    x: r3(cx),
    y: r3(Math.min(1, Math.max(0, num(c.y, 0.5)))),
    zoom: r3(Math.min(3, Math.max(1, num(c.zoom, 1)))),
    x_end: r3(Math.min(1, Math.max(0, num(c.x_end, cx)))),
  };
}

// ---------- FFmpeg ----------
// Returns { input_files: {in_1: url, ...}, command: '<ffmpeg args with {{in_k}} / {{out_1}} placeholders>', ass }.
function compileFfmpeg(edl, opts) {
  opts = opts || {};
  const files = {};
  const fileKey = {};
  const keyFor = url => {
    if (!fileKey[url]) { const k = `in_${Object.keys(files).length + 1}`; files[k] = url; fileKey[url] = k; }
    return fileKey[url];
  };
  const args = [];
  let nIn = 0;
  const addInput = (url, ss, t) => {
    const parts = [];
    if (ss !== undefined) parts.push(`-ss ${ss.toFixed(3)}`);
    if (t !== undefined) parts.push(`-t ${t.toFixed(3)}`);
    parts.push(`-i {{${keyFor(url)}}}`);
    args.push(parts.join(' '));
    return nIn++;
  };
  const W = edl.width, H = edl.height, fps = edl.fps;
  const filters = [];
  const vIdx = {};
  edl.video.forEach(c => {
    const i = addInput(edl.source.url, c.in, c.dur);
    vIdx[c.id] = i;
    const z = c.crop.zoom;
    const cw = `min(iw\\,ih*${W}/${H})/${z}`;
    const ch = `min(ih\\,iw*${H}/${W})/${z}`;
    const xExpr = c.crop.x_end !== c.crop.x
      ? `max(0\\,min(iw-ow\\,(${c.crop.x}+(${r3(c.crop.x_end - c.crop.x)})*t/${c.dur})*iw-ow/2))`
      : `max(0\\,min(iw-ow\\,${c.crop.x}*iw-ow/2))`;
    const yExpr = `max(0\\,min(ih-oh\\,${c.crop.y}*ih-oh/2))`;
    let f = `[${i}:v]setpts=PTS-STARTPTS,fps=${fps},crop=w='${cw}':h='${ch}':x='${xExpr}':y='${yExpr}',scale=${W}:${H}:flags=lanczos,setsar=1`;
    if (c.fade_in > 0) f += `,fade=t=in:st=0:d=${c.fade_in}`;
    if (c.fade_out > 0) f += `,fade=t=out:st=${r3(c.dur - c.fade_out)}:d=${c.fade_out}`;
    f += `,trim=duration=${c.dur},setpts=PTS-STARTPTS[v${i}]`;
    filters.push(f);
  });
  const vLabels = edl.video.map(c => `[v${vIdx[c.id]}]`).join('');
  filters.push(`${vLabels}concat=n=${edl.video.length}:v=1:a=0[vcat]`);
  let vOut = '[vcat]';
  if (edl.captions && edl.captions.length && opts.captions_key) {
    filters.push(`[vcat]subtitles=filename='{{${opts.captions_key}}}'[vsub]`);
    vOut = '[vsub]';
    files[opts.captions_key] = opts.captions_url || 'captions.ass';
  }
  const aLabels = [];
  const ef = edl.mix.audio_edge_fade || 0.04;
  if (edl.source.has_audio) {
    edl.source_audio.forEach(a => {
      const v = a.video_ref ? edl.video.find(c => c.id === a.video_ref) : null;
      const i = (v && v.in === a.in && v.dur === a.dur) ? vIdx[v.id] : addInput(edl.source.url, a.in, a.dur);
      const ms = Math.round(a.start * 1000);
      filters.push(`[${i}:a]asetpts=PTS-STARTPTS,atrim=duration=${a.dur},volume=${a.gain},afade=t=in:st=0:d=${ef},afade=t=out:st=${r3(Math.max(0, a.dur - ef))}:d=${ef},adelay=${ms}|${ms}[sa${a.id}]`);
      aLabels.push(`[sa${a.id}]`);
    });
  }
  edl.narration.forEach(n => {
    const i = addInput(n.url);
    const ms = Math.round(n.start * 1000);
    filters.push(`[${i}:a]asetpts=PTS-STARTPTS,aresample=48000,volume=${n.gain},adelay=${ms}|${ms}[na${n.id}]`);
    aLabels.push(`[na${n.id}]`);
  });
  if (!aLabels.length) {
    filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${edl.duration}[amix]`);
  } else {
    filters.push(`${aLabels.join('')}amix=inputs=${aLabels.length}:normalize=0:dropout_transition=0,aresample=48000[amix]`);
  }
  filters.push(`[amix]loudnorm=I=${edl.mix.loudness_target}:TP=-1.5:LRA=11,aresample=48000,apad,atrim=duration=${edl.duration}[aout]`);
  const command = [
    '-y', ...args,
    `-filter_complex "${filters.join(';')}"`,
    `-map "${vOut}" -map "[aout]"`,
    `-c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -r ${fps} -profile:v high`,
    '-c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart',
    `-t ${edl.duration.toFixed(3)} {{out_1}}`,
  ].join(' ');
  return { input_files: files, output_files: { out_1: `${edl.short_id}.mp4` }, command, filter_count: filters.length, input_count: nIn };
}

// ---------- Captions (ASS for FFmpeg/libass) ----------
function assColor(hex) {
  const h = String(hex || '#FFFFFF').replace('#', '').padStart(6, '0');
  return `&H00${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
}
function assTime(t) {
  t = Math.max(0, t);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60), cs = Math.floor((t * 100) % 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}
function assEscape(s) { return String(s).replace(/[{}\\]/g, ''); }

function buildAss(edl, cap) {
  cap = cap || {};
  const align = cap.position === 'top' ? 8 : cap.position === 'bottom' ? 2 : 5;
  const marginV = Math.round(Math.abs(cap.offset_y || 0) * edl.height * (align === 5 ? 0 : 1)) || 220;
  const base = assColor(cap.color || '#FFFFFF');
  const act = assColor(cap.active_color || '#FFE14D');
  const emp = assColor(cap.emphasis_color || '#4DFF88');
  const up = cap.uppercase !== false;
  const lines = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${edl.width}`, `PlayResY: ${edl.height}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Narr,${cap.font_family || 'Montserrat'},${cap.font_size || 64},${base},${base},&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,6,2,${align},80,80,${marginV},1`,
    `Style: Dlg,${cap.font_family || 'Montserrat'},${Math.round((cap.font_size || 64) * 0.85)},${base},${base},&H00000000,&H64000000,-1,-1,0,0,100,100,0,0,1,5,2,${align},80,80,${marginV},1`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const fmt = w => (up ? w.toUpperCase() : w);
  edl.captions.forEach(c => {
    const style = c.kind === 'dialogue' ? 'Dlg' : 'Narr';
    if (cap.style === 'block') {
      const text = c.words.map(w => (w.emph ? `{\\c${emp}}${assEscape(fmt(w.w))}{\\c${base}}` : assEscape(fmt(w.w)))).join(' ');
      lines.push(`Dialogue: 0,${assTime(c.start)},${assTime(c.end)},${style},,0,0,0,,{\\fad(60,0)}${text}`);
      return;
    }
    c.words.forEach((w, k) => {
      const s = k === 0 ? c.start : w.s;
      const e = k === c.words.length - 1 ? c.end : c.words[k + 1].s;
      if (!(e > s)) return;
      const text = c.words.map((x, j) => {
        const col = j === k ? act : x.emph ? emp : base;
        const t = assEscape(fmt(x.w));
        return j === k ? `{\\c${col}\\fscx108\\fscy108}${t}{\\c${base}\\fscx100\\fscy100}` : (col !== base ? `{\\c${col}}${t}{\\c${base}}` : t);
      }).join(' ');
      lines.push(`Dialogue: 0,${assTime(s)},${assTime(e)},${style},,0,0,0,,${text}`);
    });
  });
  return lines.join('\n') + '\n';
}

// ---------- Shotstack ----------
function shotstackCrop(c, src, W, H) {
  const targetAR = W / H, srcAR = src.width / src.height;
  let cw = 1, ch = 1;
  if (srcAR > targetAR) cw = targetAR / srcAR; else ch = srcAR / targetAR;
  cw /= c.zoom; ch /= c.zoom;
  const cx = (c.x + c.x_end) / 2;
  const left = Math.max(0, Math.min(1 - cw, cx - cw / 2));
  const top = Math.max(0, Math.min(1 - ch, c.y - ch / 2));
  return { left: r3(left), right: r3(Math.max(0, 1 - cw - left)), top: r3(top), bottom: r3(Math.max(0, 1 - ch - top)) };
}

function compileShotstack(edl, cap) {
  cap = cap || {};
  const W = edl.width, H = edl.height;
  const videoClips = edl.video.map(c => {
    const mirror = edl.source_audio.find(a => a.video_ref === c.id);
    const clip = {
      asset: { type: 'video', src: edl.source.url, trim: c.in, volume: mirror ? mirror.gain : 0, crop: shotstackCrop(c.crop, edl.source, W, H) },
      start: c.start, length: c.dur, fit: 'cover',
    };
    const tr = {};
    if (c.fade_in > 0) tr.in = 'fade';
    if (c.fade_out > 0) tr.out = 'fade';
    if (Object.keys(tr).length) clip.transition = tr;
    return clip;
  });
  // Dialogue audio plays from a hidden copy of the source under the visible footage (J/L cuts).
  const dialogueClips = edl.source_audio.filter(a => !a.video_ref).map(a => ({
    asset: { type: 'video', src: edl.source.url, trim: a.in, volume: a.gain }, start: a.start, length: a.dur, fit: 'cover',
  }));
  const narrationClips = edl.narration.map(n => ({ asset: { type: 'audio', src: n.url, volume: n.gain }, start: n.start, length: n.dur }));
  const up = cap.uppercase !== false;
  const css = `p{font-family:'${cap.font_family || 'Montserrat'}';font-size:${cap.font_size || 64}px;font-weight:800;color:${cap.color || '#FFFFFF'};text-align:center;line-height:1.1;-webkit-text-stroke:3px #000;text-shadow:0 4px 8px rgba(0,0,0,.6)} .a{color:${cap.active_color || '#FFE14D'}} .e{color:${cap.emphasis_color || '#4DFF88'}}`;
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const capClips = [];
  edl.captions.forEach(c => {
    const words = c.words.map(w => (up ? w.w.toUpperCase() : w.w));
    const slots = cap.style === 'block' ? [{ k: -1, s: c.start, e: c.end }] : c.words.map((w, k) => ({ k, s: k === 0 ? c.start : w.s, e: k === c.words.length - 1 ? c.end : c.words[k + 1].s }));
    slots.forEach(sl => {
      if (!(sl.e > sl.s)) return;
      const html = '<p>' + words.map((w, j) => (j === sl.k ? `<span class="a">${esc(w)}</span>` : c.words[j].emph ? `<span class="e">${esc(w)}</span>` : esc(w))).join(' ') + '</p>';
      capClips.push({
        asset: { type: 'html', html, css, width: W - 120, height: 360, position: 'center' },
        start: r3(sl.s), length: r3(sl.e - sl.s), position: cap.position || 'center', offset: { y: cap.offset_y || 0 },
      });
    });
  });
  const tracks = [];
  if (capClips.length) tracks.push({ clips: capClips });
  if (narrationClips.length) tracks.push({ clips: narrationClips });
  tracks.push({ clips: videoClips });
  if (dialogueClips.length) tracks.push({ clips: dialogueClips });
  return {
    timeline: { background: '#000000', tracks },
    output: { format: 'mp4', fps: edl.fps, size: { width: W, height: H }, quality: 'high', poster: { capture: Math.min(1, edl.duration / 2) } },
  };
}
// ---- end EDL library ----
