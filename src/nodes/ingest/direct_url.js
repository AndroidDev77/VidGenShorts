//@include common
const job = clone($input.first().json);
delete job._route;
job.source.media_url = job.source.original_url;
return [{ json: job }];
