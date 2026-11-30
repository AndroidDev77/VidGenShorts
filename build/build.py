"""Generates importable n8n workflow JSON into workflows/.

    python3 build/build.py
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import wf_main  # noqa: E402
import wf_pipeline  # noqa: E402
import wf_util  # noqa: E402
from n8n import ROOT  # noqa: E402

BUILDERS = [
    ("00-orchestrator", wf_main.orchestrator_wf),
    ("01-source-ingest", wf_pipeline.ingest_wf),
    ("02-transcriber", wf_pipeline.transcribe_wf),
    ("03-story-analyst", wf_pipeline.story_wf),
    ("04-scriptwriter", wf_pipeline.script_wf),
    ("05-voice-generator", wf_pipeline.voice_wf),
    ("06-ai-director", wf_pipeline.director_wf),
    ("07-edit-compiler-renderer", wf_pipeline.renderer_wf),
    ("08-quality-reviewer", wf_pipeline.qc_wf),
    ("09-review-portal", wf_main.review_wf),
    ("10-downstream-youtube-publisher", wf_main.publisher_wf),
    ("11-downstream-animation-template", wf_main.downstream_template_wf),
    ("90-util-config", wf_util.config_wf),
    ("91-util-llm-gateway", wf_util.gateway_wf),
    ("92-util-production-store", wf_util.store_wf),
    ("93-util-gemini-file-upload", wf_util.gemini_upload_wf),
    ("94-util-error-handler", wf_util.error_wf),
]


def main():
    out = ROOT / "workflows"
    out.mkdir(exist_ok=True)
    for f in out.glob("*.json"):
        f.unlink()
    for fname, fn in BUILDERS:
        wf = fn()
        data = wf.to_json()
        (out / f"{fname}.json").write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
        print(f"{fname}.json  {len(data['nodes']):3d} nodes  {wf.name}")


if __name__ == "__main__":
    main()
