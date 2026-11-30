// Runs the Code-node logic of each stage on fixture data with mocked n8n globals, chaining the
// outputs the way the workflows do. Provider responses are fakes shaped like each API's documented
// response, so this checks our logic, not the providers.
const assert = require('assert');
const { runNode } = require('./harness');

const cfgItems = (async () => (await runNode('config/config.js'))[0].json)();
const J = x => JSON.parse(JSON.stringify(x));

(async () => {
  const config = await cfgItems;
  config.public_base_url = 'https://n8n.example.com';

  // ---------- Create production ----------
  const raw = { json: { action: 'new', input: { source_url: 'https://cdn.example.com/film.mp4', max_shorts: 1, trigger: 'test' } } };
  let [created] = await runNode('main/create_production.js', { nodes: { 'Raw Input': [raw], 'Load Config': [config] } });
  let job = created.json;
  assert.strictEqual(job._action, 'new');
  assert.ok(/^vgs_\d{8}_/.test(job.production_id));

  // ---------- Ingest: classify + probe ----------
  let [c] = await runNode('ingest/classify.js', { input: [job] });
  assert.strictEqual(c.json.source.kind, 'direct');
  [c] = await runNode('ingest/direct_url.js', { input: [c.json] });
  {
    // Local storage (default): a URL source is downloaded once into the production folder.
    const [ps] = await runNode('ingest/plan_storage.js', { input: [c.json] });
    assert.ok(ps.json._fetch_cmd.includes(`curl -sSfL --proto =http,https`) && ps.json._fetch_cmd.includes(`'/data/vidgen/${job.production_id}/source.mp4'`));
    const [dl] = await runNode('ingest/apply_download.js', { input: [{ exitCode: 0, stdout: 'ok', stderr: '' }], nodes: { 'Plan Source Storage': [ps.json] } });
    assert.strictEqual(dl.json.source.media_url, `/data/vidgen/${job.production_id}/source.mp4`);
    assert.ok(dl.json._fetch_cmd === undefined && !dl.json.halt);
    const [dlBad] = await runNode('ingest/apply_download.js', { input: [{ exitCode: 22, stdout: '', stderr: 'curl: (22) 404' }], nodes: { 'Plan Source Storage': [ps.json] } });
    assert.strictEqual(dlBad.json.halt.reason, 'download_failed');
    // Uploaded file: written into the production folder.
    const up = { json: { ...J(c.json), source: { kind: 'upload' } }, binary: { data: { fileName: 'My Film.MOV', mimeType: 'video/quicktime', data: '' } } };
    const [pu] = await runNode('ingest/prepare_upload.js', { input: [up] });
    assert.strictEqual(pu.json._upload.path, `/data/vidgen/${job.production_id}/source.mov`);
    assert.ok(pu.binary && pu.binary.data, 'binary kept for the write');
    const [ru] = await runNode('ingest/restore_upload.js', { input: [{ exitCode: 0, stdout: '', stderr: '' }], nodes: { 'Prepare Upload': [pu] } });
    assert.ok(ru.binary.data);
    const [lu] = await runNode('ingest/apply_local_upload.js', { input: [{ ...ru.json, fileName: pu.json._upload.path }], nodes: { 'Prepare Upload': [pu], 'Restore Upload': [ru] } });
    assert.strictEqual(lu.json.source.media_url, pu.json._upload.path);
    const [luBad] = await runNode('ingest/apply_local_upload.js', { input: [{ error: 'EACCES: permission denied' }], nodes: { 'Prepare Upload': [pu], 'Restore Upload': [ru] } });
    assert.strictEqual(luBad.json.halt.reason, 'upload_failed');
  }
  const [pr] = await runNode('ingest/probe_request.js', { input: [c.json] });
  assert.ok(pr.json._probe_url.includes('/edit/stage/probe/https%3A%2F%2Fcdn.example.com'));
  const probe = { success: true, response: { metadata: { streams: [{ codec_type: 'video', width: 1920, height: 1080, r_frame_rate: '24000/1001' }, { codec_type: 'audio' }], format: { duration: '600.5', size: '400000000' } } } };
  [c] = await runNode('ingest/source_info.js', { input: [probe], nodes: { 'Probe Request': [pr.json] } });
  job = c.json;
  assert.strictEqual(job.source.width, 1920);
  assert.strictEqual(job.source.has_audio, true);
  assert.ok(!job.halt);

  // YouTube without downloader halts honestly.
  let [yt] = await runNode('ingest/classify.js', { input: [{ ...J(created.json), input: { ...created.json.input, source_url: 'https://www.youtube.com/shorts/8HMpEnw6yGc' } }] });
  assert.strictEqual(yt.json.source.youtube_id, '8HMpEnw6yGc');
  [yt] = await runNode('ingest/apply_youtube.js', { input: [{ items: [] }], nodes: { 'Classify Source': [yt.json] } });
  [yt] = await runNode('ingest/no_downloader.js', { input: [yt.json] });
  assert.strictEqual(yt.json.halt.reason, 'youtube_needs_downloader');

  // ---------- Transcribe (Gemini, the default) ----------
  {
    const [gp] = await runNode('transcribe/prepare.js', { input: [job] });
    assert.strictEqual(gp.json._route, 2);
    assert.strictEqual(gp.json._upload.length, 1, 'non-YouTube source is uploaded to Gemini');
    const [gu] = await runNode('transcribe/gemini_apply_upload.js', { input: [{ ok: true, file_uri: 'https://generativelanguage.googleapis.com/v1beta/files/src', file_name: 'files/src', expires_at: new Date(Date.now() + 47 * 3600e3).toISOString() }], nodes: { 'Prepare Transcription': [gp.json] } });
    assert.ok(gu.json.source.gemini_file_uri.endsWith('/files/src'));
    // 600 s source with 4-minute windows -> 3 requests, each clipped with offsets.
    const long = J(gu.json); long.config.transcription.gemini.chunk_minutes = 4;
    const reqs = await runNode('transcribe/build_gemini.js', { input: [long] });
    assert.strictEqual(reqs.length, 3);
    const [gb] = await runNode('gateway/build_request.js', { input: [reqs[1].json] });
    assert.deepStrictEqual(J(gb.json.body.contents[0].parts[0].videoMetadata), { startOffset: '240s', endOffset: '480s' });
    // Window 1 answers in absolute time, window 2 relative to its clip (gets shifted).
    const outs = [
      { ref: 'w0', ok: true, json: { language: 'en', utterances: [{ s: 100, e: 102.8, sp: 'A', text: 'I told you never to come back here.' }] }, cost_usd: 0.01, usage: { input: 1000 } },
      { ref: 'w1', ok: true, json: { utterances: [{ s: 10, e: 12, sp: 'B', text: 'You did not listen.' }], audio_events: [{ s: 11, e: 11.5, label: 'door slam' }] }, cost_usd: 0.01, usage: { input: 1000 } },
      { ref: 'w2', ok: true, json: { utterances: [] }, cost_usd: 0.01, usage: { input: 1000 } },
    ];
    const [gn] = await runNode('transcribe/normalize_gemini.js', { input: outs, nodes: { 'Build Gemini Transcript': reqs, 'Gemini Ready?': [long] } });
    const tr = gn.json.transcript;
    assert.strictEqual(tr.provider, 'gemini');
    assert.strictEqual(tr.utterances[1].s, 250, 'clip-relative times shifted into source time');
    assert.strictEqual(tr.words.length, 12);
    assert.ok(tr.words[0].s >= 100 && tr.words[7].e <= 102.8 && tr.words[8].s >= 250);
    assert.strictEqual(tr.audio_events[0].s, 251);
    assert.ok(gn.json._route === undefined && !gn.json.halt);
    const [bad] = await runNode('transcribe/normalize_gemini.js', { input: [{ ref: 'w0', ok: false, error: '400 bad request' }], nodes: { 'Build Gemini Transcript': reqs.slice(0, 1), 'Gemini Ready?': [long] } });
    assert.strictEqual(bad.json.halt.reason, 'transcription_failed');
  }

  // ---------- Transcribe (AssemblyAI option) ----------
  job.config.transcription.provider = 'assemblyai';
  const [prep] = await runNode('transcribe/prepare.js', { input: [job] });
  assert.strictEqual(prep.json._aai_body.speaker_labels, true);
  const transcriptText = 'I told you never to come back here. You did not listen. Now everything is gone. We start over tomorrow.';
  const aaiWords = transcriptText.split(' ').map((w, k) => ({ text: w, start: 100000 + k * 400, end: 100000 + k * 400 + 350, speaker: k < 7 ? 'A' : 'B' }));
  const aai = { id: 't1', status: 'completed', text: transcriptText, audio_duration: 600, language_code: 'en', words: aaiWords,
    utterances: [{ speaker: 'A', start: 100000, end: 102750, text: 'I told you never to come back here.' }, { speaker: 'B', start: 102800, end: 107950, text: 'You did not listen. Now everything is gone. We start over tomorrow.' }] };
  [c] = await runNode('transcribe/normalize_aai.js', { input: [{ state: 'done', result: aai }], nodes: { 'Prepare Transcription': [prep.json] } });
  job = c.json;
  assert.strictEqual(job.transcript.words.length, aaiWords.length);
  assert.strictEqual(job.transcript.words[0].s, 100);

  // ---------- Story analysis ----------
  const [plan] = await runNode('story/plan_analysis.js', { input: [job] });
  assert.strictEqual(plan.json.story_mode, 'upload');
  const [ready] = await runNode('story/apply_upload.js', { input: [{ ok: true, file_uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc', file_name: 'files/abc', expires_at: new Date(Date.now() + 47 * 3600e3).toISOString() }], nodes: { 'Plan Analysis': [plan.json] } });
  const [jr] = await runNode('story/job_ready.js', { input: [ready.json] });
  const [areq] = await runNode('story/build_analysis.js', { input: [jr.json] });
  assert.strictEqual(areq.json.messages[0].parts[0].media.uri, 'https://generativelanguage.googleapis.com/v1beta/files/abc');
  const storyMap = {
    summary: 'A brother returns home after a fire.', genre: 'drama', tone: 'tense',
    characters: [{ id: 'c1', name: 'Mara', visual: 'red coat' }, { id: 'c2', name: 'Theo', visual: 'grey hoodie' }],
    relationships: [{ a: 'c1', b: 'c2', relation: 'siblings' }],
    events: [
      { id: 'e1', start: 20, end: 60, summary: 'Theo arrives at the burned house', characters: ['c2'], kind: 'inciting', importance: 4 },
      { id: 'e2', start: 95, end: 110, summary: 'Mara confronts Theo', characters: ['c1', 'c2'], kind: 'conflict', importance: 5, key_quote: 'I told you never to come back here.' },
      { id: 'e3', start: 400, end: 430, summary: 'They agree to rebuild', characters: ['c1', 'c2'], kind: 'resolution', importance: 4 },
      { id: 'eX', start: 9999, end: 10010, summary: 'invalid', characters: [], kind: 'aside', importance: 1 },
    ],
    conflicts: [{ id: 'k1', description: 'Blame for the fire', characters: ['c1', 'c2'], event_ids: ['e2'], resolution_event_id: 'e3' }],
    shots: [
      { id: 's001', start: 22, end: 27, desc: 'Theo walks up to the burned house, wide', characters: ['c2'], shot: 'wide', subject_x: 0.4, subject_y: 0.5, audio: 'ambient', visual_interest: 4 },
      { id: 's002', start: 30, end: 33, desc: 'close-up of charred door', characters: [], shot: 'insert', subject_x: 0.55, subject_y: 0.5, audio: 'sfx', sfx: 'creak', visual_interest: 3 },
      { id: 's003', start: 99, end: 103, desc: 'Mara shouting at Theo, close-up', characters: ['c1'], shot: 'close', subject_x: 0.3, subject_y: 0.4, audio: 'dialogue', visual_interest: 5 },
      { id: 's004', start: 103, end: 108, desc: 'Theo looks down, reaction', characters: ['c2'], shot: 'close', subject_x: 0.7, subject_y: 0.4, audio: 'dialogue', visual_interest: 4 },
      { id: 's005', start: 405, end: 412, desc: 'Mara and Theo carry planks together', characters: ['c1', 'c2'], shot: 'medium', subject_x: 0.5, subject_y: 0.5, audio: 'music', visual_interest: 4 },
    ],
    unobservable: [],
  };
  const [sm] = await runNode('story/parse_story_map.js', { input: [{ ref: 'story_map', ok: true, provider: 'gemini', model: 'gemini-2.5-pro', json: storyMap, cost_usd: 0.12, usage: { input: 90000, output: 6000 } }], nodes: { 'Job Ready': [jr.json] } });
  assert.ok(sm.json.story, JSON.stringify(sm.json.halt));
  assert.strictEqual(sm.json.story.events.length, 3, 'invalid event dropped');
  const [slreq] = await runNode('story/build_storylines.js', { input: [sm.json] });
  assert.ok(slreq.json.messages[0].parts[0].text.includes('Propose 2 different storylines'));
  const storylines = { storylines: [
    { id: 'st1', title: 'Never Come Back', logline: 'A sister blames her brother for the fire, then forgives him', event_ids: ['e1', 'e2', 'e3'], source_ranges: [{ start: 20, end: 60 }, { start: 95, end: 110 }, { start: 400, end: 430 }], hook: 'He came home to ashes', payoff: 'They rebuild together', key_dialogue: [{ start: 100, end: 102.8, speaker: 'A', text: 'I told you never to come back here.' }], standalone_score: 80, engagement_score: 85, reason: 'clear arc' },
    { id: 'st2', title: 'Weak one', logline: 'x', event_ids: ['e1'], source_ranges: [], standalone_score: 30, engagement_score: 20 },
  ] };
  [c] = await runNode('story/parse_storylines.js', { input: [{ ok: true, provider: 'gemini', json: storylines, cost_usd: 0.02 }], nodes: { 'Parse Story Map': [sm.json] } });
  job = c.json;
  assert.strictEqual(job.shorts.length, 1);
  assert.strictEqual(job.shorts[0].storyline_id, 'st1');

  // ---------- Script ----------
  const [sj] = await runNode('script/script_job.js', { input: [job] });
  const sreqs = await runNode('script/build_requests.js', { input: [sj.json] });
  assert.strictEqual(sreqs.length, 1);
  const script = { title: 'He Came Home To Ashes', description: 'A brother returns.', hashtags: ['#Shorts', '#drama'], emphasis_words: ['never', 'ashes'], segments: [
    { kind: 'narration', beat: 'hook', text: 'He came home to ashes, and his sister was waiting.', visual_intent: 'Theo at the burned house' },
    { kind: 'dialogue', beat: 'rising', source: { start: 100.1, end: 102.7 }, speaker: 'c1', text: 'I told you never to come back here.', visual_intent: 'Mara shouting' },
    { kind: 'narration', beat: 'turn', text: 'Theo had started the fire. She knew it. He knew she knew.', visual_intent: 'Theo looks down' },
    { kind: 'narration', beat: 'payoff', text: 'Weeks later they were carrying planks side by side, building it back together, one board at a time, without a word.', visual_intent: 'carrying planks' },
  ] };
  [c] = await runNode('script/parse_scripts.js', { input: [{ ref: 'sh01', ok: true, provider: 'gemini', json: script, cost_usd: 0.01 }], nodes: { 'Script Job': [sj.json] } });
  // Too short for 30-60 s: the scriptwriter loop asks for a rewrite with feedback.
  assert.strictEqual(c.json._again, true);
  assert.ok(c.json.shorts[0].rewrite_feedback.includes('too short'));
  const longer = J(script);
  longer.segments[3].text += ' The house rose again, wall by wall, through a winter of silence. Neither of them spoke about that night. But every nail was an apology, and every evening she stayed a little longer. When the roof went on, she finally said his name. And for the first time since the fire, he smiled back at her, ready to stay.';
  longer.segments[0].text += ' The road was empty, the windows black, and the smell of smoke still hung in the air.';
  const [sj2] = await runNode('script/script_job.js', { input: [c.json] });
  [c] = await runNode('script/parse_scripts.js', { input: [{ ref: 'sh01', ok: true, provider: 'gemini', json: longer, cost_usd: 0.01 }], nodes: { 'Script Job': [sj2.json] } });
  assert.strictEqual(c.json._again, false, JSON.stringify(c.json.events.slice(-2)));
  [c] = await runNode('common/return_clean.js', { input: [c.json] });
  job = c.json;
  const sh = job.shorts[0];
  assert.strictEqual(sh.status, 'scripted');
  const dlg = sh.script.segments.find(g => g.kind === 'dialogue');
  assert.strictEqual(dlg.source.start, 99.95, 'dialogue snapped to first word start - 0.05');
  assert.ok(sh.dialogue_words.length >= 7);

  // ---------- Budget checkpoint ----------
  let [cp] = await runNode('main/checkpoint.js', { input: [job], subs: { STAGE: 'script' } });
  assert.ok(!cp.json.halt);
  assert.strictEqual(cp.json._store.op, 'save');
  assert.ok(cp.json.costs.projected_usd > 0);
  const poor = J(job); poor.input.budget_usd = 0.25;
  const [cp2] = await runNode('main/checkpoint.js', { input: [poor], subs: { STAGE: 'script' } });
  assert.strictEqual(cp2.json.halt.reason, 'all_shorts_failed', 'budget drop leaves nothing, so the run stops');
  assert.strictEqual(cp2.json.shorts[0].status, 'skipped_budget');

  // ---------- Voice ----------
  const vitems = await runNode('voice/plan_voice.js', { input: [job] });
  assert.strictEqual(vitems.length, 3);
  assert.ok(vitems[1].json.eleven_body.previous_text.length > 0, 'neighbouring text passed for continuity');
  const fakeEleven = text => {
    const chars = text.split('');
    return { audio_base64: Buffer.from('ID3fake').toString('base64'), alignment: { characters: chars, character_start_times_seconds: chars.map((_, k) => k * 0.06), character_end_times_seconds: chars.map((_, k) => k * 0.06 + 0.05) } };
  };
  const decoded = await runNode('voice/decode_elevenlabs.js', { input: vitems.map(v => fakeEleven(v.json.text)), nodes: { 'Plan Voice': vitems } });
  assert.strictEqual(decoded[0].json.words[0].w, 'He');
  assert.ok(vitems[0].json.local_path.startsWith(`/data/vidgen/${job.production_id}/narration_sh01_`));
  {
    const cloudJob = J(job); cloudJob.config.storage.mode = 'cloudinary';
    const uploads = decoded.map((d, k) => ({ secure_url: `https://res.cloudinary.com/demo/video/upload/n${k}.mp3`, duration: +(d.json.text.length * 0.06).toFixed(2) }));
    const [cv] = await runNode('voice/apply_voice.js', { input: uploads, nodes: { Start: [cloudJob], 'Decode ElevenLabs': decoded, 'Plan Voice': vitems } });
    assert.ok(cv.json.shorts[0].voice.segments.g01.url.startsWith('https://res.cloudinary.com/'));
  }
  // Local storage: the Write File node passes the item through and adds fileName.
  const written = decoded.map((d, k) => ({ ...d.json, fileName: vitems[k].json.local_path }));
  [c] = await runNode('voice/apply_voice.js', { input: written, nodes: { Start: [job], 'Decode ElevenLabs': decoded, 'Plan Voice': vitems } });
  assert.strictEqual(c.json.shorts[0].voice.segments[vitems[0].json.seg_id].url, vitems[0].json.local_path);
  assert.ok(c.json.shorts[0].voice.segments[vitems[0].json.seg_id].duration > 0, 'duration from ElevenLabs alignment');
  job = c.json;
  assert.strictEqual(job.shorts[0].status, 'voiced');
  assert.strictEqual(Object.keys(job.shorts[0].voice.segments).length, 3);

  // ---------- Director (tool calling) ----------
  const [init] = await runNode('director/init_director.js', { input: [job] });
  assert.strictEqual(init.json.convs.length, 1);
  assert.strictEqual(init.json.convs[0].pending_segs.length, 4);
  let [ts] = await runNode('director/turn_state.js', { input: [init.json] });
  const reqs = await runNode('director/next_turn.js', { input: [ts.json] });
  assert.ok(reqs[0].json.tools.some(t => t.name === 'submit_edit_plan'));
  // Turn 1: the model searches.
  const turn1 = { ref: 'sh01', ok: true, provider: 'gemini', cost_usd: 0.01, usage: { input: 5000 }, tool_calls: [{ id: 'a', name: 'search_shots', args: { query: 'burned house Theo', characters: ['c2'] } }], assistant_message: { role: 'assistant', text: '', tool_calls: [{ id: 'a', name: 'search_shots', args: {} }], raw: { provider: 'gemini', content: { role: 'model', parts: [] } } } };
  let [rt] = await runNode('director/run_tools.js', { input: [turn1], nodes: { 'Turn State': [ts.json] } });
  assert.strictEqual(rt.json.all_done, false);
  const toolMsg = rt.json.convs[0].messages[rt.json.convs[0].messages.length - 1];
  assert.strictEqual(toolMsg.results[0].result.results[0].shot_id, 's001', 'search finds the burned-house shot first');
  // Turn 2: a bad plan is rejected with reasons.
  [ts] = await runNode('director/turn_state.js', { input: [rt.json] });
  const segs = rt.json.convs[0].pending_segs;
  const bad = { segments: [{ seg_id: 'g01', shots: [{ in: 22, out: 23 }] }] };
  const turn2 = { ...turn1, tool_calls: [{ id: 'b', name: 'submit_edit_plan', args: bad }] };
  [rt] = await runNode('director/run_tools.js', { input: [turn2], nodes: { 'Turn State': [ts.json] } });
  const rej = rt.json.convs[0].messages[rt.json.convs[0].messages.length - 1].results[0].result;
  assert.strictEqual(rej.status, 'rejected');
  assert.ok(rej.errors.some(e => e.includes('g02')) && rej.errors.some(e => e.includes('g01')));
  // Turn 3: a good plan is accepted.
  [ts] = await runNode('director/turn_state.js', { input: [rt.json] });
  const dur = id => segs.find(s => s.seg_id === id).duration;
  const good = { segments: [
    { seg_id: 'g01', shots: [{ shot_id: 's001', in: 22, out: 22 + dur('g01') * 0.6 }, { shot_id: 's002', in: 30, out: 30 + dur('g01') * 0.5, keep_sfx: true }] },
    { seg_id: 'g02', shots: [{ shot_id: 's003', in: 99.95, out: 101.5 }, { shot_id: 's004', in: 103, out: 104.6, note: 'reaction' }] },
    { seg_id: 'g03', shots: [{ shot_id: 's004', in: 103, out: 103 + dur('g03') }] },
    { seg_id: 'g04', shots: [{ shot_id: 's005', in: 405, out: 405 + dur('g04') / 2, crop: { x: 0.35, x_end: 0.65 } }, { in: 420, out: 420 + dur('g04') / 2, transition: 'fade' }] },
  ], pacing_notes: 'fast hook, slow payoff' };
  const turn3 = { ...turn1, tool_calls: [{ id: 'c', name: 'submit_edit_plan', args: good }] };
  [rt] = await runNode('director/run_tools.js', { input: [turn3], nodes: { 'Turn State': [ts.json] } });
  assert.strictEqual(rt.json.all_done, true);
  [c] = await runNode('director/finalize.js', { input: [rt.json] });
  job = c.json;
  assert.strictEqual(job.shorts[0].status, 'directed');
  assert.strictEqual(job.shorts[0].direction.segments.g01.shots[0].crop.x, 0.4, 'crop comes from the shot log');

  // ---------- Render: build edits and compile ----------
  {
    // Cloud variant: Cloudinary storage with Rendi.
    const cj = J(job); cj.config.storage.mode = 'cloudinary'; cj.config.render.executor = 'rendi';
    cj.source.media_url = 'https://cdn.example.com/film.mp4';
    const edits = await runNode('render/build_edits.js', { input: [cj] });
    const att = await runNode('render/attach_captions.js', { input: [{ secure_url: 'https://res.cloudinary.com/demo/raw/upload/captions_sh01_r1.ass' }], nodes: { Start: [cj], 'Build Edits': edits } });
    assert.strictEqual(att[0].json.rendi_body.input_files.in_captions, 'https://res.cloudinary.com/demo/raw/upload/captions_sh01_r1.ass');
    assert.strictEqual(att[0].json.keep_local, false);
    const tr = await runNode('render/track_rendi.js', { input: [{ command_id: 'cmd1' }], nodes: { 'Attach Captions': att } });
    const ev = await runNode('render/eval_rendi.js', { input: [{ status: 'SUCCESS', output_files: { out_1: { storage_url: 'https://storage.rendi.dev/x.mp4' } } }], nodes: { Start: [cj], 'Wait For Rendi': tr } });
    assert.strictEqual(ev[0].json._all_done, true);
    const cr = await runNode('render/cloud_results.js', { input: ev, nodes: { Start: [cj] } });
    const [cc] = await runNode('render/apply_renders.js', { input: [{ secure_url: 'https://res.cloudinary.com/demo/video/upload/v1/vidgen-shorts/p/sh01_r1.mp4', public_id: 'vidgen-shorts/p/sh01_r1' }], nodes: { 'Build Edits': edits, 'Cloud Results': cr, 'Attach Captions': att } });
    const ca = cc.json.shorts[0].assets;
    assert.strictEqual(cc.json.shorts[0].status, 'rendered');
    assert.ok(ca.download_url.includes('/video/upload/fl_attachment/'));
    assert.ok(ca.poster_url.endsWith('.jpg'));
  }
  // Default: everything on the server, rendered with local FFmpeg.
  job.source.media_url = `/data/vidgen/${job.production_id}/source.mp4`;
  const edits = await runNode('render/build_edits.js', { input: [job] });
  assert.strictEqual(edits.length, 1);
  assert.ok(edits[0].json.ffmpeg.command.includes('loudnorm=I=-14'));
  assert.ok(edits[0].json.ass_data_uri.startsWith('data:text/plain;base64,'));
  const edl = edits[0].json._job.shorts[0].timeline;
  assert.ok(edl.duration >= 25 && edl.duration <= 70, `duration ${edl.duration}`);
  assert.ok(edl.source_audio.some(a => a.role === 'dialogue' && a.gain === 1));
  // Captions are not uploaded: the IF sends the Build Edits item straight on.
  const att = await runNode('render/attach_captions.js', { input: edits, nodes: { Start: [job], 'Build Edits': edits } });
  const lc = att[0].json.local_command;
  const dir = `/data/vidgen/${job.production_id}/sh01_r1`;
  assert.strictEqual(att[0].json.keep_local, true);
  assert.ok(lc.includes(`| base64 -d > '${dir}/captions.ass'`), 'captions written by the command');
  assert.ok(lc.includes(`subtitles=filename='${dir}/captions.ass'`));
  assert.ok(lc.includes(`'${dir}/poster.jpg'`), 'poster frame extracted');
  assert.ok(lc.includes(`'/data/vidgen/${job.production_id}/source.mp4'`));
  const lsr = await runNode('render/local_stored_results.js', { input: [{ exitCode: 0, stdout: `${dir}/out.mp4\n`, stderr: '' }], nodes: { 'Attach Captions': att } });
  assert.strictEqual(lsr[0].json.state, 'done');
  const lsrBad = await runNode('render/local_stored_results.js', { input: [{ exitCode: 1, stdout: '', stderr: 'Invalid data found' }], nodes: { 'Attach Captions': att } });
  assert.ok(lsrBad[0].json.error.includes('Invalid data'));
  [c] = await runNode('render/apply_renders.js', { input: [{ exitCode: 0 }], nodes: { 'Build Edits': edits, 'Local Stored Results': lsr, 'Attach Captions': att } });
  job = c.json;
  const a = job.shorts[0].assets;
  assert.strictEqual(job.shorts[0].status, 'rendered');
  assert.strictEqual(a.final_path, `${dir}/out.mp4`);
  assert.ok(a.final_url.startsWith(`https://n8n.example.com/webhook/vidgen-media?p=${job.production_id}&t=${job.review_token}&s=sh01&k=video`));
  assert.ok(a.download_url.includes('&k=download') && a.poster_url.includes('&k=poster'));
  // QC uploads the server file to Gemini.
  const [qplan] = await runNode('review_qc/plan_review.js', { input: [job] });
  assert.strictEqual(qplan.json._uploads[0].url, a.final_path);
  // Media webhook: only recorded files, only with the token.
  const mreq = (t, k) => ({ req: { p: job.production_id, t, s: 'sh01', k } });
  let [m] = await runNode('review/resolve_media.js', { input: [{ found: true, job }], nodes: { 'Read Media Request': [mreq(job.review_token, 'download')] } });
  assert.strictEqual(m.json.path, a.final_path);
  assert.ok(m.json.disposition.startsWith('attachment;'));
  [m] = await runNode('review/resolve_media.js', { input: [{ found: true, job }], nodes: { 'Read Media Request': [mreq(job.review_token, 'poster')] } });
  assert.strictEqual(m.json.mime, 'image/jpeg');
  [m] = await runNode('review/resolve_media.js', { input: [{ found: true, job }], nodes: { 'Read Media Request': [mreq('wrong', 'video')] } });
  assert.strictEqual(m.json.ok, false);
  const tampered = J(job); tampered.shorts[0].assets.final_path = '/etc/passwd';
  [m] = await runNode('review/resolve_media.js', { input: [{ found: true, job: tampered }], nodes: { 'Read Media Request': [mreq(job.review_token, 'video')] } });
  assert.strictEqual(m.json.ok, false, 'paths outside the production folder are refused');

  // ---------- Quality review with targeted fixes ----------
  const qreqs = await runNode('review_qc/build_requests.js', { input: [{}], nodes: { Start: [job], 'Upload Shorts To Gemini': [{ ref: 'sh01', ok: true, file_uri: 'https://generativelanguage.googleapis.com/v1beta/files/short1' }] } });
  assert.strictEqual(qreqs[0].json.messages[0].parts[0].media.uri, 'https://generativelanguage.googleapis.com/v1beta/files/short1');
  const verdict = { scores: { narrative_accuracy: 9, storytelling: 8, pacing: 7, visual_relevance: 5, caption_accuracy: 8, av_sync: 9, audio_mix: 6, framing: 8 }, overall: 68,
    issues: [
      { severity: 'high', type: 'wrong_footage', seg_id: 'g03', description: 'narration says he started the fire but shows a reaction', fix: { action: 'replace_footage', feedback: 'show the charred door' } },
      { severity: 'medium', type: 'audio_mix', seg_id: 'g01', description: 'creak too loud', fix: { action: 'adjust_audio', seg_id: 'g01', source_gain: 0.2 } },
      { severity: 'medium', type: 'caption_error', description: 'name misspelled', fix: { action: 'fix_caption', word: 'Theo', correct: 'Teo' } },
    ], summary: 'mostly good' };
  [c] = await runNode('review_qc/apply_review.js', { input: [{ ref: 'sh01', ok: true, provider: 'gemini', json: verdict, cost_usd: 0.03 }], nodes: { Start: [job] } });
  job = c.json;
  const s1 = job.shorts[0];
  assert.strictEqual(job._qc_again, true);
  assert.strictEqual(s1.status, 'fixing');
  assert.strictEqual(s1.script.segments.find(g => g.seg_id === 'g03').direction_status, 'pending', 'only g03 is re-directed');
  assert.strictEqual(s1.script.segments.find(g => g.seg_id === 'g01').direction_status, 'done');
  assert.ok(s1.direction.segments.g01.shots.every(s => s.source_gain === 0.2));
  // Next pass: voice has nothing to do, director only re-plans g03.
  const v2 = await runNode('voice/plan_voice.js', { input: [job] });
  assert.ok(v2[0].json._none);
  const [init2] = await runNode('director/init_director.js', { input: [job] });
  assert.strictEqual(init2.json.convs[0].pending_segs.map(s => s.seg_id).join(','), 'g03');
  assert.ok(init2.json.convs[0].messages[0].parts[0].text.includes('show the charred door'));

  // ---------- Store round trip ----------
  job._store = { op: 'save', message: 'hello' };
  const [row] = await runNode('store/production_row.js', { input: [job] });
  assert.ok(row.json.row.data_json.length > 1000);
  assert.ok(!JSON.parse(row.json.row.data_json).transcript.words, 'words stored compactly');
  const [loaded] = await runNode('store/parse_production.js', { input: [row.json.row] });
  assert.strictEqual(loaded.json.job.transcript.words.length, job.transcript.words.length);
  const rows = await runNode('store/short_rows.js', { nodes: { 'Production Row': [row] } });
  assert.strictEqual(rows[0].json.short_key, `${job.production_id}:sh01`);
  assert.ok(rows[0].json.source_timestamps.includes('-'));

  // ---------- Review page and decisions ----------
  job.shorts[0].status = 'ready';
  const [page] = await runNode('review/render_page.js', { input: [{ found: true, job }], nodes: { 'Read Review Request': [{ req: { p: job.production_id, t: job.review_token } }] } });
  assert.strictEqual(page.json.status, 200);
  assert.ok(page.json.html.includes('Download MP4') && page.json.html.includes('Regenerate this Short'));
  const [denied] = await runNode('review/render_page.js', { input: [{ found: true, job }], nodes: { 'Read Review Request': [{ req: { p: job.production_id, t: 'wrong' } }] } });
  assert.strictEqual(denied.json.status, 404);
  const cfgOn = J(job); cfgOn.config.downstream[0].enabled = true;
  const [dec] = await runNode('review/apply_decision.js', { input: [{ found: true, job: cfgOn }], nodes: { 'Read Action Request': [{ req: { p: job.production_id, t: job.review_token, s: 'sh01', a: 'approve', notes: '' } }] } });
  assert.strictEqual(dec.json.route, 0);
  const targets = await runNode('review/downstream_targets.js', { nodes: { 'Apply Decision': [dec] } });
  assert.strictEqual(targets[0].json._target.name, 'youtube_publish');
  assert.ok(targets[0].json.short.timeline.video.length > 0, 'EDL travels downstream');

  // ---------- Regeneration ----------
  const [regen] = await runNode('main/prepare_regeneration.js', { input: [{ found: true, job }], nodes: { 'Create Production': [{ _req: { action: 'regenerate', production_id: job.production_id, short_id: 'sh01', notes: 'focus on the sister' } }], 'Load Config': [config] } });
  assert.strictEqual(regen.json.shorts[0].status, 'rewrite');
  assert.ok(regen.json.shorts[0].rewrite_feedback.includes('focus on the sister'));

  console.log('Node logic ok: ingest, transcript, story map, storylines, script loop, budget, voice, tool-calling director, EDL render, QC fixes, store, review, regeneration.');
})().catch(e => { console.error(e); process.exit(1); });
