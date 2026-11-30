// TEMPLATE for optional downstream workflows (AI animation, visual stylization, extra editing).
// Duplicate this workflow, build your steps after this node, and add it to Config.downstream with
// type 'workflow' and its workflow ID. It runs only after a human approves a Short.
//
// Input payload (event "short_approved"):
// {
//   production_id, short: { short_id, title, description, hashtags, duration_sec,
//     final_url, final_path (file on this server with local storage), download_url, poster_url, captions_url,
//     script: { segments[] }, timeline: <EDL: video[], source_audio[], narration[], captions[]>, storyline },
//   source: { title, url, media_url }, workflows: { store, ... }, youtube: {...}
// }
// The EDL lets a downstream step restyle individual clips (by source in-point and timeline start)
// and re-run the same FFmpeg compiler, rather than working on the flattened MP4.
const p = $input.first().json;
if (!p.short || !p.short.final_url) throw new Error('Expected a short_approved payload with short.final_url');
return [{ json: { production_id: p.production_id, short_id: p.short.short_id, video_url: p.short.final_url, edl: p.short.timeline } }];
