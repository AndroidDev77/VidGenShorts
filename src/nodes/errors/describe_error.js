//@include common
const cfg = $('Load Config').first().json;
const e = $('Error Trigger').first().json;
const exec = e.execution || {};
const wf = e.workflow || {};
const msg = (exec.error && exec.error.message) || 'Unknown error';
const text = `VidGen Shorts error in "${wf.name || 'workflow'}" at node "${exec.lastNodeExecuted || '?'}": ${msg}${exec.url ? `\n${exec.url}` : ''}`;
return [{ json: {
  _store: { op: 'fail_by_execution', execution_id: String(exec.id || ''), stage: exec.lastNodeExecuted || wf.name || 'unknown', error: msg },
  text, notify_url: (cfg.notify && cfg.notify.webhook_url) || '', config: cfg,
} }];
