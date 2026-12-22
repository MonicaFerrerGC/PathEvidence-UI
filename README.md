# PathEvidence UI

A web interface for **auditing mechanistic drug–disease routes**. It takes the routes a
path model proposes and shows, on one screen, whether each step actually holds up:

<!-- Drop a screenshot of the Overview tab here as docs/overview.png and uncomment:
![The three views of the audit](docs/overview.png) -->

1. **Routes and the status of each segment** — every route the model proposed, its score,
   and for the chosen one the verdict on each step: supported, weak, contradicted, absent
   from the reference graph, or never searched.
2. **Articles grouped by what they mention** — the literature sorted by how close it is to
   the question, from "about the drug and the disease" down to "only loosely related".
3. **Entities of this route** — one panel per entity, with its description and a warning
   when it is a hub that explains little.

The model's score is always on screen — on the arrows, on the route table and on the ring —
and it is deliberately kept apart from the evidence. A step can score 100% and still be
reported as *weak* and *not in the reference graph*. That gap is what the interface exists
to make visible.

## Run it

```bash
pip install -r requirements.txt
python server.py          # open http://127.0.0.1:5000/
```

Type `colchicine` and `atherosclerosis` (the boxes autocomplete), press **Find routes**,
then **Explain**.

No database, no knowledge graph, no literature API and no language model are needed: this
repository ships one saved case so the interface can be run, read and screenshotted on its
own.

## Plug your own model in

Everything model-specific lives in **`model.py`**, in two functions:

```python
def routes(drug, disease) -> list[dict]:
    """The routes your path model proposes, best first."""

def report(drug, disease, paths) -> dict:
    """The audited report. Optional: raise instead and the page still draws the routes."""
```

- **`routes()`** is the only one you need. The minimum is a list of node identifiers per
  route; relations, direction and per-step scores are optional and make the page richer.
  Format and every field: **[docs/route-format.md](docs/route-format.md)**.
- **`report()`** is what an evidence layer produces: the status of every step, the articles
  grouped by label and a panel per entity. Format:
  **[docs/report-format.md](docs/report-format.md)**, and `data/demo_report.json` is a
  complete real example to read alongside it.

Nothing else has to change. `normalize.py` fills in what the page needs but a model does not
produce — a type and a label per node, a verb per step, and the slot for the reference-graph
check, which without a graph reads *not checked* and is shown as such.

### What this means in practice

Any path model fits: a graph neural network, a Bayesian edge-cost model, a random walk, a
set of precomputed routes, an LLM that proposes mechanisms. It only has to say **which
entities it walked through**. Everything the interface adds — the per-step verdict, the
grouped literature, the entity panels, the traceability tab — is layered on top of that
one list, which is why the audit does not depend on how the routes were produced.

## Layout

```
server.py            the handful of endpoints the page calls (Flask, ~150 lines)
model.py             >>> plug your model in here <<<
normalize.py         route format of a model -> route format of the interface
templates/index.html the page
static/js/graph.js   the diagram (vis-network, loaded from a CDN)
static/js/report.js  the four report views, including the three-column Overview
static/js/app.js     page logic: form, polling, route selection, entity panel
static/css/style.css the styles
data/                the saved case: routes and audited report
docs/                the two formats
```

The front-end files are the ones from the full system, unchanged except the name in the
header, so this repository doubles as documentation of the contract that system uses.

## What is not here

The evidence layer itself: the reference knowledge graph, the literature search, and the
language model that writes the explanation, together with their credentials and their
deployment. They are replaced by one saved report. This repository is the interface and its
contract, not the pipeline.

## Notes

- All URLs the page uses are relative, so it also works behind a reverse proxy.
- The development server is for local use. Put it behind a real WSGI server to expose it.
- The explanation in the saved case was written by a language model and validated
  automatically; the disclaimer shown under it is part of the report, not decoration.
