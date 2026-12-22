# Route format (what your path model returns)

`model.routes(drug, disease)` returns a **list of routes, best first**. The first one is
shown as the *main route*; the rest become *alternatives*, in the order you give them.
The interface never re-ranks them.

```jsonc
[
  {
    "nodes": ["drugbank.DB01394", "uniprot.P07437", "go.0070527", "mondo.0005311"],
    "relations": ["DrugHasTarget", "ProteinHasGOAnnotation", "IsRelatedTo"],
    "directions": [1, 1, 1],
    "score": 0.815,
    "score_label": "certainty",
    "edge_scores": [0.981, 0.996, 0.999],
    "metadata": {"total_cost": 5.52}
  }
]
```

| Field | Required | Meaning |
|---|---|---|
| `nodes` | **yes** | Identifiers from the drug to the disease. One fewer relation than nodes. A route written backwards (disease first) is turned round automatically. |
| `relations` | no | Name of each step's relation. `null` or missing is fine: the step is then drawn as *is linked to* and marked as a relation the model did not specify. |
| `directions` | no | `1` if the relation reads `nodes[i] -> nodes[i+1]`, `-1` if it reads the other way. Defaults to `1`. |
| `score` | no | Score of the whole route, **in `[0, 1]`**. Drawn as a coloured chip and as the ring in the sidebar. |
| `score_label` | no | What your score means: `certainty`, `probability`, `score`… The interface uses the word verbatim. |
| `edge_scores` | no | One score per step, in `[0, 1]`. Colours and thickens each arrow and writes the percentage on it. |
| `metadata` | no | Anything else; shown only in the traceability tab. Never sent to a language model. |

## Identifiers

Node types are read from the prefix of the identifier (`drugbank.`, `mondo.`, `uniprot.`,
`entrez.`, `go.`, `hpo.`, `meddra.`, `reactome.`, `uberon.`…), which decides the colour and
the label of each circle. Unknown prefixes are drawn as *Other*. The first node must be a
drug and the last a disease. Readable names come from `model.NAMES`; without a name the
identifier itself is shown.

## What the interface does with it

`normalize.standardise()` turns this into what the page draws: it adds a type and a label
per node, a verb per step, and a slot for the reference-graph check which in this
repository always reads *not checked*. In the full PathEvidence pipeline that slot is
filled by verifying every step against the reference knowledge graph.

Scores are shown **as the model's own preference and nothing else**. They are never mixed
with the evidence: a step can carry a high score and still be reported as weak or absent
from the graph, which is the whole point of the audit.
