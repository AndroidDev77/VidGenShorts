"""Utility workflows: Config, LLM Gateway, Production Store, Gemini File Upload, Error Handler."""
from n8n import Workflow

PROD_COLUMNS = [
    ("production_id", "string", "={{ $json.row.production_id }}"),
    ("status", "string", "={{ $json.row.status }}"),
    ("source_url", "string", "={{ $json.row.source_url }}"),
    ("source_title", "string", "={{ $json.row.source_title }}"),
    ("review_token", "string", "={{ $json.row.review_token }}"),
    ("execution_id", "string", "={{ $json.row.execution_id }}"),
    ("total_cost_usd", "number", "={{ $json.row.total_cost_usd }}"),
    ("shorts_count", "number", "={{ $json.row.shorts_count }}"),
    ("created_at", "string", "={{ $json.row.created_at }}"),
    ("updated_at", "string", "={{ $json.row.updated_at }}"),
    ("data_json", "string", "={{ $json.row.data_json }}"),
]
SHORT_COLUMNS = [(c, t, "={{ $json." + c + " }}") for c, t in [
    ("short_key", "string"), ("production_id", "string"), ("short_id", "string"), ("status", "string"),
    ("rank", "number"), ("engagement_score", "number"), ("title", "string"), ("description", "string"),
    ("source_timestamps", "string"), ("duration_sec", "number"), ("final_url", "string"),
    ("download_url", "string"), ("poster_url", "string"), ("cost_usd", "number"), ("qc_score", "number"),
    ("review_decision", "string"), ("downstream_status", "string"), ("updated_at", "string"),
]]


def config_wf():
    w = Workflow("config", "VidGen Shorts - Util - Config")
    w.subflow_trigger()
    w.code("Config", "config/config.js")
    w.chain("Start", "Config")
    w.note("About", "## VidGen Shorts config\nEdit the **Config** node: workflow IDs, AI providers and models, executor, captions, budgets and price estimates.\n\nNo API keys go here; they are n8n credentials.")
    return w


def gateway_wf():
    w = Workflow("gateway", "VidGen Shorts - Util - LLM Gateway")
    w.subflow_trigger()
    w.code("Build Request", "gateway/build_request.js")
    w.switch("Provider", "={{ $json.provider_index }}", 3)
    body = "={{ JSON.stringify($json.body) }}"
    w.http("Gemini", "POST", "={{ $json.url }}", cred="gemini", json_body=body, timeout=600000, batch=(2, 1000))
    w.http("OpenAI", "POST", "={{ $json.url }}", cred="openai", predefined="openAiApi", json_body=body, timeout=600000, batch=(2, 1000))
    w.http("Anthropic", "POST", "={{ $json.url }}", cred="anthropic", json_body=body, timeout=600000, batch=(2, 1000),
           headers=[("anthropic-version", "2023-06-01")])
    w.code("Normalize Response", "gateway/normalize_response.js")
    w.chain("Start", "Build Request", "Provider")
    for i, n in enumerate(["Gemini", "OpenAI", "Anthropic"]):
        w.connect("Provider", n, out=i)
        w.connect(n, "Normalize Response")
    w.note("About", "## LLM Gateway\nOne provider-neutral interface for Gemini, OpenAI and Anthropic: text, images/video (Gemini), JSON output and **tool calling**.\n\nInput items: `{ref, provider, model, system, messages[], tools[], json, max_output_tokens, pricing}`.\nOutput items: `{ref, ok, text, json, tool_calls[], assistant_message, usage, cost_usd, error}`.\n\nAppend `assistant_message` plus a `{role:'tool', results[]}` message to continue a tool-calling loop.", height=320)
    return w


def store_wf():
    w = Workflow("store", "VidGen Shorts - Util - Production Store")
    w.subflow_trigger()
    w.switch("Operation", "={{ {save: 0, load: 1, fail_by_execution: 2}[$json._store && $json._store.op] ?? 0 }}", 3)
    # save
    w.code("Production Row", "store/production_row.js")
    w.datatable("Upsert Production", "upsert", "vidgen_productions",
                filters=[("production_id", "={{ $json.row.production_id }}")], columns=PROD_COLUMNS)
    w.code("Short Rows", "store/short_rows.js")
    w.if_true("Any Shorts?", "={{ !$json._none }}")
    w.datatable("Upsert Short", "upsert", "vidgen_shorts", filters=[("short_key", "={{ $json.short_key }}")], columns=SHORT_COLUMNS)
    w.code("After Save", "store/after_save.js")
    w.if_true("Notify?", "={{ $json.notify }}")
    w.http("Send Notification", "POST", "={{ $json.notify_url }}", json_body="={{ JSON.stringify($json.notify_body) }}", timeout=20000)
    w.code("Return Job", "store/return_job.js")
    w.connect("Start", "Operation")
    w.connect("Operation", "Production Row", out=0)
    w.chain("Production Row", "Upsert Production", "Short Rows", "Any Shorts?")
    w.connect("Any Shorts?", "Upsert Short", out=0)
    w.connect("Any Shorts?", "After Save", out=1)
    w.connect("Upsert Short", "After Save")
    w.connect("After Save", "Notify?")
    w.connect("Notify?", "Send Notification", out=0)
    w.connect("Notify?", "Return Job", out=1)
    w.connect("Send Notification", "Return Job")
    # load
    w.datatable("Get Production", "get", "vidgen_productions", filters=[("production_id", "={{ $json._store.production_id }}")],
                limit=1, alwaysOutputData=True)
    w.code("Parse Production", "store/parse_production.js")
    w.connect("Operation", "Get Production", out=1)
    w.connect("Get Production", "Parse Production")
    # fail by execution (used by the error handler)
    w.datatable("Find By Execution", "get", "vidgen_productions", filters=[("execution_id", "={{ $json._store.execution_id }}")],
                limit=1, alwaysOutputData=True)
    w.code("Mark Failed", "store/mark_failed.js")
    w.if_true("Found?", "={{ $json.found }}")
    w.code("Not Found", "store/not_found.js")
    w.connect("Operation", "Find By Execution", out=2)
    w.chain("Find By Execution", "Mark Failed", "Found?")
    w.connect("Found?", "Production Row", out=0)
    w.connect("Found?", "Not Found", out=1)
    w.note("About", "## Production Store\nPersists productions and Shorts in **n8n Data Tables**:\n- `vidgen_productions` (one row per run, full JSON in `data_json`)\n- `vidgen_shorts` (one browsable row per Short)\n\nOps via `_store.op`: `save` (returns the job, optionally notifies with `_store.message`), `load` (`{found, job}`), `fail_by_execution`.\n\nAfter import, open each Data Table node and select the table.", height=320)
    return w


def gemini_upload_wf():
    w = Workflow("gemini_upload", "VidGen Shorts - Util - Gemini File Upload")
    w.subflow_trigger()
    w.code("Prepare Upload", "gemini_upload/prepare.js")
    w.http("Start Upload Session", "POST", "https://generativelanguage.googleapis.com/upload/v1beta/files", cred="gemini",
           json_body="={{ JSON.stringify({ file: { display_name: $json.display_name } }) }}",
           headers=[("X-Goog-Upload-Protocol", "resumable"), ("X-Goog-Upload-Command", "start"),
                    ("X-Goog-Upload-Header-Content-Type", "={{ $json.mime }}"),
                    ("X-Goog-Upload-Header-Content-Length", "={{ $json.size_bytes || '' }}")],
           full_response=True)
    w.code("Attach Upload URL", "gemini_upload/attach_upload_url.js")
    w.if_true("File On Server?", "={{ String($json.url || '').startsWith('/') }}")
    w.add("Read Media File", "n8n-nodes-base.readWriteFile", 1,
          {"operation": "read", "fileSelector": "={{ $json.url }}", "options": {"dataPropertyName": "data"}}, onError="continueRegularOutput")
    w.http("Download Media", "GET", "={{ $json.url }}", timeout=1800000, response_format="file", output_property="data")
    w.code("Merge Binary", "gemini_upload/merge_binary.js")
    w.http("Upload Bytes", "POST", "={{ $json.upload_url }}", cred="gemini", body_kind="binary", binary_field="data",
           headers=[("X-Goog-Upload-Offset", "0"), ("X-Goog-Upload-Command", "upload, finalize")], timeout=1800000)
    w.code("Track Files", "gemini_upload/track_files.js")
    w.wait("Wait For Processing", "={{ $json.poll_interval_sec || 10 }}")
    w.http("Get File State", "GET", "={{ $json.status_url || 'https://generativelanguage.googleapis.com/v1beta/files/none' }}", cred="gemini", timeout=30000)
    w.code("Evaluate", "gemini_upload/eval_files.js")
    w.if_true("All Processed?", "={{ $json._all_done }}")
    w.code("Result", "gemini_upload/result.js")
    w.chain("Start", "Prepare Upload", "Start Upload Session", "Attach Upload URL", "File On Server?")
    w.connect("File On Server?", "Read Media File", out=0)
    w.connect("File On Server?", "Download Media", out=1)
    w.connect("Read Media File", "Merge Binary")
    w.chain("Download Media", "Merge Binary",
            "Upload Bytes", "Track Files", "Wait For Processing", "Get File State", "Evaluate", "All Processed?")
    w.connect("All Processed?", "Result", out=0)
    w.connect("All Processed?", "Wait For Processing", out=1)
    w.note("About", "## Gemini File Upload\nStreams a video into the Gemini Files API (resumable upload) and waits until it is ACTIVE, so Gemini can watch non-YouTube sources and finished Shorts.\n\nInput: `{ref, url, mime, size_bytes, display_name}`. Output: `{ref, ok, file_uri, file_name, expires_at, error}`.\nFiles expire after 48 hours.\n\nLarge sources pass through n8n: set `N8N_DEFAULT_BINARY_DATA_MODE=filesystem`.", height=320)
    return w


def error_wf():
    w = Workflow("errors", "VidGen Shorts - Util - Error Handler")
    w.add("Error Trigger", "n8n-nodes-base.errorTrigger", 1, {})
    w.execute("Load Config", "REPLACE_CONFIG_WORKFLOW_ID")
    w.code("Describe Error", "errors/describe_error.js")
    w.execute("Mark Production Failed", "={{ $json.config.workflows.store }}")
    w.code("Direct Notify?", "errors/direct_notify.js")
    w.if_true("Notify?", "={{ $json.notify }}")
    w.http("Send Notification", "POST", "={{ $json.notify_url }}", json_body="={{ JSON.stringify($json.notify_body) }}", timeout=20000)
    w.chain("Error Trigger", "Load Config", "Describe Error", "Mark Production Failed", "Direct Notify?", "Notify?")
    w.connect("Notify?", "Send Notification", out=0)
    w.note("About", "## Error Handler\nSet this as the **Error workflow** in the settings of the main orchestrator and review portal. It marks the production as failed and sends a notification.\n\nSet the Config workflow ID in **Load Config**.")
    return w
