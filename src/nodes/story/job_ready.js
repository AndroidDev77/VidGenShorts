const job = { ...$input.first().json };
delete job._upload;
return [{ json: job }];
