// Checks every generated node against the real n8n node descriptions:
// node type exists, typeVersion is supported, and every top-level parameter name is defined.
// Usage: N8N_NODES=/path/to/node_modules/n8n-nodes-base node tests/check_node_schemas.js
const fs = require('fs');
const path = require('path');

const base = process.env.N8N_NODES;
if (!base || !fs.existsSync(base)) { console.log('Set N8N_NODES to an installed n8n-nodes-base package to run this check.'); process.exit(0); }
const pkg = require(path.join(base, 'package.json'));
const nodeFiles = pkg.n8n.nodes.map(p => path.join(base, p));
const byType = {};
for (const f of nodeFiles) {
  let mod;
  try { mod = require(f); } catch (e) { continue; }
  for (const Cls of Object.values(mod)) {
    if (typeof Cls !== 'function') continue;
    let inst;
    try { inst = new Cls(); } catch (e) { continue; }
    if (inst.nodeVersions) {
      const d = inst.description || {};
      for (const [v, n] of Object.entries(inst.nodeVersions)) byType[`n8n-nodes-base.${d.name || n.description.name}`] = { ...(byType[`n8n-nodes-base.${d.name || n.description.name}`] || {}), [v]: n.description };
    } else if (inst.description) {
      const d = inst.description;
      const versions = Array.isArray(d.version) ? d.version : [d.version];
      byType[`n8n-nodes-base.${d.name}`] = { ...(byType[`n8n-nodes-base.${d.name}`] || {}), ...Object.fromEntries(versions.map(v => [v, d])) };
    }
  }
}
const dir = path.join(__dirname, '..', 'workflows');
let problems = 0;
const seen = new Set();
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.json'))) {
  const wf = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const n of wf.nodes) {
    const versions = byType[n.type];
    if (!versions) { problems++; console.error(`✗ ${f} ${n.name}: unknown node type ${n.type}`); continue; }
    const desc = versions[n.typeVersion] || versions[String(n.typeVersion)];
    if (!desc) { problems++; console.error(`✗ ${f} ${n.name}: ${n.type} has no typeVersion ${n.typeVersion} (has ${Object.keys(versions).join(', ')})`); continue; }
    const props = new Set((desc.properties || []).map(p => p.name));
    for (const k of Object.keys(n.parameters || {})) {
      if (!props.has(k)) { problems++; console.error(`✗ ${f} ${n.name}: ${n.type}@${n.typeVersion} has no parameter "${k}"`); }
    }
    // Check option values for simple option-type params.
    for (const p of desc.properties || []) {
      const v = (n.parameters || {})[p.name];
      if (p.type === 'options' && typeof v === 'string' && !v.startsWith('=') && Array.isArray(p.options) && !p.options.some(o => o.value === v)) {
        const dup = (desc.properties || []).filter(q => q.name === p.name).some(q => (q.options || []).some(o => o.value === v));
        if (!dup) { problems++; console.error(`✗ ${f} ${n.name}: ${p.name}="${v}" not one of ${p.options.map(o => o.value).join(', ')}`); }
      }
    }
    // Nested collection / fixedCollection keys.
    const checkProps = (props, value, where) => {
      if (!value || typeof value !== 'object') return;
      for (const [k, v] of Object.entries(value)) {
        const cands = props.filter(p => p.name === k);
        if (!cands.length) { problems++; console.error(`✗ ${f} ${n.name}: ${where}.${k} is not a known option`); continue; }
        // Same-named properties can have several definitions (shown under different displayOptions);
        // accept a key if any definition allows it. resourceMapper values are free-form column maps.
        if (cands.some(p => p.type === 'resourceMapper' || p.type === 'json')) continue;
        const coll = cands.filter(p => p.type === 'collection');
        const fixed = cands.filter(p => p.type === 'fixedCollection');
        if (coll.length && v && typeof v === 'object' && !Array.isArray(v)) checkProps(coll.flatMap(p => p.options || []), v, `${where}.${k}`);
        if (fixed.length && v && typeof v === 'object') {
          for (const [gk, gv] of Object.entries(v)) {
            const grps = fixed.flatMap(p => (p.options || []).filter(o => o.name === gk));
            if (!grps.length) { problems++; console.error(`✗ ${f} ${n.name}: ${where}.${k}.${gk} is not a known group`); continue; }
            const vals = grps.flatMap(g => g.values || []);
            (Array.isArray(gv) ? gv : [gv]).forEach(entry => checkProps(vals, entry, `${where}.${k}.${gk}`));
          }
        }
      }
    };
    for (const p of desc.properties || []) {
      const v = (n.parameters || {})[p.name];
      if (v && typeof v === 'object' && (p.type === 'collection' || p.type === 'fixedCollection')) {
        const all = (desc.properties || []).filter(q => q.name === p.name);
        if (all[0] !== p) continue; // check each parameter once, against all of its definitions
        checkProps(all, { [p.name]: v }, 'parameters');
      }
    }
    seen.add(`${n.type}@${n.typeVersion}`);
  }
}
console.log(`Checked ${seen.size} node type/version pairs against n8n-nodes-base ${pkg.version}.`);
if (problems) { console.error(`${problems} problem(s)`); process.exit(1); }
console.log('All node types, versions and parameter names exist.');
