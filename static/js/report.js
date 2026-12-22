// report.js — renders the explanation report (stages D and E) in plain language.

const Report = (() => {
    const esc = (t) => Graph.esc(t);
    const pmidLink = (p) => `<a href="https://pubmed.ncbi.nlm.nih.gov/${p}/" target="_blank" rel="noopener">PMID:${p}</a>`;

    // Plain-language names of the literature categories (the formal name is kept as a tooltip).
    const PLAIN = {
        direct:          { label: 'About the drug and the disease', hint: 'These articles mention both the drug and the disease.', kind: 'good' },
        route_specific:  { label: 'About a step of the route', hint: 'These articles mention both ends of one step of the route.', kind: 'good' },
        general_context: { label: 'Related background', hint: 'These articles mention one step together with the drug or the disease.', kind: 'mid' },
        weak:            { label: 'Only loosely related', hint: 'These articles came up in the search but do not clearly describe the link.', kind: '' },
        none:            { label: 'Nothing found', hint: '', kind: 'bad' },
    };

    // Minimal, safe Markdown: headings, lists, bold, paragraphs and [PMID:n] links.
    function markdown(text) {
        const inline = (s) => esc(s)
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/\[?PMID:\s?(\d{5,9})\]?/g, (_, p) => `[${pmidLink(p)}]`);
        const out = [];
        let list = null;
        const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
        String(text || '').split('\n').forEach((raw) => {
            const line = raw.trim();
            let m;
            if (!line) { close(); return; }
            if ((m = line.match(/^#{1,6}\s+(.*)$/))) { close(); out.push(`<h3>${inline(m[1])}</h3>`); return; }
            if ((m = line.match(/^[-*]\s+(.*)$/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); return; }
            if ((m = line.match(/^\d+[.)]\s+(.*)$/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); return; }
            close();
            out.push(`<p>${inline(line)}</p>`);
        });
        close();
        return out.join('');
    }

    function tag(text, kind = '', title = '') {
        return `<span class="tag ${kind}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</span>`;
    }

    function list(items) {
        if (!items || !items.length) return '';
        return `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
    }

    function routeName(p) {
        return p.kind === 'primary' ? 'Main route' : `Alternative route ${p.rank - 1}`;
    }

    const SKIP = { generic: 'too general', no_name: 'no usable name', same_name: 'same name at both ends', budget: 'search limit reached' };

    // Three different outcomes: not searched (with its reason), search failed, searched without results.
    function literatureTag(e, labels) {
        const st = e.literature_status || '';
        const lit = e.literature;
        if (st.startsWith('not_searched')) return tag(`Literature not searched (${SKIP[st.split(':')[1]] || st.split(':')[1]})`);
        if (st === 'search_failed') return tag('Search failed: evidence unknown', 'mid');
        if (st === 'no_results') return tag('Searched: no articles', 'bad');
        const n = (lit.supporting_pmids || []).length;
        if (!n) return tag(`${lit.pmids.length} article(s), none names both`, 'mid', labels[lit.category] || '');
        return tag(`${n} article(s) name both${e.support_strength === 'sentence' ? ' (same sentence)' : ''}`, 'good', labels[lit.category] || '');
    }

    const STATUS_KIND = { supported: 'good', weak: 'mid', contradicted: 'bad', no_evidence_found: 'bad',
                          search_failed: 'mid', not_searched: '', safety_warning: 'bad' };
    const KG_TAG = {
        same_direction: ['In reference graph', 'good'], reverse_direction: ['In reference graph, opposite direction', 'mid'],
        other_relation: ['Not in reference graph as such', 'mid'], absent: ['Not in reference graph', 'bad'],
        inferred: ['Relation taken from reference graph', 'mid'], unspecified: ['Relation not specified', 'bad'],
        not_checked: ['Reference graph not checked', ''],
    };
    const SOURCE_NAMES = { literature: 'articles', description: 'entity description', definition: 'structural definition',
                           curated_database: 'curated database' };

    // ── Tab 1: explanation ───────────────────────────────────────────────
    function explanation(r) {
        const n = r.narrative;
        let html = '';
        if (r.query.known_contraindication) {
            html += `<div class="notice safety"><b>${esc(r.query.drug.name)}</b> is recorded as <b>contraindicated</b> in
                <b>${esc(r.query.disease.name)}</b> in the reference knowledge graph.</div>`;
        }
        if (r.query.known_indication) {
            html += `<div class="notice info"><b>${esc(r.query.drug.name)}</b> is already approved for <b>${esc(r.query.disease.name)}</b>.
                This route may help explain how it works; it is not a new use of the drug.</div>`;
        }
        if (r.safety_warnings.length) {
            html += `<div class="notice safety"><b>Safety alerts</b>${list(r.safety_warnings)}</div>`;
        }
        html += markdown(n.markdown);
        html += `<div class="notice quiet">${esc(r.disclaimer)}</div>`;
        const technical = [...n.issues, ...r.warnings];
        if (technical.length) {
            html += `<details><summary>Technical notes (${technical.length})</summary>${list(technical)}</details>`;
        }
        return html;
    }

    // ── Tab 0: overview — the three views of the paper figure, side by side ──
    // One screenshot has to show: the route comparison with the status of every segment,
    // the articles grouped by label, and a panel per entity, with the model scores visible
    // without hovering (hence the score chips).
    function scoreChip(value) {
        if (value === null || value === undefined) return '<span class="chip quiet">no score</span>';
        const colour = Graph.certColor(value);
        return `<span class="chip score" style="--c:${colour}">${Math.round(value * 100)}%<i>${esc(Graph.certWord(value))}</i></span>`;
    }

    function clip(text, n) {
        const t = String(text || '').trim();
        return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
    }

    function overview(r, selectedRank) {
        const labels = r.category_labels;
        const p = r.paths.find((x) => x.rank === selectedRank) || r.paths[0];
        const scoreWord = esc(Graph.scoreLabel);

        // ── Column 1: every route, then the status of every segment of the chosen one ──
        let col1 = `<table class="fig-table"><thead><tr><th>Route</th><th>Model ${scoreWord}</th>
            <th>Supported</th><th>In graph</th></tr></thead><tbody>`;
        r.paths.forEach((x) => {
            col1 += `<tr class="clickable${x.rank === selectedRank ? ' selected' : ''}" data-rank="${x.rank}">
                <td><b>${routeName(x)}</b><div class="chain">${esc(x.names.join(' → '))}</div></td>
                <td>${scoreChip(x.model ? x.model.score : null)}</td>
                <td>${x.evidence.steps_supported}/${x.hops}</td>
                <td>${x.evidence.steps_in_kg}/${x.hops}</td></tr>`;
        });
        col1 += `</tbody></table><p class="hint">Click a route to show it in the diagram.</p>
            <div class="fig-sub">${routeName(p)}: status of every segment</div>`;
        p.edges.forEach((e, i) => {
            const kgTag = KG_TAG[e.kg.status] || [e.kg.status, ''];
            col1 += `<div class="seg">
                <div class="seg-head"><span class="n">${i + 1}</span>${esc(e.source_name)}
                    <span class="rel">${esc(e.semantics.phrase)}</span> ${esc(e.target_name)}
                    ${scoreChip((e.model || {}).score)}</div>
                <div class="seg-tags">${tag(e.status_label, STATUS_KIND[e.status] || '')}${tag(kgTag[0], kgTag[1], e.kg.text)}${literatureTag(e, labels)}</div>
            </div>`;
        });

        // ── Column 2: the articles, grouped by what they mention ──
        let col2 = '';
        if (!r.articles.length) {
            col2 = '<p class="hint">No articles were retrieved.</p>';
        } else {
            ['direct', 'route_specific', 'general_context', 'weak'].forEach((cat) => {
                const group = r.articles.filter((a) => a.category === cat);
                if (!group.length) return;
                col2 += `<div class="fig-group ${PLAIN[cat].kind}" title="${esc(labels[cat] || '')}">
                    <span class="count">${group.length}</span>${esc(PLAIN[cat].label)}</div>`;
                group.slice(0, 2).forEach((a) => {
                    col2 += `<div class="fig-art">
                        <a href="https://pubmed.ncbi.nlm.nih.gov/${esc(a.pmid)}/" target="_blank" rel="noopener">${esc(clip(a.title, 110))}</a>
                        <div class="meta-line">${esc(a.journal)} · ${esc(a.year)} · PMID:${esc(a.pmid)}</div></div>`;
                });
                if (group.length > 2) col2 += `<div class="meta-line more">+ ${group.length - 2} more</div>`;
            });
        }

        // ── Column 3: one panel per entity of the chosen route ──
        let col3 = '';
        p.nodes.forEach((id) => {
            const n = r.nodes[id] || { name: id, type_label: '' };
            const found = (n.resolution || {}).method !== 'unresolved' && n.kg_found !== false;
            const arts = r.articles.filter((a) => a.links.some((l) => l.segment.includes(id))).length;
            const text = n.kg_description || (n.external && n.external.text) || 'No description available.';
            col3 += `<div class="fig-entity">
                <div class="fig-entity-head"><b>${esc(n.name)}</b><span class="meta-line">${esc(n.type_label)}</span></div>
                <p>${esc(clip(text, 150))}</p>
                <div>${tag(found ? 'In reference graph' : 'Not in reference graph', found ? 'good' : 'bad')}${
                    n.is_generic ? tag('Very general concept', 'mid', n.generic_reason || '') : ''}${
                    arts ? tag(`${arts} article(s)`, '') : ''}</div>
            </div>`;
        });

        return `<div class="fig-grid">
            <section class="fig-col"><h4><span class="num">1</span>Routes and the status of each segment</h4>${col1}</section>
            <section class="fig-col"><h4><span class="num">2</span>Articles grouped by what they mention</h4>${col2}</section>
            <section class="fig-col"><h4><span class="num">3</span>Entities of this route</h4>${col3}</section>
        </div>`;
    }

    // ── Tab 2: routes and the evidence for each step ─────────────────────
    function paths(r, selectedRank) {
        const labels = r.category_labels;
        let html = `<h4 style="margin-top:0.3rem">All routes</h4><div class="table-wrap"><table><thead><tr>
            <th>Route</th><th>Steps</th><th>Steps supported</th><th>In reference graph</th><th>Safety alerts</th></tr></thead><tbody>`;
        r.paths.forEach((p) => {
            html += `<tr class="clickable${p.rank === selectedRank ? ' selected' : ''}" data-rank="${p.rank}">
                <td><b>${routeName(p)}</b><br>${esc(p.names.join(' → '))}</td>
                <td>${p.hops}</td><td>${p.evidence.steps_supported} of ${p.hops}</td><td>${p.evidence.steps_in_kg} of ${p.hops}</td>
                <td>${p.safety_warnings.length ? tag(String(p.safety_warnings.length), 'bad') : 'None'}</td></tr>`;
        });
        html += `</tbody></table></div><p class="hint">Click a route to see it in the diagram and below. The main route is the one
            proposed first by the path model; the alternatives are ordered by evidence. A supported step has articles naming
            both ends, an entity description naming the other end, or a relation recorded in a curated database; it is not proof.</p>`;

        const p = r.paths.find((x) => x.rank === selectedRank) || r.paths[0];
        html += `<h4>${routeName(p)}, step by step</h4>`;
        p.edges.forEach((e, i) => {
            const s = e.semantics;
            const lit = e.literature;
            const kgTag = KG_TAG[e.kg.status] || [e.kg.status, ''];
            const sources = (e.support_sources || []).map((x) => SOURCE_NAMES[x] || x).join(', ');
            html += `<div class="step">
                <div class="head">${i + 1}. ${esc(e.source_name)} <span class="rel">${esc(s.phrase)}</span> ${esc(e.target_name)}</div>
                ${tag(e.status_label, STATUS_KIND[e.status] || '')}${tag(kgTag[0], kgTag[1], e.kg.text)}${literatureTag(e, labels)}${s.is_safety ? tag('Safety alert', 'bad') : ''}${s.is_weak && !s.is_safety ? tag('General link', 'mid') : ''}
                <div class="note">${esc(s.note)}${sources ? ` Supported by: ${esc(sources)}.` : ''}</div>
                ${e.kg.status === 'other_relation' ? `<div class="note">Connected in the reference graph by: ${esc(e.kg.other_relations.join(', '))} (context only, it does not confirm this step).</div>` : ''}
                ${lit && lit.pmids.length ? `<div class="refs">${lit.pmids.map(pmidLink).join(' · ')}</div>` : ''}
                ${lit && lit.contradicting_pmids && lit.contradicting_pmids.length ? `<div class="note">Articles stating the link does not hold: ${lit.contradicting_pmids.map(pmidLink).join(' · ')}</div>` : ''}
            </div>`;
        });
        if (p.limitations.length) html += `<h4>Things to keep in mind</h4>${list(p.limitations)}`;
        if (p.gaps.length) html += `<h4>What is missing</h4>${list(p.gaps)}`;
        if (p.safety_warnings.length) html += `<div class="notice safety"><b>Safety alerts</b>${list(p.safety_warnings)}</div>`;
        return html;
    }

    // ── Tab 3: literature, grouped by how it relates to the question ─────
    function literature(r) {
        const labels = r.category_labels;
        if (!r.articles.length) return '<p>No articles were found. That does not mean the idea is wrong; it may simply not have been studied.</p>';
        let html = `<p class="hint" style="margin-top:0.3rem">Articles are grouped by what they mention. Mentioning two things does not prove they are linked,
            and the quality of each study has not been checked.</p>`;
        ['direct', 'route_specific', 'general_context', 'weak'].forEach((cat) => {
            const group = r.articles.filter((a) => a.category === cat);
            if (!group.length) return;
            html += `<section class="lit-group"><h4 title="${esc(labels[cat] || '')}">${esc(PLAIN[cat].label)} (${group.length})</h4>
                <p class="hint">${esc(PLAIN[cat].hint)}</p>`;
            group.forEach((a) => {
                const segments = [...new Set(a.links.map((l) => l.segment.map((id) => (r.nodes[id] || {}).name || id).join(' – ')))];
                const sentence = a.links.flatMap((l) => l.key_sentences)[0];
                const study = a.study_type && !a.study_type.startsWith('not determined') ? ` · ${esc(a.study_type)}` : '';
                html += `<div class="article">
                    <a class="t" href="https://pubmed.ncbi.nlm.nih.gov/${esc(a.pmid)}/" target="_blank" rel="noopener">${esc(a.title)}</a>
                    <div class="meta-line">${esc(a.journal)} · ${esc(a.year)}${study} · found for ${esc(segments.join('; '))}</div>
                    ${a.mentions_safety_concern ? tag('Mentions a safety concern', 'bad') : ''}${a.contradicting ? tag('States the link does not hold', 'bad') : ''}
                    ${sentence ? `<blockquote>${esc(sentence)}</blockquote>` : ''}
                </div>`;
            });
            html += '</section>';
        });
        return html;
    }

    // ── Tab 4: traceability (for technical review) ───────────────────────
    function trace(r) {
        const pv = r.provenance;
        const gen = r.generator || {};
        const ir = r.input_report || {};
        const nodes = Object.values(r.nodes || {});
        const resCount = {};
        nodes.forEach((n) => { const m = (n.resolution || {}).method || 'not_checked'; resCount[m] = (resCount[m] || 0) + 1; });
        const unresolved = nodes.filter((n) => ['unresolved', 'ambiguous'].includes((n.resolution || {}).method));
        const list2 = (xs) => (xs || []).map((x) => (typeof x === 'object' ? x.generator_rank : x)).join(', ');
        let html = `<ul>
            <li>Path model: ${esc(gen.label || '')}</li>
            <li>Routes received from the path model: ${ir.received ?? '-'}; kept: ${r.paths.length}${
                ir.reversed && ir.reversed.length ? `; given reversed (disease → drug) and turned: ${list2(ir.reversed)}` : ''}${
                ir.duplicates && ir.duplicates.length ? `; duplicates removed: ${list2(ir.duplicates)}` : ''}${
                ir.redundant && ir.redundant.length ? `; redundant or extra alternatives removed: ${ir.redundant.length}` : ''}${
                ir.discarded && ir.discarded.length ? `; discarded (do not join the drug and the disease): ${list2(ir.discarded)}` : ''}${
                ir.with_cycles && ir.with_cycles.length ? `; with a repeated entity: ${list2(ir.with_cycles)}` : ''}</li>
            <li>Entity resolution: ${Object.entries(resCount).map(([k, v]) => `${esc(k)} ${v}`).join(' · ')}</li>
            <li>Order of the routes: ${esc(r.ranking_policy || '')}</li>
            <li>Knowledge graph: ${esc(pv.memgraph)}</li>
            <li>Evidence tools: ${esc(pv.evidence_tools)} (PubMed, UniProtKB, NCBI Gene, EBI OLS)</li>
            <li>PubMed queries: ${pv.pubmed_queries} of ${pv.pubmed_budget} allowed${pv.pubmed_min_year ? ` · from ${pv.pubmed_min_year}` : ''}${
                pv.pubmed_cutoff_date ? ` · cut-off ${esc(pv.pubmed_cutoff_date)}` : ''} · consulted ${esc(pv.query_date)}</li>
            <li>Excluded articles (retracted): ${(r.excluded_articles || []).length}</li>
            <li>Explanation: ${esc(pv.llm)} · prompt ${esc(pv.prompt_version)} (${esc((pv.prompt_sha256 || '').slice(0, 12))}) · seed ${pv.seed}</li>
            <li>Time: ${Object.entries(r.timings || {}).map(([k, v]) => `${esc(k.replace(/_s$/, ''))} ${v} s`).join(' · ')}</li></ul>`;
        if (unresolved.length) {
            html += `<h4>Entities not found in the reference graph</h4><ul>${unresolved.map((n) =>
                `<li>${esc(n.resolution.input)}: ${esc(n.resolution.note || n.resolution.method)}</li>`).join('')}</ul>`;
        }
        html += `<h4>Literature searches</h4><div class="table-wrap"><table><thead><tr><th>Kind</th><th>Status</th><th>Query</th></tr></thead><tbody>
            ${(r.search_log || []).map((x) => `<tr><td>${esc(x.kind)}</td><td>${esc(x.status)}${x.reason ? ` (${esc(x.reason)})` : ''}</td><td>${esc(x.query)}</td></tr>`).join('')}
            </tbody></table></div>`;
        html += `<h4>Context sent to the LLM</h4><p class="hint">The LLM only sees this text. It does not search, score paths or add evidence.
            Model scores are never included.</p><pre>${esc(r.context_sent_to_llm)}</pre>`;
        return html;
    }

    return { overview, explanation, paths, literature, trace, markdown, pmidLink };
})();
