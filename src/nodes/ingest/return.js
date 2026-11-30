const job = { ...$input.first().json };
delete job._probe_url; delete job._route; delete job._downloader; delete job._dl_body;
return [{ json: job }];
