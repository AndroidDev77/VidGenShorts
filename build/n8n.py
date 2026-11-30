"""Tiny helper library for generating importable n8n workflow JSON.

Workflows are defined in build/workflows_*.py using these helpers; build/build.py writes
workflows/*.json. Code node bodies live in src/nodes/** and can pull in shared helpers with a
line containing `//@include common`.
"""
import json
import re
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"

# Credential placeholders. After import, pick the matching credential in each node
# (docs/SETUP.md lists how to create each one).
CREDS = {
    "gemini": ("httpHeaderAuth", "VidGen Gemini"),
    "openai": ("openAiApi", "VidGen OpenAI"),
    "anthropic": ("httpHeaderAuth", "VidGen Anthropic"),
    "assemblyai": ("httpHeaderAuth", "VidGen AssemblyAI"),
    "elevenlabs": ("httpHeaderAuth", "VidGen ElevenLabs"),
    "shotstack": ("httpHeaderAuth", "VidGen Shotstack"),
    "auphonic": ("httpHeaderAuth", "VidGen Auphonic"),
    "youtube_key": ("httpQueryAuth", "VidGen YouTube Data API Key"),
    "downloader": ("httpHeaderAuth", "VidGen Downloader"),
    "rendi": ("httpHeaderAuth", "VidGen Rendi"),
    "youtube_oauth": ("youTubeOAuth2Api", "VidGen YouTube OAuth"),
}

_NS = uuid.UUID("6b1f3d1c-2f43-4c1e-9d55-7a0e5b8f2a10")


def _id(*parts):
    return str(uuid.uuid5(_NS, "/".join(parts)))


def load_code(rel, subs=None):
    text = (SRC / "nodes" / rel).read_text()
    common = (SRC / "lib" / "common.js").read_text()
    text = text.replace("//@include common", common)
    for m in re.findall(r"//@include ([a-z_]+)", text):
        text = text.replace("//@include " + m, (SRC / "lib" / (m + ".js")).read_text())
    for k, v in (subs or {}).items():
        text = text.replace("{{" + k + "}}", str(v))
    if re.search(r"\{\{[A-Z_]+\}\}", text):
        raise ValueError(f"unreplaced template variable in {rel}")
    return text


class Workflow:
    def __init__(self, key, name, description=""):
        self.key = key
        self.name = name
        self.description = description
        self.nodes = []
        self.by_name = {}
        self.conns = {}
        self.error_workflow = True

    # ---- generic ----
    def add(self, name, type_, version, params, creds=None, **extra):
        if name in self.by_name:
            raise ValueError(f"duplicate node name {name!r} in {self.name}")
        node = {
            "parameters": params,
            "id": _id(self.key, name),
            "name": name,
            "type": type_,
            "typeVersion": version,
            "position": [0, 0],
        }
        if creds:
            node["credentials"] = {}
            for c in creds:
                ctype, cname = CREDS[c]
                node["credentials"][ctype] = {"id": "REPLACE_" + c.upper(), "name": cname}
        for k, v in extra.items():
            node[k] = v
        self.nodes.append(node)
        self.by_name[name] = node
        return name

    def connect(self, a, b, out=0, inp=0):
        for n in (a, b):
            if n not in self.by_name:
                raise ValueError(f"unknown node {n!r} in {self.name}")
        outs = self.conns.setdefault(a, {}).setdefault("main", [])
        while len(outs) <= out:
            outs.append([])
        outs[out].append({"node": b, "type": "main", "index": inp})

    def chain(self, *names):
        for a, b in zip(names, names[1:]):
            self.connect(a, b)

    def datatable(self, name, operation, table, filters=None, columns=None, limit=None, **extra):
        """n8n Data Table node (n8n >= 1.113). Re-select the table after import (see docs/SETUP.md)."""
        p = {
            "resource": "row",
            "operation": operation,
            "dataTableId": {"__rl": True, "mode": "list", "value": "", "cachedResultName": table},
        }
        if filters:
            p["matchType"] = "allConditions"
            p["filters"] = {"conditions": [{"keyName": k, "condition": "eq", "keyValue": v} for k, v in filters]}
        if columns is not None:
            schema = [{"id": c, "displayName": c, "required": False, "defaultMatch": False, "display": True,
                       "type": t, "canBeUsedToMatch": True} for c, t, _ in columns]
            p["columns"] = {"mappingMode": "defineBelow", "value": {c: v for c, _, v in columns},
                            "matchingColumns": [], "schema": schema,
                            "attemptToConvertTypes": False, "convertFieldsToString": False}
        if limit:
            p["returnAll"] = False
            p["limit"] = limit
        return self.add(name, "n8n-nodes-base.dataTable", 1, p, **extra)

    def note(self, name, text, width=420, height=260):
        return self.add(name, "n8n-nodes-base.stickyNote", 1, {"content": text, "width": width, "height": height})

    # ---- node shortcuts ----
    def code(self, name, rel, mode="all", subs=None, **extra):
        params = {"jsCode": load_code(rel, subs)}
        if mode == "each":
            params["mode"] = "runOnceForEachItem"
        return self.add(name, "n8n-nodes-base.code", 2, params, **extra)

    def subflow_trigger(self, name="Start"):
        return self.add(name, "n8n-nodes-base.executeWorkflowTrigger", 1.1, {"inputSource": "passthrough"})

    def execute(self, name, workflow_id_expr, mode="once", wait=True, **extra):
        return self.add(name, "n8n-nodes-base.executeWorkflow", 1.2, {
            "workflowId": {"__rl": True, "mode": "id", "value": workflow_id_expr},
            "workflowInputs": {"mappingMode": "defineBelow", "value": {}, "matchingColumns": [], "schema": [],
                               "attemptToConvertTypes": False, "convertFieldsToString": True},
            "mode": mode,
            "options": {"waitForSubWorkflow": wait},
        }, **extra)

    def if_true(self, name, expr):
        """IF node that routes to output 0 when `expr` (an n8n expression) is true."""
        return self.add(name, "n8n-nodes-base.if", 2.2, {
            "conditions": {
                "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 2},
                "conditions": [{
                    "id": _id(self.key, name, "cond"),
                    "leftValue": expr,
                    "rightValue": "",
                    "operator": {"type": "boolean", "operation": "true", "singleValue": True},
                }],
                "combinator": "and",
            },
            "looseTypeValidation": True,
            "options": {},
        })

    def switch(self, name, index_expr, n_outputs):
        """Switch node in expression mode: output index = value of index_expr."""
        return self.add(name, "n8n-nodes-base.switch", 3.2, {
            "mode": "expression",
            "numberOutputs": n_outputs,
            "output": index_expr,
        })

    def wait(self, name, seconds_expr):
        return self.add(name, "n8n-nodes-base.wait", 1.1, {"amount": seconds_expr, "unit": "seconds"},
                        webhookId=_id(self.key, name, "webhook"))

    def noop(self, name):
        return self.add(name, "n8n-nodes-base.noOp", 1, {})

    def http(self, name, method, url, cred=None, json_body=None, headers=None, query=None, timeout=120000,
             response_format=None, output_property=None, full_response=False, never_error=False,
             batch=None, body_kind=None, body_params=None, binary_field=None, retry=True,
             continue_on_fail=True, predefined=None, extra_options=None, **extra):
        p = {"method": method, "url": url}
        creds = None
        if predefined:
            p["authentication"] = "predefinedCredentialType"
            p["nodeCredentialType"] = predefined
            creds = [cred]
        elif cred:
            ctype = CREDS[cred][0]
            p["authentication"] = "genericCredentialType"
            p["genericAuthType"] = ctype
            creds = [cred]
        if query:
            p["sendQuery"] = True
            p["queryParameters"] = {"parameters": [{"name": k, "value": v} for k, v in query]}
        if headers:
            p["sendHeaders"] = True
            p["headerParameters"] = {"parameters": [{"name": k, "value": v} for k, v in headers]}
        if json_body is not None:
            p["sendBody"] = True
            p["specifyBody"] = "json"
            p["jsonBody"] = json_body
        elif body_kind == "form-urlencoded":
            p["sendBody"] = True
            p["contentType"] = "form-urlencoded"
            p["bodyParameters"] = {"parameters": [{"name": k, "value": v} for k, v in body_params]}
        elif body_kind == "multipart":
            p["sendBody"] = True
            p["contentType"] = "multipart-form-data"
            params = []
            for k, v in body_params:
                if v == "__binary__":
                    params.append({"parameterType": "formBinaryData", "name": k, "inputDataFieldName": binary_field or "data"})
                else:
                    params.append({"name": k, "value": v})
            p["bodyParameters"] = {"parameters": params}
        elif body_kind == "binary":
            p["sendBody"] = True
            p["contentType"] = "binaryData"
            p["inputDataFieldName"] = binary_field or "data"
        opts = {"timeout": timeout}
        resp = {}
        if full_response:
            resp["fullResponse"] = True
        if never_error:
            resp["neverError"] = True
        if response_format:
            resp["responseFormat"] = response_format
            if output_property:
                resp["outputPropertyName"] = output_property
        if resp:
            opts["response"] = {"response": resp}
        if batch:
            opts["batching"] = {"batch": {"batchSize": batch[0], "batchInterval": batch[1]}}
        if extra_options:
            opts.update(extra_options)
        p["options"] = opts
        settings = {}
        if retry:
            settings.update({"retryOnFail": True, "maxTries": 3, "waitBetweenTries": 5000})
        if continue_on_fail:
            settings["onError"] = "continueRegularOutput"
        settings.update(extra)
        return self.add(name, "n8n-nodes-base.httpRequest", 4.2, p, creds=creds, **settings)

    # ---- output ----
    def _layout(self):
        incoming = {n["name"]: [] for n in self.nodes}
        for a, d in self.conns.items():
            for outs in d["main"]:
                for c in outs:
                    incoming[c["node"]].append(a)
        col = {}
        order = [n["name"] for n in self.nodes if n["type"] != "n8n-nodes-base.stickyNote"]
        # Longest path from roots, ignoring back edges (by definition order).
        idx = {n: i for i, n in enumerate(order)}
        for n in order:
            preds = [p for p in incoming.get(n, []) if idx.get(p, 1e9) < idx[n]]
            col[n] = max([col[p] + 1 for p in preds], default=0)
        rows = {}
        for n in order:
            c = col[n]
            r = rows.get(c, 0)
            rows[c] = r + 1
            self.by_name[n]["position"] = [c * 240, r * 180]
        notes = [n for n in self.nodes if n["type"] == "n8n-nodes-base.stickyNote"]
        for i, n in enumerate(notes):
            n["position"] = [-520, i * 300 - 40]

    def to_json(self, error_workflow_id=None):
        self._layout()
        settings = {"executionOrder": "v1", "saveManualExecutions": True, "callerPolicy": "workflowsFromSameOwner"}
        return {
            "name": self.name,
            "nodes": self.nodes,
            "connections": self.conns,
            "settings": settings,
            "pinData": {},
            "meta": {"templateCredsSetupCompleted": False},
            "tags": [],
        }
