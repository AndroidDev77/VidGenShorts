// If the failed run wasn't found in the production table, notify directly.
const d = $('Describe Error').first().json;
const r = $input.first().json || {};
const handled = r.production_id && r.status === 'failed';
return [{ json: { notify: Boolean(!handled && d.notify_url), notify_url: d.notify_url, notify_body: { text: d.text, content: d.text } } }];
