const job = { ...$('Start').first().json };
(job.shorts || []).forEach(s => { if (s.status === 'scripted') s.status = 'voiced'; });
return [{ json: job }];
