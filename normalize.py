"""Turn the simple route format a path model returns into what the interface renders.

A path model only has to return node identifiers, the relation of each step and
(optionally) scores — see docs/route-format.md. The interface needs a bit more:
a type and a readable name per node, a verb per step and a slot for the reference
graph check. This module fills that in without any external service, so the page
works with nothing but your model.

In the full PathEvidence pipeline this step also resolves every identifier against
the reference knowledge graph, checks whether each step is recorded there and in
which direction, and flags hub entities. Here every step is reported as
"not checked", which the interface shows honestly as such.
"""

from __future__ import annotations

PREFIX_TO_TYPE = {
    "drugbank": "drug", "mondo": "disorder", "uniprot": "protein", "entrez": "gene",
    "go": "go", "hpo": "phenotype", "meddra": "side_effect", "reactome": "pathway",
    "uberon": "tissue", "clinvar": "genomic_variant",
    "pfam": "signature", "interpro": "signature", "panther": "signature", "cdd": "signature",
    "gene3d": "signature", "prosite": "signature", "prints": "signature", "smart": "signature",
    "superfamily": "signature", "tigrfams": "signature", "hamap": "signature", "pirsf": "signature",
}
TYPE_LABELS = {
    "drug": "Drug", "disorder": "Disease", "protein": "Protein", "gene": "Gene", "go": "GO term",
    "phenotype": "Phenotype", "side_effect": "Side effect", "pathway": "Pathway", "tissue": "Tissue",
    "genomic_variant": "Genomic variant", "signature": "Protein signature", "other": "Other",
}
# Readable verb per relation name. Anything unknown falls back to "is linked to",
# which is what the interface should say when the model does not name the relation.
RELATION_PHRASES = {
    "drughastarget": "acts on",
    "drughasindication": "is approved for",
    "drughascontraindication": "is contraindicated in",
    "drughassideeffect": "can cause",
    "proteininteractswithprotein": "interacts with",
    "proteinhasgoannotation": "takes part in",
    "proteinencodedbygene": "is encoded by",
    "geneassociatedwithdisorder": "is associated with",
    "proteininpathway": "takes part in",
    "disorderissubtypeofdisorder": "is a kind of",
    "disorderhasphenotype": "shows",
    "moleculesimilaritymolecule": "is chemically similar to",
}
DEFAULT_PHRASE = "is linked to"


def node_type(node_id: str) -> str:
    return PREFIX_TO_TYPE.get(str(node_id).split(".", 1)[0].lower(), "other")


def phrase_for(relation: str | None) -> str:
    if not relation:
        return DEFAULT_PHRASE
    return RELATION_PHRASES.get(str(relation).replace("_", "").lower(), DEFAULT_PHRASE)


def describe_nodes(ids, names: dict) -> dict:
    """One entry per node: what the diagram and the entity panel need."""
    out = {}
    for node_id in ids:
        kind = node_type(node_id)
        out[node_id] = {
            "id": node_id,
            "name": names.get(node_id) or node_id,
            "type": kind,
            "type_label": TYPE_LABELS[kind],
            # "exact" means "taken as given": this demo does not resolve identifiers.
            "resolution": {"input": node_id, "id": node_id, "method": "exact", "candidates": [], "note": ""},
            "kg_found": None,
            "kg_description": "",
            "is_generic": False,
            "synonyms": [],
            "external": None,
        }
    return out


def standardise(raw_paths: list[dict], names: dict, drug: str, disease: str) -> dict:
    """Route format of the model -> route format of the interface.

    The first route in the list is the main one ("primary"); the rest are alternatives,
    kept in the model's own order.
    """
    paths = []
    for rank, raw in enumerate(raw_paths, start=1):
        nodes = list(raw["nodes"])
        if nodes[0] == disease and nodes[-1] == drug:       # written backwards: turn it round
            nodes = nodes[::-1]
            raw = {**raw, "relations": list(reversed(raw.get("relations") or [])),
                   "directions": [-(d or 1) for d in reversed(raw.get("directions") or [])],
                   "edge_scores": list(reversed(raw.get("edge_scores") or []))}
        hops = len(nodes) - 1
        relations = (list(raw.get("relations") or []) + [None] * hops)[:hops]
        directions = (list(raw.get("directions") or []) + [None] * hops)[:hops]
        edge_scores = (list(raw.get("edge_scores") or []) + [None] * hops)[:hops]
        edges = []
        for i, (a, b) in enumerate(zip(nodes, nodes[1:])):
            direction = directions[i] if directions[i] in (1, -1) else 1
            source, target = (a, b) if direction == 1 else (b, a)
            edges.append({
                "index": i + 1, "from": a, "to": b, "source": source, "target": target,
                "relation": relations[i] or "unspecified",
                "relation_origin": "generator" if relations[i] else "unspecified",
                "direction": direction,
                "phrase": phrase_for(relations[i]),
                # No reference graph in this repository, so nothing is verified here.
                "kg": {"status": "not_checked", "canonical": None, "stored": [], "other_relations": [],
                       "inferred_from": [], "text": "not checked in this demo", "safety_in_graph": []},
                "model": {"score": edge_scores[i]},
            })
        paths.append({
            "rank": rank, "generator_rank": rank,
            "kind": "primary" if rank == 1 else "alternative",
            "nodes": nodes, "input_nodes": list(raw["nodes"]),
            "names": [names.get(n, n) for n in nodes],
            "edges": edges, "hops": hops, "reversed": nodes != list(raw["nodes"]),
            "has_cycle": len(set(nodes)) < len(nodes),
            "model": {"score": raw.get("score"), "score_label": raw.get("score_label", "score"),
                      **(raw.get("metadata") or {})},
        })
    every_node = [n for p in paths for n in p["nodes"]]
    return {"paths": paths, "nodes": describe_nodes(dict.fromkeys(every_node), names)}
