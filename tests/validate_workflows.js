// Structural checks for the generated workflows:
// - JSON shape, unique node names/ids, connections point at real nodes
// - every node is reachable from a trigger
// - every Code node compiles
// - every $('Node') reference names a node in the same workflow
// - every config.workflows.<key> referenced exists in the Config node
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const dir = path.join(__dirname, '..', 'workflows');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
const TRIGGERS = new Set(['n8n-nodes-base.executeWorkflowTrigger', 'n8n-nodes-base.webhook', 'n8n-nodes-base.formTrigger',
  'n8n-nodes-base.manualTrigger', 'n8n-nodes-base.errorTrigger', 'n8n-nodes-base.scheduleTrigger']);
let errors = 0;
const fail = (f, msg) => { errors++; console.error(`✗ ${f}: ${msg}`); };

const cfgSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'nodes', 'config', 'config.js'), 'utf8');
const config = vm.runInNewContext(`(function(){${cfgSrc}})()`)[0].json;

for (const f of files) {
  const wf = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const names = new Set();
  const ids = new Set();
  for (const n of wf.nodes) {
    if (names.has(n.name)) fail(f, `duplicate node name ${n.name}`);
    if (ids.has(n.id)) fail(f, `duplicate node id ${n.id}`);
    names.add(n.name); ids.add(n.id);
    if (!n.type || !n.typeVersion || !Array.isArray(n.position)) fail(f, `node ${n.name} missing type/version/position`);
  }
  const adj = {};
  for (const [from, c] of Object.entries(wf.connections)) {
    if (!names.has(from)) fail(f, `connection from unknown node ${from}`);
    (c.main || []).forEach(outs => (outs || []).forEach(t => {
      if (!names.has(t.node)) fail(f, `connection ${from} -> unknown ${t.node}`);
      (adj[from] = adj[from] || []).push(t.node);
    }));
  }
  const seen = new Set();
  const stack = wf.nodes.filter(n => TRIGGERS.has(n.type)).map(n => n.name);
  if (!stack.length) fail(f, 'no trigger');
  while (stack.length) { const n = stack.pop(); if (seen.has(n)) continue; seen.add(n); (adj[n] || []).forEach(m => stack.push(m)); }
  wf.nodes.filter(n => n.type !== 'n8n-nodes-base.stickyNote' && !seen.has(n.name)).forEach(n => fail(f, `unreachable node ${n.name}`));
  // IF/Switch outputs within range.
  wf.nodes.forEach(n => {
    const outs = ((wf.connections[n.name] || {}).main || []).length;
    if (n.type === 'n8n-nodes-base.if' && outs > 2) fail(f, `${n.name}: IF has ${outs} outputs`);
    if (n.type === 'n8n-nodes-base.switch' && outs > n.parameters.numberOutputs) fail(f, `${n.name}: switch uses ${outs} outputs of ${n.parameters.numberOutputs}`);
  });
  // Code compiles; node references resolve.
  const refRe = /\$\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const n of wf.nodes) {
    const texts = [];
    if (n.type === 'n8n-nodes-base.code') {
      try { new vm.Script(`(async function(){\n${n.parameters.jsCode}\n})`, { filename: `${f}:${n.name}` }); }
      catch (e) { fail(f, `Code node "${n.name}" does not compile: ${e.message}`); }
      texts.push(n.parameters.jsCode);
    }
    texts.push(JSON.stringify(n.parameters));
    for (const t of texts) {
      let m;
      while ((m = refRe.exec(t))) if (!names.has(m[1])) fail(f, `node "${n.name}" references missing node $('${m[1]}')`);
      const wk = /workflows\.([a-z_]+)/g;
      while ((m = wk.exec(t))) if (!(m[1] in config.workflows)) fail(f, `node "${n.name}" uses unknown config.workflows.${m[1]}`);
    }
    // Expressions referencing .item need a paired lineage; flag .item use inside Code "all items" mode.
    if (n.type === 'n8n-nodes-base.code' && !n.parameters.mode && /\$\([^)]*\)\.item\b/.test(n.parameters.jsCode)) fail(f, `Code node "${n.name}" uses .item in run-once-for-all mode`);
  }
  // Config keys used in code exist.
  for (const n of wf.nodes.filter(x => x.type === 'n8n-nodes-base.code')) {
    const re = /config\.(ai|pricing|render|captions|edit|voice|qc|shorts|cloudinary|shotstack|transcription|gemini_upload|youtube_downloader|budget|notify|output|youtube)\.([a-z_0-9]+)/g;
    let m;
    while ((m = re.exec(n.parameters.jsCode))) if (!(m[2] in config[m[1]])) fail(f, `node "${n.name}" uses config.${m[1]}.${m[2]} which Config does not define`);
  }
  console.log(`${errors ? '·' : '✓'} ${f} (${wf.nodes.length} nodes)`);
}
if (errors) { console.error(`\n${errors} problem(s)`); process.exit(1); }
console.log('\nAll workflows pass structural checks.');
