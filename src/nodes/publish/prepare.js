// Input: the "short_approved" payload sent by the review portal.
const p = $input.first().json;
const s = p.short || {};
const yt = p.youtube || {};
const tags = (s.hashtags || []).map(h => String(h).replace(/^#/, '')).filter(Boolean);
const title = String(s.title || 'Untitled').slice(0, 95);
const description = `${s.description || ''}\n\n${(s.hashtags || []).join(' ')}${p.source && p.source.title ? `\n\nFootage: ${p.source.title}` : ''}`.trim().slice(0, 4900);
return [{ json: { ...p, yt_title: /#shorts/i.test(title) ? title : `${title} #Shorts`.slice(0, 100), yt_description: description, yt_tags: tags.join(','), yt_privacy: yt.privacy_status || 'private', yt_category: yt.category_id || '22', yt_region: yt.region_code || 'US', yt_kids: Boolean(yt.made_for_kids) } }];
