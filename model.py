"""=========================  PLUG YOUR MODEL IN HERE  =========================

Two functions is all the interface needs.

1. `routes(drug, disease)` -> the routes your path model proposes.
   Format: docs/route-format.md. The minimum is a list of node identifiers per
   route; relations, direction and scores are optional but make the page richer.

2. `report(drug, disease, paths)` -> the audited report.
   Format: docs/report-format.md. This is what the evidence layer produces: the
   status of every step, the articles grouped by label and a panel per entity.
   It is optional: without it the page still draws the routes and the scores,
   and the "Explain" button simply says that no evidence backend is wired in.

The functions below just replay one saved case so that the page can be run and
screenshotted with no model, no knowledge graph and no API keys. Replace the
bodies with calls to your own model and keep the return format.
=============================================================================="""

from __future__ import annotations

import json
from pathlib import Path

DATA = Path(__file__).resolve().parent / "data"
_ROUTES = json.loads((DATA / "demo_routes.json").read_text(encoding="utf-8"))
_REPORT = json.loads((DATA / "demo_report.json").read_text(encoding="utf-8"))

#: Shown in the sidebar and in the traceability tab: name, what the score means,
#: and whether the model gives one score per step (the diagram colours each step).
INFO = _ROUTES["generator"]

#: Readable names of the identifiers this demo knows about. A real model would
#: normally get these from its own graph.
NAMES: dict[str, str] = _ROUTES["names"]

_DEMO = {(q["drug"], q["disease"]): q["paths"] for q in _ROUTES["queries"]}


def known_pairs() -> list[tuple[str, str]]:
    """Drug-disease pairs this backend can answer (used to validate the form)."""
    return list(_DEMO)


def routes(drug: str, disease: str) -> list[dict]:
    """>>> REPLACE ME <<<  Return the routes your model proposes, best first."""
    paths = _DEMO.get((drug, disease))
    if paths is None:
        raise ValueError(
            "This demo ships a single saved case. Implement model.routes() to answer "
            "other queries: it only has to return a list of routes, see docs/route-format.md."
        )
    return paths


def report(drug: str, disease: str, paths: list[dict]) -> dict:
    """>>> REPLACE ME <<<  Return the audited report, or raise if you have no evidence layer."""
    if (drug, disease) not in _DEMO:
        raise ValueError("No evidence backend is wired in this repository: implement model.report().")
    return _REPORT
