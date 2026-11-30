//@include common
// Translates provider-neutral requests into Gemini, OpenAI (Responses API) or Anthropic (Messages API)
// bodies. One call = one provider. Supports multimodal input, JSON output and tool calling.
//
// Request item: { ref, provider, model, system, messages[], tools[], json, max_output_tokens,
//                 temperature, media_resolution, effort, pricing }
// messages: {role:'user', parts:[{text}|{media:{kind:'file_uri'|'inline'|'url', uri, mime, data, start_sec?, end_sec?}}]}
//           {role:'assistant', text, tool_calls:[{id,name,args}], raw}
//           {role:'tool', results:[{id,name,result}]}

function geminiSchema(s) {
  if (Array.isArray(s)) return s.map(geminiSchema);
  if (!s || typeof s !== 'object') return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === 'additionalProperties' || k === '$schema') continue;
    if (k === 'type' && typeof v === 'string') out.type = v.toUpperCase();
    else if (k === 'properties') out.properties = Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, geminiSchema(pv)]));
    else out[k] = geminiSchema(v);
  }
  return out;
}

function toGemini(r) {
  const contents = [];
  for (const m of r.messages || []) {
    if (m.role === 'user') {
      contents.push({ role: 'user', parts: (m.parts || []).map(p => {
        if (p.text !== undefined) return { text: String(p.text) };
        const md = p.media || {};
        if (md.kind === 'inline') return { inline_data: { mime_type: md.mime, data: md.data } };
        const part = { file_data: { file_uri: md.uri, ...(md.mime ? { mime_type: md.mime } : {}) } };
        if (md.start_sec !== undefined || md.end_sec !== undefined) {
          part.videoMetadata = {};
          if (md.start_sec !== undefined) part.videoMetadata.startOffset = `${Math.floor(md.start_sec)}s`;
          if (md.end_sec !== undefined) part.videoMetadata.endOffset = `${Math.ceil(md.end_sec)}s`;
        }
        return part;
      }) });
    } else if (m.role === 'assistant') {
      if (m.raw && m.raw.provider === 'gemini') { contents.push(m.raw.content); continue; }
      const parts = [];
      if (m.text) parts.push({ text: m.text });
      (m.tool_calls || []).forEach(tc => parts.push({ functionCall: { name: tc.name, args: tc.args || {} } }));
      contents.push({ role: 'model', parts });
    } else if (m.role === 'tool') {
      contents.push({ role: 'user', parts: (m.results || []).map(t => ({ functionResponse: { name: t.name, response: { result: t.result } } })) });
    }
  }
  const gen = { maxOutputTokens: r.max_output_tokens || 8192 };
  if (r.temperature !== undefined && r.temperature !== null) gen.temperature = r.temperature;
  if (r.media_resolution) gen.mediaResolution = r.media_resolution;
  const body = { contents, generationConfig: gen };
  if (r.system) body.systemInstruction = { parts: [{ text: r.system }] };
  if (r.tools && r.tools.length) {
    body.tools = [{ functionDeclarations: r.tools.map(t => ({ name: t.name, description: t.description, parameters: geminiSchema(t.parameters) })) }];
    body.toolConfig = { functionCallingConfig: { mode: 'AUTO' } };
  } else if (r.json) {
    gen.responseMimeType = 'application/json';
    if (r.json_schema) gen.responseJsonSchema = r.json_schema;
  }
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(r.model)}:generateContent`,
    body,
  };
}

function toOpenAI(r, warnings) {
  const input = [];
  for (const m of r.messages || []) {
    if (m.role === 'user') {
      const content = [];
      (m.parts || []).forEach(p => {
        if (p.text !== undefined) content.push({ type: 'input_text', text: String(p.text) });
        else {
          const md = p.media || {};
          if (!String(md.mime || '').startsWith('image/')) { warnings.push(`openai: skipped ${md.mime || 'media'} input (images only)`); return; }
          content.push({ type: 'input_image', image_url: md.kind === 'inline' ? `data:${md.mime};base64,${md.data}` : md.uri });
        }
      });
      input.push({ role: 'user', content });
    } else if (m.role === 'assistant') {
      if (m.raw && m.raw.provider === 'openai') { input.push(...m.raw.output); continue; }
      if (m.text) input.push({ role: 'assistant', content: [{ type: 'output_text', text: m.text }] });
      (m.tool_calls || []).forEach(tc => input.push({ type: 'function_call', call_id: tc.id, name: tc.name, arguments: JSON.stringify(tc.args || {}) }));
    } else if (m.role === 'tool') {
      (m.results || []).forEach(t => input.push({ type: 'function_call_output', call_id: t.id, output: JSON.stringify(t.result) }));
    }
  }
  const body = { model: r.model, input, max_output_tokens: r.max_output_tokens || 8192 };
  if (r.system) body.instructions = r.system;
  if (r.temperature !== undefined && r.temperature !== null) body.temperature = r.temperature;
  if (r.effort) body.reasoning = { effort: r.effort };
  if (r.tools && r.tools.length) body.tools = r.tools.map(t => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: false }));
  if (r.json) body.text = { format: r.json_schema ? { type: 'json_schema', name: 'output', schema: r.json_schema, strict: false } : { type: 'json_object' } };
  return { url: 'https://api.openai.com/v1/responses', body };
}

function toAnthropic(r, warnings) {
  const messages = [];
  for (const m of r.messages || []) {
    if (m.role === 'user') {
      const content = [];
      (m.parts || []).forEach(p => {
        if (p.text !== undefined) content.push({ type: 'text', text: String(p.text) });
        else {
          const md = p.media || {};
          if (!String(md.mime || '').startsWith('image/')) { warnings.push(`anthropic: skipped ${md.mime || 'media'} input (images only)`); return; }
          content.push({ type: 'image', source: md.kind === 'inline' ? { type: 'base64', media_type: md.mime, data: md.data } : { type: 'url', url: md.uri } });
        }
      });
      messages.push({ role: 'user', content });
    } else if (m.role === 'assistant') {
      if (m.raw && m.raw.provider === 'anthropic') { messages.push({ role: 'assistant', content: m.raw.content }); continue; }
      const content = [];
      if (m.text) content.push({ type: 'text', text: m.text });
      (m.tool_calls || []).forEach(tc => content.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args || {} }));
      messages.push({ role: 'assistant', content });
    } else if (m.role === 'tool') {
      messages.push({ role: 'user', content: (m.results || []).map(t => ({ type: 'tool_result', tool_use_id: t.id, content: JSON.stringify(t.result) })) });
    }
  }
  const body = { model: r.model, max_tokens: r.max_output_tokens || 16000, messages };
  let system = r.system || '';
  if (r.json && !(r.tools && r.tools.length)) system += '\n\nRespond with a single JSON object and nothing else.';
  if (system) body.system = system;
  if (r.effort) body.output_config = { effort: r.effort };
  if (r.tools && r.tools.length) body.tools = r.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }));
  return { url: 'https://api.anthropic.com/v1/messages', body };
}

const out = $input.all().map((item, i) => {
  const r = item.json;
  const warnings = [];
  let built;
  if (r.provider === 'gemini') built = toGemini(r);
  else if (r.provider === 'openai') built = toOpenAI(r, warnings);
  else if (r.provider === 'anthropic') built = toAnthropic(r, warnings);
  else throw new Error(`Unknown AI provider "${r.provider}". Use gemini, openai or anthropic.`);
  const providerIndex = { gemini: 0, openai: 1, anthropic: 2 }[r.provider];
  return { json: { ref: r.ref, provider: r.provider, model: r.model, provider_index: providerIndex, url: built.url, body: built.body, pricing: r.pricing || null, warnings }, pairedItem: { item: i } };
});
const providers = new Set(out.map(o => o.json.provider));
if (providers.size > 1) throw new Error('LLM Gateway: all items in one call must use the same provider.');
return out;
