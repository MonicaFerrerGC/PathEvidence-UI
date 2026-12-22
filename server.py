"""Demo server for the PathEvidence interface.

    pip install -r requirements.txt
    python server.py          # then open http://127.0.0.1:5000/

It serves the page and the handful of endpoints the page calls, taking the routes
and the report from model.py. There is no database, no knowledge graph, no
literature API and no language model in this repository: everything that needs
them is replaced by one saved case, so the interface can be run and screenshotted
on its own. See README.md for how to plug your own model in.

Every URL the page uses is relative, so the app also works behind a reverse proxy.
"""

from __future__ import annotations

import threading
import time
import uuid

from flask import Flask, jsonify, render_template, request

import model
import normalize

app = Flask(__name__)

JOBS: dict[str, dict] = {}       # long tasks, polled by the page
QUERIES: dict[str, dict] = {}    # routes of each query, by query id


def _error(message: str, status: int = 400):
    return jsonify({"ok": False, "error": message}), status


def _start(function, *args) -> str:
    """Run `function(*args, progress)` in a thread and let the page poll its progress."""
    job_id = uuid.uuid4().hex[:12]
    JOBS[job_id] = {"id": job_id, "status": "running", "progress": [], "result": None, "error": None}
    started = time.time()

    def progress(message: str) -> None:
        JOBS[job_id]["progress"].append({"message": message, "t": round(time.time() - started, 1)})

    def run() -> None:
        try:
            JOBS[job_id]["result"] = function(*args, progress)
            JOBS[job_id]["status"] = "done"
        except Exception as exc:                       # noqa: BLE001 - shown in the page
            JOBS[job_id]["error"] = str(exc)
            JOBS[job_id]["status"] = "error"

    threading.Thread(target=run, daemon=True).start()
    return job_id


# ---------------------------------------------------------------- the page
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/status")
def status():
    """What the page needs to label the score and the legend."""
    return jsonify({"generator": model.INFO, "loaded": True,
                    "memgraph": None, "mcp": False, "llm": None})


@app.route("/api/search")
def search():
    """Autocomplete for the two boxes. Only the entities this backend knows about."""
    text = request.args.get("q", "").strip().lower()
    kind = request.args.get("kind", "drug")
    wanted = "drug" if kind == "drug" else "disorder"
    hits = [{"id": i, "name": n} for i, n in model.NAMES.items()
            if normalize.node_type(i) == wanted and (text in n.lower() or text in i.lower())]
    return jsonify(hits[:15])


# ------------------------------------------------------- routes (stage C)
def _run_routes(drug: str, disease: str, progress):
    progress("Asking the path model for routes...")
    raw = model.routes(drug, disease)
    if not raw:
        raise ValueError("The path model returned no route between this drug and this disease.")
    progress(f"Received {len(raw)} route(s). Preparing them...")
    standard = normalize.standardise(raw, model.NAMES, drug, disease)
    query_id = uuid.uuid4().hex[:12]
    QUERIES[query_id] = {"drug": drug, "disease": disease, **standard}
    progress("Done.")
    return {
        "query_id": query_id,
        "drug": {"id": drug, "name": standard["nodes"][drug]["name"]},
        "disease": {"id": disease, "name": standard["nodes"][disease]["name"]},
        "generator": model.INFO,
        "paths": standard["paths"],
        "nodes": standard["nodes"],
        "input_report": {"received": len(raw), "discarded": [], "duplicates": [], "redundant": [],
                         "reversed": [], "with_cycles": [], "format_problems": []},
        "warnings": [],
    }


@app.route("/api/predict", methods=["POST"])
def predict():
    data = request.get_json(silent=True) or {}
    drug = str(data.get("drug", "")).strip()
    disease = str(data.get("disease", "")).strip()
    if not drug or not disease:
        return _error("Please provide both a drug and a disease.")
    if normalize.node_type(drug) != "drug" or normalize.node_type(disease) != "disorder":
        return _error("The first entity must be a drug (DrugBank ID) and the second a disease (MONDO ID).")
    return jsonify({"ok": True, "job_id": _start(_run_routes, drug, disease)})


# ------------------------------------------------- audited report (D + E)
def _run_report(query_id: str, progress):
    query = QUERIES[query_id]
    progress("Checking every step and searching the literature...")
    report = model.report(query["drug"], query["disease"], query["paths"])
    progress("Writing the explanation...")
    report = {**report, "generator": model.INFO}
    progress("Done.")
    return report


@app.route("/api/explain", methods=["POST"])
def explain():
    query_id = (request.get_json(silent=True) or {}).get("query_id", "")
    if query_id not in QUERIES:
        return _error("Unknown query. Find the routes first.", 404)
    return jsonify({"ok": True, "job_id": _start(_run_report, query_id)})


@app.route("/api/jobs/<job_id>")
def job_status(job_id: str):
    job = JOBS.get(job_id)
    if job is None:
        return _error("Unknown job.", 404)
    return jsonify(job)


# ------------------------------------------- one entity (click on a circle)
@app.route("/api/node/<path:node_id>")
def node_details(node_id: str):
    for query in QUERIES.values():
        if node_id in query["nodes"]:
            return jsonify({"ok": True, "node": query["nodes"][node_id], "warnings": []})
    return _error("Unknown entity.", 404)


if __name__ == "__main__":
    print("[UI] Path model:", model.INFO["label"])
    print("[UI] Cases this backend can answer:", ", ".join(f"{d} -> {s}" for d, s in model.known_pairs()))
    print("[UI] Open http://127.0.0.1:5000/")
    app.run(host="127.0.0.1", port=5000, debug=False, threaded=True)
