//@include common
// Points the compiled FFmpeg command at the hosted caption file and prepares executor payloads.
const job = $('Start').first().json;
const cfg = job.config;
return $input.all().map((it, i) => {
  const req = pick('Build Edits', i).json;
  const r = it.json || {};
  const assUrl = req.has_captions ? (r.secure_url || null) : null;
  const ff = JSON.parse(JSON.stringify(req.ffmpeg));
  let command = ff.command;
  if (req.has_captions && assUrl) ff.input_files.in_captions = assUrl;
  if (req.has_captions && !assUrl) {
    // Captions could not be hosted: render without them rather than fail the Short.
    command = command.replace(/\[vcat\]subtitles=filename='\{\{in_captions\}\}'\[vsub\];?/, '').replace('-map "[vsub]"', '-map "[vcat]"');
    delete ff.input_files.in_captions;
  }
  const rc = cfg.render || {};
  const workDir = `${(rc.local || {}).work_dir || '/tmp/vidgen'}/${safeSeg(job.production_id)}/${safeSeg(req.tag)}`;
  let local = command;
  Object.entries(ff.input_files).forEach(([k, url]) => { local = local.split(`{{${k}}}`).join(k === 'in_captions' ? `${workDir}/captions.ass` : shq(url)); });
  local = local.split('{{out_1}}').join(`${workDir}/out.mp4`);
  const localCmd = `set -e; mkdir -p ${shq(workDir)}; ${assUrl ? `curl -sfL ${shq(assUrl)} -o ${shq(workDir + '/captions.ass')}; ` : ''}ffmpeg -hide_banner -loglevel error ${local}; echo ${shq(workDir + '/out.mp4')}`;
  return { json: {
    short_id: req.short_id, tag: req.tag, duration: req.duration, executor_index: req.executor_index, folder: req.folder,
    captions_url: assUrl, caption_error: req.has_captions && !assUrl ? (errorOf(r) || 'caption upload failed') : null,
    rendi_body: { input_files: ff.input_files, output_files: { out_1: `${req.tag}.mp4` }, ffmpeg_command: command, vcpu_count: (rc.rendi || {}).vcpu_count || 8, max_command_run_seconds: (rc.rendi || {}).max_command_run_seconds || 900 },
    local_command: localCmd, local_output: `${workDir}/out.mp4`,
    shotstack_body: req.shotstack,
    poll_interval_sec: rc.poll_interval_sec || 10,
  }, pairedItem: { item: i } };
});
