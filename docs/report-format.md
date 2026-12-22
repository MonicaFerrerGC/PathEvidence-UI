# Report format (what the evidence layer returns)

`model.report(drug, disease, paths)` returns the audited report that fills the
*Overview*, *Explanation*, *Paths & evidence*, *Literature* and *Traceability* tabs.
It is **optional**: raise an exception instead and the page still draws the routes and the
scores, and shows your message when *Explain* is pressed.

`data/demo_report.json` is a complete, real example — read it next to this page.

## Top level

| Key | Required | Used for |
|---|---|---|
| `query` | yes | `{drug: {id, name}, disease: {id, name}, association_status, known_indication, known_contraindication, pair_literature}`. The two booleans raise the notices at the top of the explanation. |
| `paths` | yes | The audited routes (below). Keep the same `rank` as in the route format so clicking a row selects the right diagram. |
| `nodes` | yes | `{identifier: {...}}`, the entity panels (below). |
| `articles` | yes | The literature, grouped by `category` (below). May be empty. |
| `category_labels` | yes | `{direct, route_specific, general_context, weak, none}` -> the formal name of each label, shown as a tooltip. |
| `narrative` | yes | `{generator, markdown, issues: [], fallback}`. `markdown` is the written explanation; only headings, lists, bold and `[PMID:n]` are rendered. |
| `disclaimer` | yes | One sentence shown in grey under the explanation. |
| `safety_warnings`, `warnings` | yes | Lists of strings; may be empty. |
| `provenance` | yes | Traceability, all free text: `{memgraph, evidence_tools, pubmed_queries, pubmed_budget, query_date, llm, prompt_version, seed, ...}`. `memgraph` is just the label of whatever knowledge graph you used; the key keeps its name for compatibility. |
| `search_log`, `input_report`, `ranking_policy`, `context_sent_to_llm`, `timings`, `excluded_articles` | no | Traceability tab only. |

## A route inside `paths`

```jsonc
{
  "rank": 1, "kind": "primary", "hops": 4,
  "nodes": [...], "names": ["Colchicine", "TUBB", ...],
  "model": {"score": 0.815, "score_label": "certainty"},
  "evidence": {"steps_supported": 3, "steps_in_kg": 3, "steps_with_literature": 2, "mechanistic_steps": 3},
  "limitations": [], "gaps": [], "safety_warnings": [],
  "edges": [ /* one per step */ ]
}
```

A step inside `edges`:

| Key | Meaning |
|---|---|
| `source_name`, `target_name` | The two ends, already readable. |
| `semantics` | `{phrase, category, category_label, note, is_safety, is_weak}`. `phrase` is the verb; `is_weak` marks a non-specific link. |
| `status`, `status_label` | One of `supported`, `weak`, `contradicted`, `no_evidence_found`, `search_failed`, `not_searched`, `safety_warning`, plus the words to show. This is the audit's verdict and it drives the colour of the chip. |
| `kg` | `{status, text, other_relations}`. `status` is one of `same_direction`, `reverse_direction`, `other_relation`, `absent`, `inferred`, `unspecified`, `not_checked`. |
| `literature` | `null`, or `{pmids, supporting_pmids, contradicting_pmids, sentence_level_pmids, category}`. |
| `literature_status` | `found`, `no_results`, `search_failed` or `not_searched:<reason>`. |
| `support_sources` | Which channels back the step: any of `literature`, `description`, `definition`, `curated_database`. Empty means nothing backs it. |
| `model` | `{score}` for this step, if your model gives one. |

## An entity inside `nodes`

`{name, type, type_label, kg_description, kg_description_source, external: {source, text, url},
is_generic, generic_reason, synonyms: [], resolution: {input, method, candidates, note}}`.

`resolution.method` of `unresolved` or `ambiguous` draws the circle with a dashed border and
says so in the panel; `is_generic` warns that the entity is a hub that explains little.

## An article inside `articles`

`{pmid, title, journal, year, study_type, category, category_label,
links: [{segment: [id, id], key_sentences: []}], mentions_safety_concern, contradicting, safety_only}`.

`category` is what the article mentions, and it is what the *Literature* grouping uses:

| `category` | Shown as |
|---|---|
| `direct` | About the drug and the disease |
| `route_specific` | About a step of the route |
| `general_context` | Related background |
| `weak` | Only loosely related |

`links[].segment` holds the two identifiers the article was found for, which is how the
entity panels count the articles that mention each entity.
