const job = { ...$input.first().json };
delete job._probe_url; delete job._probe_local; delete job._ffprobe_cmd; delete job._route; delete job._downloader; delete job._dl_body; delete job._fetch_cmd; delete job._fetch_path; delete job._upload;
return [{ json: job }];
