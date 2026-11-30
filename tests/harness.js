// Loads the inlined Code-node libraries into a sandbox so tests can call them directly.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
function loadLibs(extraGlobals = {}) {
  const ctx = vm.createContext({ console, ...extraGlobals });
  for (const f of ['common.js', 'edl.js', 'director_tools.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', f), 'utf8'), ctx, { filename: f });
  }
  return ctx;
}
// Runs a Code node body (as built) with mocked $input / $() and returns its result.
async function runNode(rel, { input = [], nodes = {}, subs = {}, extra = {} } = {}) {
  let code = fs.readFileSync(path.join(__dirname, '..', 'src', 'nodes', rel), 'utf8');
  const common = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'common.js'), 'utf8');
  const edl = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'edl.js'), 'utf8');
  code = code.replace(/\/\/@include ([a-z_]+)/g, (_, m) => fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', m + '.js'), 'utf8'));
  for (const [k, v] of Object.entries(subs)) code = code.split('{{' + k + '}}').join(String(v));
  const isItem = j => j && j.json && typeof j.json === 'object' && Object.keys(j).every(k => ['json', 'binary', 'pairedItem'].includes(k));
  const wrap = arr => arr.map((j, i) => (isItem(j) ? j : { json: j, pairedItem: { item: i } }));
  const $input = { all: () => wrap(input), first: () => wrap(input)[0], item: wrap(input)[0] };
  const $ = name => {
    if (!(name in nodes)) throw new Error(`node ${name} not mocked`);
    const items = wrap(nodes[name]);
    return { all: () => items, first: () => items[0], itemMatching: i => items[i], item: items[0] };
  };
  const ctx = vm.createContext({ console, Buffer, $input, $, $execution: { id: 'test-exec', resumeUrl: 'http://x/resume' }, $now: new Date(), ...extra });
  const fn = vm.runInContext(`(async function(){\n${code}\n})`, ctx, { filename: rel });
  return fn.call({ helpers: {} });
}
module.exports = { loadLibs, runNode };
