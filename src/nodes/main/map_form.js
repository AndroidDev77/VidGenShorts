// Maps the n8n Form fields to the standard input.
const f = $input.first();
const j = f.json;
const num = v => (v === undefined || v === null || v === '' ? undefined : Number(v));
const files = f.binary ? Object.keys(f.binary) : [];
return [{ json: { action: 'new', input: {
  source_url: j['Video URL'] || '', max_shorts: num(j['Number of Shorts']), target_min_sec: num(j['Minimum seconds']), target_max_sec: num(j['Maximum seconds']),
  notes: j['Notes for the storyteller'] || '', voice_id: j['Narration voice ID'] || '', trigger: 'form',
} }, binary: files.length ? { data: f.binary[files[0]] } : undefined }];
