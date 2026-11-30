# VidGen Shorts: architecture

VidGen Shorts turns one long video into several AI-narrated storyline Shorts (30–60 s, 9:16, captions)
built only from the source's own footage and audio. The user gives a URL or a file. Everything else is
decided by AI stages whose outputs are structured JSON, and the final edit is compiled into an FFmpeg
command that runs deterministically.

It is a storyteller and editor, not a clipper: the AI finds storylines across the whole video, may join
sections that are far apart, writes a narration script, and directs the edit shot by shot.

Orchestration is n8n only. There is no custom backend. Rendering is the one step n8n cannot do itself,
so it goes to an FFmpeg executor, by default FFmpeg on the self-hosted n8n machine (see "Rendering trade-off").

## Pipeline

```
Form / Webhook / Manual / Called-by-workflow
        │
   0 Orchestrator ── Config ── Production Store (Data Tables)
        │
 1 Source Ingest      URL or file → media URL, probe (local ffprobe, or Shotstack probe)
 2 Transcriber        utterances with speakers; default Gemini (approximate word timings), or AssemblyAI / ElevenLabs Scribe
 3 Story Analyst      Gemini watches the video → story map (shots, events, characters, beats)
                      → candidate storylines (may use nonconsecutive sections), ranked
 4 Scriptwriter       hook, rising tension, turn and payoff script per storyline;
                      duration checked against words-per-second; rewrite loop
 5 Voice Generator    ElevenLabs with timestamps (or OpenAI TTS); real durations drive the timeline
 6 AI Director        tool-calling loop picks exact source shots and timestamps, crop/pan, audio
                      intent per segment → validated edit plan (deterministic fallback)
 7 Edit Compiler and  plan → EDL (timeline JSON) → FFmpeg command + ASS captions → render
   Renderer           (local FFmpeg by default, or Rendi / Shotstack); files stay on the server
 8 Quality Reviewer   Gemini watches each render, scores it, and returns targeted fixes
        │                (replace_footage, rewrite_line, adjust_crop, adjust_audio, fix_caption)
        ├── fixes? → back to 5 (only the affected segments are redone), up to qc.max_iterations
        ▼
 Review Ready → 9 Review Portal (Approve / Reject / Regenerate)
        │
        └── approved → downstream: 10 YouTube Publisher, 11 Animation template, webhooks
```

After every stage a Checkpoint node adds cost, checks the budget (`budget.default_max_usd`, or the
request's `max_usd`), records events, and saves the job to the Production Store. A failed or halted
job is saved with its reason, and the Error Handler marks crashed executions as failed.

## Workflows

| File | Workflow | Role |
|---|---|---|
| 00-orchestrator | 0 Orchestrator | triggers, stage sequence, checkpoints, QC loop, regeneration |
| 01-source-ingest | 1 Source Ingest | classify input, optional downloader, probe, Gemini upload |
| 02-transcriber | 2 Transcriber | submit, poll, normalise words |
| 03-story-analyst | 3 Story Analyst | story map, storylines |
| 04-scriptwriter | 4 Scriptwriter | scripts with rewrite loop |
| 05-voice-generator | 5 Voice Generator | TTS per segment, word timings |
| 06-ai-director | 6 AI Director | tool-calling edit planning |
| 07-edit-compiler-renderer | 7 Edit Compiler and Renderer | EDL, FFmpeg/ASS/Shotstack compile, render, store |
| 08-quality-reviewer | 8 Quality Reviewer | multimodal review, targeted fixes |
| 09-review-portal | 9 Review Portal | HTML review page, decisions, downstream dispatch |
| 10-downstream-youtube-publisher | 10 YouTube Publisher | optional upload after approval |
| 11-downstream-animation-template | 11 Animation template | optional; receives the downstream contract |
| 90–94 util | Config, LLM Gateway, Production Store, Gemini File Upload, Error Handler | shared |

Workflows are generated from Python (`build/`) and JavaScript node code (`src/`). Edit the source and
run `npm run build`; do not hand-edit `workflows/*.json`.

## Key design choices

**One job document.** A single JSON job (`schema_version` 3.0) flows through every stage. Each stage adds its
part and returns the whole job. This makes stages replaceable and lets the store resume or regenerate.

**Provider-neutral LLM gateway.** Stages send messages, tools, JSON mode and media to one gateway
workflow, which translates to Gemini `generateContent`, the OpenAI Responses API or the Anthropic
Messages API and normalises tool calls, text, JSON, usage and cost. Each AI task picks its provider in
`config.ai`. Only Gemini can watch video; with other providers, story analysis and QC run on the
transcript and the edit list instead.

**AI decides, code executes.** The AI outputs storylines, scripts, edit plans and review fixes as JSON.
`src/lib/edl.js` turns them into frame-exact timelines and FFmpeg commands. The same EDL always gives
the same render.

**Tool-calling director.** The director model calls `search_shots`, `get_shots_in_range`,
`search_transcript` and `get_events` to find footage, then `submit_edit_plan`. Plans are validated
(timestamps inside the source, coverage of every narration segment, minimum shot length, crop bounds),
and errors go back to the model. After `max_turns` a deterministic `autoPlan` builds a plan.

**Narration drives the timeline.** Scripts are sized with `voice.words_per_second`, then the real TTS
durations and word timings set segment lengths, shot fitting and karaoke captions.

**Media stays on the server.** By default every file (source, narration, captions, renders,
posters) is kept in one folder per production on the n8n machine. FFmpeg reads and writes there, the
Gemini upload reads from there, and the Review Portal streams previews and downloads to holders of the
review token. Cloudinary is an optional switch for setups that need public URLs (Rendi, Shotstack,
AssemblyAI).

**Targeted corrections.** QC fixes mark only the affected segments (`voice_status` /
`direction_status`), so a second pass re-voices or re-directs just those parts.

## Data contracts

All shapes are JSON. The prompts and validators in `src/` are the source of truth; the shapes below are
copied from them, trimmed to the fields later stages rely on.

### Job (schema_version 3.0)

Created in `src/nodes/main/create_production.js`; every stage adds to it.

```json
{
  "schema_version": "3.0",
  "production_id": "vgs_20261130_ab12cd",
  "review_token": "…", "review_url": "…", "execution_id": "…", "created_at": "…",
  "status": "created | ingesting | transcribing | analyzing_story | … | review_ready | failed | halted", "stage": "input | ingest | … | qc",
  "input": { "source_url": "…", "max_shorts": 3, "target_min_sec": 30, "target_max_sec": 60,
             "language": "auto", "notes": "", "voice_id": "", "budget_usd": 10, "trigger": "form" },
  "config": { "…": "snapshot of the Config workflow output" },
  "source": { "…": "media URL, duration, size, fps, Gemini file URI" },
  "transcript": { "…": "words with start/end/speaker/filler, speakers" },
  "story": { "…": "story map, below" },
    "shorts": [ { "short_id": "sh01", "status": "scripted | voiced | directed | rendered | ready | …", "storyline": {}, "script": {}, "voice": {}, "direction": {}, "timeline": {}, "final_url": "…", "qc": {} } ],
  "costs": { "ledger": [ { "stage": "story", "item": "gemini-2.5-pro", "usd": 0.12 } ], "total_usd": 0.12 },
  "events": [ { "at": "…", "stage": "…", "message": "…", "level": "info | warn" } ],
  "errors": []
}
```

### Story map (Story Analyst, `src/nodes/story/build_analysis.js`)

```json
{ "summary": "…", "genre": "…", "tone": "…",
  "characters": [{ "id": "c1", "name": "…", "aliases": [], "role": "…", "personality": "…", "motivations": "…", "visual": "how to recognise them", "speaker_labels": ["A"] }],
  "relationships": [{ "a": "c1", "b": "c2", "relation": "…" }],
  "events": [{ "id": "e1", "start": 60.0, "end": 75.5, "summary": "…", "characters": ["c1"], "kind": "setup|inciting|conflict|escalation|twist|climax|resolution|aside", "importance": 4, "emotion": "…", "key_quote": null }],
  "conflicts": [{ "id": "k1", "description": "…", "characters": ["c1"], "event_ids": ["e1"], "resolution_event_id": null }],
  "shots": [{ "id": "s001", "start": 61.2, "end": 64.0, "desc": "what is visible", "characters": ["c1"], "shot": "close|medium|wide|insert|establishing", "subject_x": 0.42, "subject_y": 0.5, "motion": "static|pan|handheld|action", "audio": "dialogue|music|sfx|ambient|silence", "sfx": null, "visual_interest": 4 }],
  "unobservable": ["things the model could not see or hear"] }
```

### Storylines (Story Analyst, `src/nodes/story/build_storylines.js`)

```json
{ "storylines": [{ "id": "st1", "title": "…", "logline": "…",
  "event_ids": ["e3", "e7", "e21"], "source_ranges": [{ "start": 60, "end": 75 }, { "start": 412, "end": 430 }],
  "hook": "opening idea that grabs in under 2 s", "suspense": "…", "payoff": "…",
  "key_dialogue": [{ "start": 300.1, "end": 303.4, "speaker": "c2", "text": "…", "why": "…" }],
  "standalone_score": 80, "engagement_score": 82,
  "scores": { "hook": 85, "emotion": 70, "conflict": 80, "clarity": 75, "payoff": 90 },
  "reason": "…", "target_duration_sec": 45 }] }
```

`event_ids` and `source_ranges` may come from anywhere in the source, in whatever order the story needs.

### Script (Scriptwriter, `src/nodes/script/build_requests.js`)

```json
{ "title": "under 70 characters", "description": "2–3 sentences", "hashtags": ["#Shorts"], "emphasis_words": ["never"],
  "segments": [
    { "seg_id": "g01", "kind": "narration", "beat": "hook", "text": "…", "visual_intent": "what the viewer should see", "characters": ["c1"] },
    { "seg_id": "g02", "kind": "dialogue", "beat": "rising", "source": { "start": 300.1, "end": 303.4 }, "speaker": "c2", "text": "exact words spoken", "visual_intent": "…" }
  ] }
```

Beats are `hook | setup | rising | turn | climax | payoff`. Dialogue is snapped to transcript word
boundaries. If the estimated length (narration words ÷ `voice.words_per_second` plus dialogue time)
falls outside the target range, or the hook or payoff is missing, the problems go back to the model
for a rewrite (up to `ai.script.max_rewrites`).

### Voice (Voice Generator)

Each narration segment gets its audio URL, measured duration, word timings and `voice_status: "done"`.
ElevenLabs character alignment is turned into word timings; OpenAI TTS timings are estimated.

### Edit plan (AI Director, `submit_edit_plan` in `src/lib/director_tools.js`)

```json
{ "segments": [ { "seg_id": "g01",
    "shots": [ { "shot_id": "s014", "in": 61.2, "out": 64.0,
                 "crop": { "x": 0.42, "y": 0.5, "zoom": 1.0, "x_end": 0.55 },
                 "transition": "cut | fade", "keep_sfx": false, "note": "" } ] } ],
  "pacing_notes": "…" }
```

### EDL (Edit Compiler, `buildTimeline` in `src/lib/edl.js`; stored as `short.timeline`)

```json
{ "version": "1.0", "short_id": "sh01", "fps": 30, "width": 1080, "height": 1920, "duration": 14.8,
  "source": { "url": "…", "width": 1920, "height": 1080, "duration": 90, "has_audio": true },
  "video":        [{ "id": "v01", "seg_id": "g01", "start": 0, "dur": 1.467, "in": 10, "crop": { "x": 0.3, "y": 0.5, "zoom": 1, "x_end": 0.3 }, "transition": "cut", "fade_in": 0.2, "fade_out": 0.15 }],
  "source_audio": [{ "id": "a01", "seg_id": "g01", "start": 0, "dur": 1.467, "in": 10, "gain": 0.15, "video_ref": "v01", "role": "ambient | sfx | dialogue" }],
  "narration":    [{ "id": "n01", "seg_id": "g01", "start": 0, "dur": 3.2, "url": "…", "gain": 1 }],
  "captions":     [{ "start": 0, "end": 1.92, "kind": "narration", "words": [{ "w": "He", "s": 0, "e": 0.576, "emph": false }] }],
  "mix": { "duck_gain": 0.15, "dialogue_gain": 1, "narration_gain": 1, "loudness_target": -14, "audio_edge_fade": 0.04 },
  "warnings": ["g04: dropped a shot that would last only 0.13s"] }
```

Times are cut to whole frames. Shots shorter than `edit.min_shot` are dropped and their time goes to
their neighbours. Source audio is ducked under narration (`duck_gain`), kept at `sfx_gain` for shots
marked `keep_sfx`, and restored to `dialogue_gain` for dialogue segments, with short edge fades.

The compiler turns an EDL into an FFmpeg command (trimmed inputs, crop/scale/fps per shot with optional
pan from `x` to `x_end`, concat, ASS subtitles, delayed narration mixed in, loudnorm to -14 LUFS), the
ASS caption file, and a Shotstack timeline for the Shotstack executor.

### QC review (Quality Reviewer, `src/nodes/review_qc/build_requests.js`)

```json
{ "scores": { "narrative_accuracy": 8, "storytelling": 8, "pacing": 7, "visual_relevance": 8, "caption_accuracy": 9, "av_sync": 9, "audio_mix": 7, "framing": 7 },
  "overall": 81,
  "issues": [ { "severity": "high|medium|low", "type": "wrong_footage|narration_error|caption_error|timing|audio_mix|framing|pacing",
                "seg_id": "g03", "clip_id": "v05", "at_sec": 9.2, "description": "…",
                "fix": { "action": "replace_footage", "feedback": "what to show instead" } } ],
  "summary": "…" }
```

Fix actions: `replace_footage {feedback}`, `rewrite_line {text}`, `adjust_crop {clip_id, x, zoom}`,
`adjust_audio {seg_id, source_gain}`, `fix_caption {word, correct}`, `none`. A Short passes when
`overall >= qc.pass_score`, every score is at least `qc.min_each_score`, and no issue is high severity.

### Downstream contract

Approved Shorts go to each enabled `config.downstream` target as a `short_approved` event:
`{ production_id, short: { short_id, title, description, hashtags, duration_sec, final_url, download_url,
poster_url, captions_url, script, timeline, storyline }, source: { title, url, media_url } }`
(documented in `src/nodes/downstream/contract.js`). The EDL lets a downstream step restyle single clips
and re-run the same compiler instead of working on the flattened MP4. Animation and stylization live here,
after review, never in the main pipeline.

## Rendering trade-off: FFmpeg without a backend

n8n has no video engine, so the render step must go somewhere:

| Executor | How | Good | Watch out |
|---|---|---|---|
| `rendi` | hosted FFmpeg API; the compiled command is posted and polled | exact FFmpeg filters, no server to run | third-party service and cost; inputs must be public URLs |
| `local` (default) | Execute Command node runs FFmpeg on the n8n host | free, full control | Execute Command is disabled by default in recent n8n; the host needs FFmpeg, disk and CPU; not possible on n8n Cloud |
| `shotstack` | the EDL is compiled to a Shotstack timeline | managed, no FFmpeg | its own timeline model, so crop/pan, ducking and karaoke captions are approximations |

All three run from the same EDL, so switching is one config value.

## Implementation phases

1. **Foundation**: Config, Production Store, LLM Gateway, Error Handler, orchestrator skeleton with
   checkpoints and budget. *Done.*
2. **Understanding**: ingest, transcription, story map and storylines. *Done.*
3. **Storytelling**: scriptwriter with duration control and rewrite loop; voice with word timings. *Done.*
4. **Editing**: tool-calling director, EDL builder, FFmpeg/ASS/Shotstack compilers, renderers. *Done.*
5. **Quality**: multimodal QC with targeted corrections and loop. *Done.*
6. **Review and downstream**: review portal, regeneration, YouTube publisher, animation template. *Done.*
7. **Live tuning** (needs real keys): run on a set of real videos, tune prompts, `edit.*` and `captions.*`,
   verify the API guesses listed in SETUP.md, measure real costs and replace the pricing estimates.

## Acceptance criteria

- Given only a URL or file, a run produces up to `shorts.max_shorts` Shorts, or halts with a clear
  reason (for example a YouTube URL with no downloader configured).
- Each Short is 1080×1920, 30 fps, H.264/AAC, within `target_min_sec`–`target_max_sec`, around -14 LUFS,
  with captions synced to the narration words.
- Every frame comes from the source; each Short's source timestamps are recorded in the `vidgen_shorts` table.
- At least one Short per source may use sections that are not consecutive in the source when the story needs it.
- Each script has a hook, progression, suspense and payoff, and the narration length measured from the
  TTS audio sets the timeline.
- Source audio is ducked under narration and restored for dialogue segments.
- Running the compiler twice on the same EDL gives the identical FFmpeg command.
- Each Short gets a QC score; failing Shorts get at most `qc.max_iterations` targeted correction rounds,
  and only the affected segments are redone.
- Spend never exceeds the budget by more than one stage's cost; the job halts and is saved instead.
- Nothing is published or animated before a human approves it in the review portal.
- No API keys appear in workflow JSON or config; all use n8n credentials.

Already verified offline (`npm test`): workflow structure, every Code node compiles, node references
resolve, chained stage logic with mocked APIs, gateway translation for all three providers, and a real
FFmpeg render of a synthetic EDL (1080×1920, 30 fps, h264/aac, -13.9 LUFS). `npm run check:n8n` checks
every node type, version and parameter against n8n-nodes-base 2.49.8.

## Reusable n8n templates

The workflows were written from scratch; no template was imported. These public n8n.io template
categories cover similar ground and are worth browsing for patterns. *Not looked up for this
document, so names and availability are unverified.*

- Gemini video understanding templates (YouTube URL or Files API to `generateContent`).
- ElevenLabs text-to-speech templates (HTTP Request with `xi-api-key`).
- Faceless or AI Shorts generator templates (script → TTS → render via an API such as Shotstack or
  Creatomate), useful for the render-and-poll pattern.
- YouTube upload templates using the YouTube node with OAuth2.
- AI agent / tool-calling templates; this project uses an explicit loop through the gateway instead of
  the AI Agent node so that all three providers and video input work the same way.
