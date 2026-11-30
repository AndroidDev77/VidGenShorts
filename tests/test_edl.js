// End-to-end check of the deterministic editor: build an EDL, compile it to FFmpeg, run FFmpeg
// on synthetic media, and verify the output matches the delivery spec.
const assert = require('assert');
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadLibs } = require('./harness');

const L = loadLibs();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vgs-edl-'));
const sh = cmd => execSync(cmd, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();

// Synthetic 16:9 source with a moving box (so crops are visible) and a tone track.
const src = path.join(tmp, 'source.mp4');
sh(`ffmpeg -y -f lavfi -i testsrc2=size=1920x1080:rate=25:duration=90 -f lavfi -i sine=frequency=440:duration=90 -c:v libx264 -preset ultrafast -c:a aac -shortest ${src}`);
const narr = [];
for (const [i, d] of [[1, 3.2], [2, 4.1], [3, 2.6]].map(x => x)) {
  const p = path.join(tmp, `n${i}.mp3`);
  sh(`ffmpeg -y -f lavfi -i sine=frequency=${300 + i * 100}:duration=${d} -c:a libmp3lame ${p}`);
  narr.push({ p, d });
}
const words = (text, dur) => {
  const ws = text.split(' ');
  return ws.map((w, k) => ({ w, s: +(k * dur / ws.length).toFixed(3), e: +((k + 0.9) * dur / ws.length).toFixed(3) }));
};
const short = {
  short_id: 'sh01',
  emphasis_words: ['never'],
  script: { segments: [
    { seg_id: 'g01', kind: 'narration', text: 'He never saw it coming.' },
    { seg_id: 'g02', kind: 'dialogue', source: { start: 40.0, end: 44.5 } },
    { seg_id: 'g03', kind: 'narration', text: 'Three days later, everything changed for good.' },
    { seg_id: 'g04', kind: 'narration', text: 'And then it was over.' },
  ] },
  direction: { segments: {
    g01: { shots: [{ in: 10, out: 12, crop: { x: 0.3 } }, { in: 20, out: 22.5, crop: { x: 0.7, zoom: 1.2 }, transition: 'fade' }] },
    g02: { shots: [{ in: 40, out: 42 }, { in: 60, out: 62, note: 'reaction cutaway', transition: 'cut' }] },
    g03: { shots: [{ in: 70, out: 75, crop: { x: 0.2, x_end: 0.8 }, keep_sfx: true }] },
    g04: { shots: [{ in: 80, out: 81 }, { in: 82, out: 82.2 }, { in: 85, out: 88 }] },
  } },
  voice: { segments: {
    g01: { url: narr[0].p, duration: narr[0].d, words: words('He never saw it coming.', narr[0].d) },
    g03: { url: narr[1].p, duration: narr[1].d, words: words('Three days later, everything changed for good.', narr[1].d) },
    g04: { url: narr[2].p, duration: narr[2].d, words: words('And then it was over.', narr[2].d) },
  } },
  dialogue_words: words('You were never supposed to be here', 4.5).map(w => ({ ...w, s: w.s + 40, e: w.e + 40 })),
};
const ctx = { source: { url: src, width: 1920, height: 1080, duration: 90, has_audio: true }, captions: { style: 'karaoke', words_per_caption: 3 } };

const edl = L.buildTimeline(short, ctx);
const edl2 = L.buildTimeline(JSON.parse(JSON.stringify(short)), ctx);
assert.deepStrictEqual(JSON.parse(JSON.stringify(edl)), JSON.parse(JSON.stringify(edl2)), 'buildTimeline must be deterministic');

const expected = (3.2 + 0.12) + 4.5 + (4.1 + 0.12) + (2.6 + 0.12);
assert.ok(Math.abs(edl.duration - expected) < 0.05, `duration ${edl.duration} vs ${expected}`);
// Video clips tile the timeline with no gaps.
let t = 0;
for (const c of edl.video) { assert.ok(Math.abs(c.start - t) < 0.002, `gap before ${c.id}`); t += c.dur; }
assert.ok(Math.abs(t - edl.duration) < 0.002, 'video covers full timeline');
// Dialogue audio is full level, narration-time source audio is ducked, SFX shot is kept louder.
const dlg = edl.source_audio.find(a => a.role === 'dialogue');
assert.strictEqual(dlg.gain, 1);
assert.strictEqual(dlg.in, 40);
assert.ok(edl.source_audio.filter(a => a.seg_id === 'g01').every(a => a.gain === 0.15));
assert.ok(edl.source_audio.filter(a => a.seg_id === 'g03').every(a => a.gain === 0.4));
// The 0.2 s shot in g04 is dropped rather than flashing on screen.
assert.ok(!edl.video.some(c => c.seg_id === 'g04' && c.in === 82), 'too-short shot dropped');
assert.ok(edl.warnings.some(w => w.includes('g04')));
// Captions cover narration and dialogue, with emphasis on "never".
assert.ok(edl.captions.some(c => c.kind === 'dialogue'));
assert.ok(edl.captions.some(c => c.words.some(w => w.emph && /never/i.test(w.w))));

// Compile and run FFmpeg.
const ass = L.buildAss(edl, { style: 'karaoke', position: 'center' });
const assPath = path.join(tmp, 'captions.ass');
fs.writeFileSync(assPath, ass);
const ff = L.compileFfmpeg(edl, { captions_key: 'in_captions', captions_url: assPath });
let cmd = ff.command;
for (const [k, v] of Object.entries(ff.input_files)) cmd = cmd.split(`{{${k}}}`).join(v);
const out = path.join(tmp, 'out.mp4');
cmd = cmd.split('{{out_1}}').join(out);
assert.ok(!/\{\{/.test(cmd), 'all placeholders replaced');
try { sh(`ffmpeg ${cmd}`); } catch (e) { console.error(e.stderr.toString().slice(-3000)); throw e; }
const probe = JSON.parse(sh(`ffprobe -v error -show_streams -show_format -of json ${out}`));
const v = probe.streams.find(s => s.codec_type === 'video');
const a = probe.streams.find(s => s.codec_type === 'audio');
assert.strictEqual(v.width, 1080); assert.strictEqual(v.height, 1920);
assert.strictEqual(v.codec_name, 'h264'); assert.strictEqual(a.codec_name, 'aac');
assert.strictEqual(v.r_frame_rate, '30/1');
const outDur = +probe.format.duration;
assert.ok(Math.abs(outDur - edl.duration) < 0.15, `output ${outDur}s vs EDL ${edl.duration}s`);
// Loudness close to target.
const ln = sh(`ffmpeg -i ${out} -af ebur128 -f null - 2>&1 || true`);
const m = execSync(`ffmpeg -nostats -i ${out} -af ebur128=framelog=quiet -f null - 2>&1`).toString().match(/I:\s+(-?[\d.]+) LUFS/g);
const lufs = m ? parseFloat(m[m.length - 1].split(':')[1]) : NaN;
assert.ok(lufs > -17 && lufs < -11, `integrated loudness ${lufs} LUFS`);

// Shotstack compile produces a valid-looking timeline with the same duration.
const ss = L.compileShotstack(edl, { style: 'karaoke' });
const vt = ss.timeline.tracks.find(tr => tr.clips[0].asset.type === 'video');
const end = Math.max(...vt.clips.map(c => c.start + c.length));
assert.ok(Math.abs(end - edl.duration) < 0.01);
assert.deepStrictEqual(JSON.parse(JSON.stringify(ss.output.size)), { width: 1080, height: 1920 });

fs.writeFileSync(path.join(__dirname, 'out-sample-edl.json'), JSON.stringify(edl, null, 2));
console.log(`EDL ok: ${edl.video.length} video clips, ${edl.source_audio.length} source-audio clips, ${edl.narration.length} narration clips, ${edl.captions.length} captions`);
console.log(`FFmpeg ok: ${v.width}x${v.height} ${v.r_frame_rate} ${v.codec_name}/${a.codec_name}, ${outDur.toFixed(2)}s, ${lufs} LUFS`);

// The exact command the server runs with local storage: captions written from base64, render, poster.
(async () => {
  const { runNode } = require('./harness');
  const store = path.join(tmp, 'store');
  fs.mkdirSync(store);
  const job = { production_id: "p'1; touch PWNED", config: { storage: { mode: 'local', local_dir: store }, render: { executor: 'local' }, captions: { style: 'karaoke' } } };
  const ff2 = L.compileFfmpeg(edl, { captions_key: 'in_captions', captions_url: 'PENDING' });
  const item = { short_id: 'sh01', tag: 'sh01_r1', has_captions: true, ass_data_uri: 'data:text/plain;base64,' + Buffer.from(ass).toString('base64'), ffmpeg: ff2 };
  const [att] = await runNode('render/attach_captions.js', { input: [item], nodes: { Start: [job], 'Build Edits': [item] } });
  const outStr = execSync(att.json.local_command, { cwd: tmp, shell: '/bin/sh' }).toString().trim();
  assert.strictEqual(outStr, att.json.local_output);
  assert.ok(att.json.local_output.startsWith(path.join(store, 'p_1__touch_PWNED')), 'production ID sanitised in the path');
  assert.ok(!fs.existsSync(path.join(tmp, 'PWNED')));
  for (const f of [att.json.local_output, att.json.local_poster, att.json.local_captions]) assert.ok(fs.statSync(f).size > 0, `${f} written`);
  assert.strictEqual(fs.readFileSync(att.json.local_captions, 'utf8'), ass);
  const p2 = JSON.parse(sh(`ffprobe -v error -show_streams -of json '${att.json.local_output}'`));
  assert.strictEqual(p2.streams.find(s => s.codec_type === 'video').height, 1920);
  console.log('Server render ok: captions written from the edit, MP4 and poster saved in the production folder.');
})().catch(e => { console.error(e.stderr ? e.stderr.toString().slice(-2000) : e); process.exit(1); });
