//@include common
//@include director_tools
const st = $input.first().json;
const out = st.convs.filter(c => !c.done).map(c => ({ json: {
  ref: c.short_id, ...c.request, messages: c.messages, tools: DIRECTOR_TOOLS,
} }));
return out.length ? out : [{ json: { ref: '_none', _none: true } }];
