// LLM gateway: request translation and response normalisation for Gemini, OpenAI and Anthropic,
// including a tool-calling round trip.
const assert = require('assert');
const { runNode } = require('./harness');

const tools = [{ name: 'search_shots', description: 'find shots', parameters: { type: 'object', properties: { query: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } } }, required: ['query'], additionalProperties: false } }];
const base = {
  ref: 'r1', model: 'm', system: 'be brief', tools, max_output_tokens: 1000, pricing: { in_per_m: 1, out_per_m: 10 },
  messages: [
    { role: 'user', parts: [{ media: { kind: 'file_uri', uri: 'https://www.youtube.com/watch?v=abc' } }, { text: 'find the fire' }] },
    { role: 'assistant', text: '', tool_calls: [{ id: 'call_1', name: 'search_shots', args: { query: 'fire' } }] },
    { role: 'tool', results: [{ id: 'call_1', name: 'search_shots', result: { results: [] } }] },
  ],
};

(async () => {
  // Gemini
  let [g] = await runNode('gateway/build_request.js', { input: [{ ...base, provider: 'gemini' }] });
  assert.ok(g.json.url.endsWith('/models/m:generateContent'));
  const gb = g.json.body;
  assert.strictEqual(gb.contents[0].parts[0].file_data.file_uri, 'https://www.youtube.com/watch?v=abc');
  assert.strictEqual(gb.contents[1].parts[0].functionCall.name, 'search_shots');
  assert.strictEqual(gb.contents[2].parts[0].functionResponse.name, 'search_shots');
  assert.strictEqual(gb.tools[0].functionDeclarations[0].parameters.type, 'OBJECT');
  assert.ok(!('additionalProperties' in gb.tools[0].functionDeclarations[0].parameters));
  assert.ok(!gb.generationConfig.responseMimeType, 'no JSON mode together with tools');
  let [gn] = await runNode('gateway/normalize_response.js', {
    input: [{ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'search_shots', args: { query: 'smoke' } } }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 50, thoughtsTokenCount: 50 } }],
    nodes: { 'Build Request': [g] } });
  assert.strictEqual(gn.json.tool_calls[0].args.query, 'smoke');
  assert.strictEqual(gn.json.cost_usd, 0.002);
  assert.strictEqual(gn.json.assistant_message.raw.provider, 'gemini');
  // JSON mode without tools.
  [g] = await runNode('gateway/build_request.js', { input: [{ ...base, tools: [], json: true, provider: 'gemini', media_resolution: 'MEDIA_RESOLUTION_LOW' }] });
  assert.strictEqual(g.json.body.generationConfig.responseMimeType, 'application/json');
  [gn] = await runNode('gateway/normalize_response.js', { input: [{ candidates: [{ content: { parts: [{ text: '```json\n{"a":1}\n```' }] } }] }], nodes: { 'Build Request': [g] } });
  assert.strictEqual(gn.json.json.a, 1);

  // OpenAI Responses API
  const [o] = await runNode('gateway/build_request.js', { input: [{ ...base, provider: 'openai', json: true }] });
  const ob = o.json.body;
  assert.strictEqual(o.json.url, 'https://api.openai.com/v1/responses');
  assert.ok(o.json.warnings.some(w => w.includes('skipped')), 'video input skipped with a warning');
  assert.ok(ob.input.some(i => i.type === 'function_call' && i.call_id === 'call_1'));
  assert.ok(ob.input.some(i => i.type === 'function_call_output' && i.call_id === 'call_1'));
  assert.strictEqual(ob.tools[0].type, 'function');
  const [on] = await runNode('gateway/normalize_response.js', {
    input: [{ status: 'completed', output: [{ type: 'function_call', call_id: 'call_2', name: 'search_shots', arguments: '{"query":"door"}' }], usage: { input_tokens: 10, output_tokens: 5 } }],
    nodes: { 'Build Request': [o] } });
  assert.strictEqual(on.json.tool_calls[0].id, 'call_2');
  assert.strictEqual(on.json.tool_calls[0].args.query, 'door');

  // Anthropic Messages API
  const [a] = await runNode('gateway/build_request.js', { input: [{ ...base, provider: 'anthropic', model: 'claude-opus-5-5', effort: 'medium' }] });
  const ab = a.json.body;
  assert.strictEqual(ab.tools[0].input_schema.type, 'object');
  assert.strictEqual(ab.messages[1].content[0].type, 'tool_use');
  assert.strictEqual(ab.messages[2].content[0].type, 'tool_result');
  assert.strictEqual(ab.output_config.effort, 'medium');
  assert.ok(!('temperature' in ab));
  const [an] = await runNode('gateway/normalize_response.js', {
    input: [{ content: [{ type: 'thinking', thinking: '' }, { type: 'tool_use', id: 'tu_1', name: 'search_shots', input: { query: 'ash' } }], stop_reason: 'tool_use', usage: { input_tokens: 100, output_tokens: 20 } }],
    nodes: { 'Build Request': [a] } });
  assert.strictEqual(an.json.tool_calls[0].id, 'tu_1');
  assert.strictEqual(an.json.assistant_message.raw.content.length, 2, 'thinking blocks are replayed unchanged');
  const [ar] = await runNode('gateway/normalize_response.js', { input: [{ content: [], stop_reason: 'refusal', usage: {} }], nodes: { 'Build Request': [a] } });
  assert.strictEqual(ar.json.ok, false);

  // HTTP errors become ok:false with a message.
  const [he] = await runNode('gateway/normalize_response.js', { input: [{ error: { message: '429 rate limited' } }], nodes: { 'Build Request': [a] } });
  assert.strictEqual(he.json.ok, false);
  assert.ok(he.json.error.includes('429'));

  // Mixed providers in one call are refused.
  await assert.rejects(runNode('gateway/build_request.js', { input: [{ ...base, provider: 'gemini' }, { ...base, provider: 'openai' }] }));
  console.log('Gateway ok: Gemini, OpenAI and Anthropic requests, tool calls, JSON parsing, errors.');
})().catch(e => { console.error(e); process.exit(1); });
