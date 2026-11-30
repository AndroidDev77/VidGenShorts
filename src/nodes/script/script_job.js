// Entry point for each scriptwriting pass (first pass, and rewrite passes from the loop).
const job = { ...$input.first().json };
delete job._again;
job.stage = 'script'; job.status = 'scripting';
return [{ json: job }];
