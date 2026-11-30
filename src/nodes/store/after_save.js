//@include common
const { job } = $('Production Row').first().json;
const url = (job.config && job.config.notify && job.config.notify.webhook_url) || '';
const text = job._notify_text || '';
return [{ json: { job, notify: Boolean(url && text), notify_url: url, notify_body: { text, content: text } } }];
