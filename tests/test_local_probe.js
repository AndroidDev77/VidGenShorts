// Local ffprobe path in Source Ingest: the quoted command runs, parses, and fills job.source.
// The file name contains a quote and a semicolon to prove the URL cannot break out of the command.
const assert = require('assert');
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runNode } = require('./harness');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vgs-probe-'));
  const src = path.join(tmp, "it's; touch PWNED.mp4");
  execSync(`ffmpeg -y -loglevel error -f lavfi -i testsrc2=size=1280x720:rate=25:duration=3 -f lavfi -i sine=duration=3 -c:v libx264 -preset ultrafast -c:a aac -shortest "${src}"`);
  const cfgSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'nodes', 'config', 'config.js'), 'utf8');
  const config = new Function(cfgSrc)()[0].json;
  const job = { production_id: 'p1', config, source: { media_url: src }, events: [], costs: { ledger: [], total_usd: 0 }, errors: [] };
  const [pr] = await runNode('ingest/probe_request.js', { input: [job] });
  assert.strictEqual(pr.json._probe_local, true, 'local executor probes locally');
  let stdout = '', stderr = '';
  try { stdout = execSync(pr.json._ffprobe_cmd, { cwd: tmp, shell: '/bin/sh' }).toString(); } catch (e) { stderr = String(e.stderr); }
  assert.ok(!fs.existsSync(path.join(tmp, 'PWNED.mp4')) && !fs.existsSync(path.join(tmp, 'PWNED')), 'no command injection');
  const [parsed] = await runNode('ingest/parse_ffprobe.js', { input: [{ stdout, stderr, exitCode: 0 }] });
  const [info] = await runNode('ingest/source_info.js', { input: [parsed.json], nodes: { 'Probe Request': [pr.json] } });
  assert.strictEqual(info.json.source.width, 1280);
  assert.strictEqual(info.json.source.fps, 25);
  assert.ok(Math.abs(info.json.source.duration_sec - 3) < 0.2);
  assert.strictEqual(info.json.source.has_audio, true);
  const [bad] = await runNode('ingest/parse_ffprobe.js', { input: [{ stdout: '', stderr: 'No such file' }] });
  const [halted] = await runNode('ingest/source_info.js', { input: [bad.json], nodes: { 'Probe Request': [pr.json] } });
  assert.strictEqual(halted.json.halt.reason, 'probe_failed');
  console.log('Local probe ok: ffprobe quoted safely, 1280x720 25 fps 3 s with audio.');
})().catch(e => { console.error(e); process.exit(1); });
