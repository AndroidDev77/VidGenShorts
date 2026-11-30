// Returns the job without loop-control fields.
const job = { ...$input.first().json };
Object.keys(job).filter(k => k.startsWith('_')).forEach(k => { job[k] = undefined; });
return [{ json: JSON.parse(JSON.stringify(job)) }];
