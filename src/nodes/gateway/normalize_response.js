//@include common
// Converts provider responses into one shape:
// { ref, ok, provider, model, text, json, tool_calls[], assistant_message, usage{input,output}, cost_usd, finish, error, warnings }
function fromGemini(res) {
  const cand = (res.candidates || [])[0] || {};
  const parts = (cand.content && cand.content.parts) || [];
  const text = parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('');
  const calls = parts.filter(p => p.functionCall).map((p, k) => ({ id: p.functionCall.id || `call_${k}`, name: p.functionCall.name, args: p.functionCall.args || {} }));
  const u = res.usageMetadata || {};
  const blocked = res.promptFeedback && res.promptFeedback.blockReason;
  return {
    text, calls, finish: cand.finishReason || (blocked ? 'BLOCKED' : ''),
    usage: { input: u.promptTokenCount || 0, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) },
    raw: { provider: 'gemini', content: cand.content || { role: 'model', parts: [] } },
    error: blocked ? `Gemini blocked the prompt: ${blocked}` : (!cand.content && !blocked ? `Gemini returned no content (${cand.finishReason || 'unknown'})` : null),
  };
}
function fromOpenAI(res) {
  const output = res.output || [];
  const text = output.filter(o => o.type === 'message').flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('');
  const calls = output.filter(o => o.type === 'function_call').map(o => ({ id: o.call_id, name: o.name, args: parseJsonLoose(o.arguments) || {} }));
  const u = res.usage || {};
  return {
    text, calls, finish: res.status === 'incomplete' ? `incomplete:${(res.incomplete_details || {}).reason || ''}` : (res.status || ''),
    usage: { input: u.input_tokens || 0, output: u.output_tokens || 0 },
    raw: { provider: 'openai', output },
    error: res.status === 'failed' ? ((res.error && res.error.message) || 'OpenAI response failed') : null,
  };
}
function fromAnthropic(res) {
  const content = res.content || [];
  const text = content.filter(c => c.type === 'text').map(c => c.text).join('');
  const calls = content.filter(c => c.type === 'tool_use').map(c => ({ id: c.id, name: c.name, args: c.input || {} }));
  const u = res.usage || {};
  return {
    text, calls, finish: res.stop_reason || '',
    usage: { input: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), output: u.output_tokens || 0 },
    raw: { provider: 'anthropic', content },
    error: res.stop_reason === 'refusal' ? `Claude declined the request (${(res.stop_details && res.stop_details.category) || 'refusal'})` : null,
  };
}

return $input.all().map((item, i) => {
  const req = (pick('Build Request', i) || {}).json || {};
  const res = item.json || {};
  const base = { ref: req.ref, provider: req.provider, model: req.model, warnings: req.warnings || [] };
  const httpErr = errorOf(res);
  if (httpErr) return { json: { ...base, ok: false, error: httpErr, text: '', json: null, tool_calls: [], usage: { input: 0, output: 0 }, cost_usd: 0 }, pairedItem: { item: i } };
  const n = req.provider === 'gemini' ? fromGemini(res) : req.provider === 'openai' ? fromOpenAI(res) : fromAnthropic(res);
  const price = req.pricing || { in_per_m: 0, out_per_m: 0 };
  const cost = round((n.usage.input * (price.in_per_m || 0) + n.usage.output * (price.out_per_m || 0)) / 1e6, 5);
  const parsed = n.calls.length ? null : parseJsonLoose(n.text);
  return {
    json: {
      ...base, ok: !n.error, error: n.error, text: n.text, json: parsed, tool_calls: n.calls,
      assistant_message: { role: 'assistant', text: n.text, tool_calls: n.calls, raw: n.raw },
      usage: n.usage, cost_usd: cost, finish: n.finish,
    },
    pairedItem: { item: i },
  };
});
