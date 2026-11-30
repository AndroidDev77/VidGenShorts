# VidGen Shorts

n8n workflows that turn one long video into several AI-narrated storyline Shorts, using only the
source's own footage and audio.

Give it a URL or a file. It:

1. transcribes the video and has Gemini watch it to build a story map (characters, events, shots);
2. picks the strongest storylines, which may join sections far apart in the source;
3. writes a narration script per Short with a hook, rising tension and a payoff;
4. voices it with ElevenLabs (or OpenAI TTS), and the real narration timings drive the edit;
5. lets an AI director pick exact source shots, framing and audio through tool calls;
6. compiles that plan into a deterministic edit list and an FFmpeg command: 9:16, karaoke captions,
   source audio ducked under narration and restored for dialogue, -14 LUFS;
7. has a multimodal reviewer watch each render and apply targeted fixes;
8. sends a review link. Only approved Shorts go on to optional publishing or animation workflows.

No custom backend: n8n orchestrates everything. By default it needs only a Gemini key, an ElevenLabs
key and a self-hosted n8n with FFmpeg. Gemini also writes the transcript, and every file stays on the
n8n server's disk; the review page streams them through n8n. Cloudinary, AssemblyAI, Rendi (hosted
FFmpeg) and Shotstack are optional.

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): pipeline, data contracts, rendering trade-off,
  implementation phases, acceptance criteria, reusable templates.
- [docs/SETUP.md](docs/SETUP.md): import, credentials, Data Tables, rendering, running.

## Layout

```
workflows/   generated n8n workflow JSON (import these)
build/       Python that generates the workflows
src/lib/     shared JS: edit list builder and compilers, director tools, helpers
src/nodes/   Code node sources, by stage
tests/       offline tests
docs/        architecture and setup
```

## Develop

```
npm run build    # regenerate workflows/ from build/ and src/
npm test         # structure, node logic with mocked APIs, LLM gateway, real FFmpeg render
```

`npm run check:n8n` compares every node against an installed `n8n-nodes-base` (set `N8N_NODES`).
