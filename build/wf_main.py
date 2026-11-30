"""Orchestrator, review portal and downstream workflows."""
from n8n import Workflow, _id

CFG = "REPLACE_CONFIG_WORKFLOW_ID"


def wfid(key):
    return "={{ $('Load Config').first().json.workflows." + key + " }}"


STAGES = [
    ("1 Source Ingest", "ingest", "ingest"),
    ("2 Transcribe", "transcribe", "transcribe"),
    ("3 Story Analysis", "story", "story"),
    ("4 Write Scripts", "script", "script"),
    ("5 Generate Voice", "voice", "voice"),
    ("6 AI Director", "director", "direct"),
    ("7 Compile And Render", "renderer", "render"),
    ("8 Quality Review", "qc", "qc"),
]


def orchestrator_wf():
    w = Workflow("main", "VidGen Shorts - 0 Orchestrator")
    # Triggers
    w.add("Form", "n8n-nodes-base.formTrigger", 2.2, {
        "formTitle": "VidGen Shorts",
        "formDescription": "Turn a long video into narrated storyline Shorts made from its original footage. Give a direct video URL (or YouTube URL with a downloader configured) or upload a file.",
        "formFields": {"values": [
            {"fieldLabel": "Video URL", "placeholder": "https://..."},
            {"fieldLabel": "Upload video", "fieldType": "file", "multipleFiles": False, "acceptFileTypes": ".mp4,.mov,.mkv,.webm"},
            {"fieldLabel": "Number of Shorts", "fieldType": "number", "placeholder": "3"},
            {"fieldLabel": "Minimum seconds", "fieldType": "number", "placeholder": "30"},
            {"fieldLabel": "Maximum seconds", "fieldType": "number", "placeholder": "60"},
            {"fieldLabel": "Narration voice ID", "placeholder": "optional ElevenLabs voice ID"},
            {"fieldLabel": "Notes for the storyteller", "fieldType": "textarea", "placeholder": "optional: angle, audience, things to avoid"},
        ]},
        "responseMode": "onReceived",
        "options": {"respondWithOptions": {"values": {"formSubmittedText": "Started. You will get a review link when the Shorts are ready."}}},
    }, webhookId=_id("main", "form"))
    w.add("Webhook", "n8n-nodes-base.webhook", 2, {
        "httpMethod": "POST", "path": "vidgen-shorts", "responseMode": "responseNode", "options": {"binaryPropertyName": "data"},
    }, webhookId=_id("main", "webhook"))
    w.add("Manual Trigger", "n8n-nodes-base.manualTrigger", 1, {})
    w.subflow_trigger("Called By Workflow")
    w.code("Map Form Input", "main/map_form.js")
    w.code("Map Webhook Input", "main/map_webhook.js")
    w.add("Respond Accepted", "n8n-nodes-base.respondToWebhook", 1.1, {
        "respondWith": "json",
        "responseBody": "={{ JSON.stringify({ accepted: true, action: $json.action, production_id: $json.production_id }) }}",
        "options": {"responseCode": 202},
    })
    w.code("Manual Input", "main/manual_input.js")
    w.code("Map Workflow Input", "main/subworkflow_input.js")
    w.noop("Raw Input")
    w.execute("Load Config", CFG)
    w.code("Create Production", "main/create_production.js")
    w.switch("New Or Existing", "={{ $json._action === 'new' ? 0 : 1 }}", 2)
    w.execute("Load Production", wfid("store"))
    w.code("Prepare Regeneration", "main/prepare_regeneration.js")
    w.noop("Halted")
    w.connect("Form", "Map Form Input")
    w.connect("Webhook", "Map Webhook Input")
    w.connect("Map Webhook Input", "Respond Accepted")
    w.connect("Manual Trigger", "Manual Input")
    w.connect("Called By Workflow", "Map Workflow Input")
    for n in ["Map Form Input", "Respond Accepted", "Manual Input", "Map Workflow Input"]:
        w.connect(n, "Raw Input")
    w.chain("Raw Input", "Load Config", "Create Production", "New Or Existing")
    prev_ok = None
    for i, (label, key, stage) in enumerate(STAGES):
        w.execute(label, wfid(key))
        w.code(f"Checkpoint: {stage}", "main/checkpoint.js", subs={"STAGE": stage})
        w.execute(f"Save: {stage}", wfid("store"))
        w.if_true(f"Continue After {stage}?", "={{ !$json.halt }}")
        w.chain(label, f"Checkpoint: {stage}", f"Save: {stage}", f"Continue After {stage}?")
        w.connect(f"Continue After {stage}?", "Halted", out=1)
        if prev_ok:
            w.connect(prev_ok, label, out=0)
        prev_ok = f"Continue After {stage}?"
    w.connect("New Or Existing", STAGES[0][0], out=0)
    w.connect("New Or Existing", "Load Production", out=1)
    w.connect("Load Production", "Prepare Regeneration")
    w.connect("Prepare Regeneration", "4 Write Scripts")
    w.if_true("Corrections Needed?", "={{ $json._qc_again }}")
    w.code("Review Ready", "main/review_ready.js")
    w.execute("Save: review", wfid("store"))
    w.connect(prev_ok, "Corrections Needed?", out=0)
    w.connect("Corrections Needed?", "5 Generate Voice", out=0)
    w.connect("Corrections Needed?", "Review Ready", out=1)
    w.connect("Review Ready", "Save: review")
    w.note("About", "## VidGen Shorts - AI video storyteller\nLong video in, narrated storyline Shorts out, using only original footage.\n\n1 Ingest -> 2 Transcribe -> 3 Story analysis (Gemini watches) -> 4 Scripts -> 5 Voice (ElevenLabs) -> 6 AI director (tool calling) -> 7 EDL -> FFmpeg render -> 8 Multimodal QC with targeted fixes (loops to 5 for flagged parts) -> review link.\n\nEvery stage saves to Data Tables and checks the budget. Regenerate requests (from the review page) re-enter at step 4 for one Short.\n\nSetup: docs/SETUP.md. Set **Load Config** to the Config workflow and this workflow's Error workflow to the Error Handler.", width=520, height=380)
    return w


def review_wf():
    w = Workflow("review", "VidGen Shorts - 9 Review Portal")
    # Review page
    w.add("Review Page", "n8n-nodes-base.webhook", 2, {"httpMethod": "GET", "path": "vidgen-review", "responseMode": "responseNode", "options": {}},
          webhookId=_id("review", "page"))
    w.execute("Load Config For Page", CFG)
    w.code("Read Review Request", "review/load_request.js", subs={})
    w.execute("Load Production For Page", "={{ $('Load Config For Page').first().json.workflows.store }}")
    w.code("Render Review Page", "review/render_page.js")
    html_headers = {"entries": [{"name": "Content-Type", "value": "text/html; charset=utf-8"}]}
    w.add("Respond With Page", "n8n-nodes-base.respondToWebhook", 1.1, {
        "respondWith": "text", "responseBody": "={{ $json.html }}",
        "options": {"responseCode": "={{ $json.status }}", "responseHeaders": html_headers}})
    w.chain("Review Page", "Load Config For Page", "Read Review Request", "Load Production For Page", "Render Review Page", "Respond With Page")
    # Media (local storage): previews, posters and downloads served from the server's disk
    w.add("Media Request", "n8n-nodes-base.webhook", 2, {"httpMethod": "GET", "path": "vidgen-media", "responseMode": "responseNode", "options": {}},
          webhookId=_id("review", "media"))
    w.execute("Load Config For Media", CFG)
    w.code("Read Media Request", "review/media_request.js")
    w.execute("Load Production For Media", "={{ $('Load Config For Media').first().json.workflows.store }}")
    w.code("Resolve Media", "review/resolve_media.js")
    w.if_true("Media Found?", "={{ $json.ok }}")
    w.add("Read Media", "n8n-nodes-base.readWriteFile", 1,
          {"operation": "read", "fileSelector": "={{ $json.path }}", "options": {"dataPropertyName": "data"}})
    w.add("Respond With Media", "n8n-nodes-base.respondToWebhook", 1.1, {
        "respondWith": "binary", "responseDataSource": "set", "inputFieldName": "data",
        "options": {"responseHeaders": {"entries": [
            {"name": "Content-Type", "value": "={{ $('Resolve Media').item.json.mime }}"},
            {"name": "Content-Disposition", "value": "={{ $('Resolve Media').item.json.disposition }}"},
            {"name": "Cache-Control", "value": "private, max-age=3600"}]}}})
    w.add("Respond Media Not Found", "n8n-nodes-base.respondToWebhook", 1.1, {
        "respondWith": "text", "responseBody": "Not found", "options": {"responseCode": 404}})
    w.chain("Media Request", "Load Config For Media", "Read Media Request", "Load Production For Media", "Resolve Media", "Media Found?")
    w.connect("Media Found?", "Read Media", out=0)
    w.connect("Media Found?", "Respond Media Not Found", out=1)
    w.connect("Read Media", "Respond With Media")
    # Actions
    w.add("Review Action", "n8n-nodes-base.webhook", 2, {"httpMethod": "GET", "path": "vidgen-review-action", "responseMode": "responseNode", "options": {}},
          webhookId=_id("review", "action"))
    w.execute("Load Config For Action", CFG)
    w.code("Read Action Request", "review/load_request.js")
    w.execute("Load Production For Action", "={{ $('Load Config For Action').first().json.workflows.store }}")
    w.code("Apply Decision", "review/apply_decision.js")
    w.add("Respond With Result", "n8n-nodes-base.respondToWebhook", 1.1, {
        "respondWith": "text", "responseBody": "={{ $json.html }}",
        "options": {"responseCode": "={{ $json.status }}", "responseHeaders": html_headers}})
    w.if_true("Valid Decision?", "={{ $json.route < 3 }}")
    w.code("Save Job", "review/save_job.js")
    w.execute("Save Decision", "={{ $('Load Config For Action').first().json.workflows.store }}")
    w.switch("Decision", "={{ $('Apply Decision').first().json.route }}", 3)
    w.code("Downstream Targets", "review/downstream_targets.js")
    w.if_true("Any Targets?", "={{ !$json._none }}")
    w.switch("Target Type", "={{ $json._target.type === 'webhook' ? 1 : 0 }}", 2)
    w.execute("Run Downstream Workflow", "={{ $json._target.workflow_id }}", mode="each", wait=False)
    w.http("Call Downstream Webhook", "POST", "={{ $json._target.url }}", json_body="={{ JSON.stringify($json) }}", timeout=60000)
    w.code("Regeneration Request", "review/regen_request.js")
    w.execute("Run Orchestrator", "={{ $json.orchestrator_id }}", wait=False)
    w.chain("Review Action", "Load Config For Action", "Read Action Request", "Load Production For Action", "Apply Decision",
            "Respond With Result", "Valid Decision?")
    w.connect("Valid Decision?", "Save Job", out=0)
    w.chain("Save Job", "Save Decision", "Decision")
    w.connect("Decision", "Downstream Targets", out=0)
    w.connect("Decision", "Regeneration Request", out=2)
    w.connect("Downstream Targets", "Any Targets?")
    w.connect("Any Targets?", "Target Type", out=0)
    w.connect("Target Type", "Run Downstream Workflow", out=0)
    w.connect("Target Type", "Call Downstream Webhook", out=1)
    w.connect("Regeneration Request", "Run Orchestrator")
    w.note("About", "## 9 Review Portal\n`GET /webhook/vidgen-review?p=<production>&t=<token>` shows every Short: preview, source timestamps, engagement and QC scores, title/description, cost, MP4 download, and Approve / Reject / Regenerate.\n\nApprove runs the enabled `downstream` targets from Config (YouTube publishing, animation, stylization, editing). Regenerate re-runs the orchestrator for that Short with your notes.\n\n`GET /webhook/vidgen-media` streams previews, posters and downloads from the server (local storage), only for holders of the review token.\n\nSet every **Load Config** node to the Config workflow.", height=330)
    return w


def publisher_wf():
    w = Workflow("publish", "VidGen Shorts - Downstream - YouTube Publisher")
    w.subflow_trigger("Approved Short")
    w.code("Prepare Upload", "publish/prepare.js")
    w.http("Download MP4", "GET", "={{ $json.short.final_url }}", response_format="file", output_property="data", timeout=600000)
    w.add("Upload To YouTube", "n8n-nodes-base.youTube", 1, {
        "resource": "video", "operation": "upload",
        "title": "={{ $('Prepare Upload').item.json.yt_title }}",
        "regionCode": "={{ $('Prepare Upload').item.json.yt_region }}",
        "categoryId": "={{ $('Prepare Upload').item.json.yt_category }}",
        "binaryProperty": "data",
        "options": {
            "description": "={{ $('Prepare Upload').item.json.yt_description }}",
            "privacyStatus": "={{ $('Prepare Upload').item.json.yt_privacy }}",
            "tags": "={{ $('Prepare Upload').item.json.yt_tags }}",
            "selfDeclaredMadeForKids": "={{ $('Prepare Upload').item.json.yt_kids }}",
        },
    }, creds=["youtube_oauth"], onError="continueRegularOutput")
    w.code("Load Request", "publish/load_request.js")
    w.execute("Load Production", "={{ $('Prepare Upload').first().json.workflows.store }}")
    w.code("Record Result", "publish/record_result.js")
    w.execute("Save Production", "={{ $('Prepare Upload').first().json.workflows.store }}")
    w.chain("Approved Short", "Prepare Upload", "Download MP4", "Upload To YouTube", "Load Request", "Load Production", "Record Result", "Save Production")
    w.note("About", "## Downstream: YouTube Publisher\nRuns only after a Short is approved on the review page (enable `youtube_publish` in Config.downstream with this workflow's ID). Uploads the stored MP4 with the generated title, description and hashtags, then records the video ID on the Short.\n\nUploads are private by default (`youtube.privacy_status`).")
    return w


def downstream_template_wf():
    w = Workflow("downstream_template", "VidGen Shorts - Downstream - Animation Template")
    w.subflow_trigger("Approved Short")
    w.code("Input Contract", "downstream/contract.js")
    w.noop("Add Your Animation Steps Here")
    w.chain("Approved Short", "Input Contract", "Add Your Animation Steps Here")
    w.note("About", "## Downstream template (animation, stylization, editing)\nAnimation is deliberately **not** part of the main workflow. Duplicate this workflow, add your steps, and register it in Config.downstream. It receives the approved Short's MP4 plus its EDL, script and storyline.")
    return w
