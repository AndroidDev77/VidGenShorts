const { job } = $('After Save').first().json;
delete job._notify_text;
return [{ json: job }];
