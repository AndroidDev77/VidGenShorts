//@include common
// Points the compiled FFmpeg command at the hosted caption file and prepares executor payloads.
const job = $('Start').first().json;
const cfg = job.config;
return $input.all().map((it, i) => {
  const req = pick('Build Edits', i).json;
  const r = it.json || {};
  const local = storageLocal(cfg);
  // Local storage: the caption file is written next to the render by the command itself.
  const assUrl = req.has_captions && !local ? (r.secure_url || null) : null;
  const assB64 = req.has_captions && local && req.ass_data_uri ? String(req.ass_data_uri).split(',')[1] : null;
  const ff = JSON.parse(JSON.stringify(req.ffmpeg));
  let command = ff.command;
  if (req.has_captions && assUrl) ff.input_files.in_captions = assUrl;
  if (req.has_captions && !assUrl && !assB64) {
    // Captions could not be hosted: render without them rather than fail the Short.
    command = command.replace(/\[vcat\]subtitles=filename='\{\{in_captions\}\}'\[vsub\];?/, '').replace('-map "[vsub]"', '-map "[vcat]"');
    delete ff.input_files.in_captions;
  }
  const rc = cfg.render || {};
  const workDir = local ? `${prodDir(job)}/${safeSeg(req.tag)}` : `${(rc.local || {}).work_dir || '/tmp/vidgen'}/${safeSeg(job.production_id)}/${safeSeg(req.tag)}`;
  let cmd = command;
  Object.entries(ff.input_files).forEach(([k, url]) => { cmd = cmd.split(`{{${k}}}`).join(k === 'in_captions' ? `${workDir}/captions.ass` : shq(url)); });
  cmd = cmd.split('{{out_1}}').join(`${workDir}/out.mp4`);
  const getCaptions = assUrl ? `curl -sfL ${shq(assUrl)} -o ${shq(workDir + '/captions.ass')}; `
    : assB64 ? `printf %s ${shq(assB64)} | base64 -d > ${shq(workDir + '/captions.ass')}; ` : '';
  const poster = local ? `ffmpeg -y -hide_banner -loglevel error -ss 1 -i ${shq(workDir + '/out.mp4')} -frames:v 1 -vf scale=540:-2 ${shq(workDir + '/poster.jpg')} || true; ` : '';
  const localCmd = `set -e; mkdir -p ${shq(workDir)}; ${getCaptions}ffmpeg -hide_banner -loglevel error ${cmd}; ${poster}echo ${shq(workDir + '/out.mp4')}`;
  return { json: {
    short_id: req.short_id, tag: req.tag, duration: req.duration, executor_index: req.executor_index, folder: req.folder,
    captions_url: assUrl, caption_error: req.has_captions && !assUrl && !assB64 ? (errorOf(r) || 'caption upload failed') : null,
    rendi_body: { input_files: ff.input_files, output_files: { out_1: `${req.tag}.mp4` }, ffmpeg_command: command, vcpu_count: (rc.rendi || {}).vcpu_count || 8, max_command_run_seconds: (rc.rendi || {}).max_command_run_seconds || 900 },
    local_command: localCmd, local_output: `${workDir}/out.mp4`, local_poster: local ? `${workDir}/poster.jpg` : null, keep_local: local,
    local_captions: assB64 ? `${workDir}/captions.ass` : null,
    shotstack_body: req.shotstack,
    poll_interval_sec: rc.poll_interval_sec || 10,
  }, pairedItem: { item: i } };
});
