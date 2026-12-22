// app.js — page logic: query form, background jobs, route selection, node drawer, report tabs.
// All API URLs are relative ("api/..."), so the page works behind a reverse proxy.

document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    const esc = Graph.esc;
    const state = { stageC: null, report: null, rank: 1, generator: null };

    // The path generator (BNN, GNN, file...) is chosen on the server; the page adapts its labels.
    function applyGenerator(gen) {
        if (!gen) return;
        state.generator = gen;
        Graph.scoreLabel = gen.score_label || 'score';
        $('scoreTitle').textContent = `Model ${Graph.scoreLabel} for this route`;
        $('scoreHint').textContent = gen.score_hint || '';
        $('legendBar').hidden = !gen.has_edge_scores;
        $('generatorName').textContent = `Routes proposed by: ${gen.label}`;
    }
    fetch('api/status').then((r) => r.json()).then((st) => applyGenerator(st.generator)).catch(() => {});

    // ── Helpers ───────────────────────────────────────────────────────────
    async function api(url, body) {
        const options = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
        const response = await fetch(url, options);
        const data = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        if (!response.ok || data.ok === false) throw new Error(data.error || `HTTP ${response.status}`);
        return data;
    }

    // Start a background job and poll it until it finishes, showing its progress.
    async function runJob(url, body, progressEl) {
        progressEl.innerHTML = '';
        progressEl.hidden = false;
        const { job_id } = await api(url, body);
        while (true) {
            await new Promise((r) => setTimeout(r, 1500));
            const job = await api(`api/jobs/${job_id}`);
            progressEl.innerHTML = job.progress.map((p) => `<li>${esc(p.message)} <span class="hint">(${Math.round(p.t)} s)</span></li>`).join('');
            if (job.status === 'done') return job.result;
            if (job.status === 'error') throw new Error(job.error);
        }
    }

    function showError(message) {
        $('errorBox').textContent = message;
        $('errorBox').hidden = !message;
    }

    // ── Search boxes (drug / disease by name or ID) ───────────────────────
    function attachSearch(inputId, listId, kind) {
        let timer = null;
        $(inputId).addEventListener('input', () => {
            clearTimeout(timer);
            const q = $(inputId).value.trim();
            if (q.length < 2 || q.includes('.')) return;
            timer = setTimeout(async () => {
                const hits = await fetch(`api/search?kind=${kind}&q=${encodeURIComponent(q)}`).then((r) => r.json()).catch(() => []);
                $(listId).innerHTML = hits.map((h) => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join('');
            }, 250);
        });
    }
    attachSearch('drug', 'drugOptions', 'drug');
    attachSearch('disease', 'diseaseOptions', 'disease');

    // ── Stage C: find routes ──────────────────────────────────────────────
    $('queryForm').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        showError('');
        $('findBtn').disabled = true;
        ['report', 'explainBar', 'explainProgress', 'certaintyCard', 'pathsCard', 'legend', 'drawer'].forEach((id) => { $(id).hidden = true; });
        // Clear the previous diagram while the new search runs.
        Graph.clear($('network'), $('tooltip'));
        $('graphCaption').textContent = '';
        $('emptyState').hidden = false;
        state.stageC = null;
        state.report = null;
        try {
            state.stageC = await runJob('api/predict', { drug: $('drug').value.trim(), disease: $('disease').value.trim() }, $('pathProgress'));
            $('pathProgress').hidden = true;
            applyGenerator(state.stageC.generator);
            state.rank = 1;
            renderPathList();
            selectPath(1);
            $('explainBar').hidden = false;
        } catch (err) {
            showError(err.message);
        } finally {
            $('findBtn').disabled = false;
        }
    });

    function renderPathList() {
        const { paths, nodes } = state.stageC;
        $('pathList').innerHTML = paths.map((p) => `
            <div class="path-item" data-rank="${p.rank}">
                <div class="title">${p.kind === 'primary' ? 'Main route' : `Alternative route ${p.rank - 1}`}</div>
                <div class="chain">${p.nodes.map((n) => esc(nodes[n].name)).join(' → ')}</div>
                <div class="meta">${p.hops} steps${p.model && p.model.score !== null && p.model.score !== undefined
                    ? ` · model ${esc(Graph.scoreLabel)} ${Math.round(p.model.score * 100)}% (${Graph.certWord(p.model.score)})` : ''}${p.reversed ? ' · given reversed' : ''}</div>
            </div>`).join('');
        $('pathList').querySelectorAll('.path-item').forEach((el) => el.addEventListener('click', () => selectPath(Number(el.dataset.rank))));
        const types = [...new Map(Object.values(nodes).map((n) => [n.type, { type: n.type, label: n.type_label }])).values()];
        $('legendNodes').innerHTML = Graph.legendHtml(types);
        $('pathsCard').hidden = false;
        $('legend').hidden = false;
    }

    function selectPath(rank) {
        state.rank = rank;
        const path = state.stageC.paths.find((p) => p.rank === rank);
        const assessed = state.report ? state.report.paths.find((p) => p.rank === rank) : null;
        $('emptyState').hidden = true;
        Graph.render($('network'), $('tooltip'), path, state.stageC.nodes, openNode, assessed);
        $('pathList').querySelectorAll('.path-item').forEach((el) => el.classList.toggle('active', Number(el.dataset.rank) === rank));
        const label = rank === 1 ? 'main route' : `alternative route ${rank - 1}`;
        $('graphCaption').textContent = `${state.stageC.drug.name} → ${state.stageC.disease.name} · ${label}`;
        updateRing(path.model ? path.model.score : null);
        if (state.report) {
            $('tabOverview').innerHTML = Report.overview(state.report, rank);
            $('tabPaths').innerHTML = Report.paths(state.report, rank);
            bindPathTable();
        }
    }

    // Clicking a row of the route table selects that route.
    function bindPathTable() {
        ['tabOverview', 'tabPaths'].forEach((id) => $(id).querySelectorAll('tr[data-rank]').forEach((row) =>
            row.addEventListener('click', () => selectPath(Number(row.dataset.rank)))));
    }

    function updateRing(value) {
        if (value === null || value === undefined) { $('certaintyCard').hidden = true; return; }
        const circumference = 2 * Math.PI * 34;
        const color = Graph.certColor(value);
        $('ringFill').style.strokeDasharray = `${value * circumference} ${circumference}`;
        $('ringFill').style.stroke = color;
        $('ringValue').textContent = `${Math.round(value * 100)}%`;
        $('ringValue').style.color = color;
        $('certaintyCard').hidden = false;
    }

    // ── Stages D + E: explanation ─────────────────────────────────────────
    $('explainBtn').addEventListener('click', async () => {
        $('explainBtn').disabled = true;
        $('report').hidden = true;
        showError('');
        try {
            state.report = await runJob('api/explain', { query_id: state.stageC.query_id }, $('explainProgress'));
            Object.assign(state.stageC.nodes, state.report.nodes);
            renderPathList();
            $('tabOverview').innerHTML = Report.overview(state.report, state.rank);
            $('tabExplanation').innerHTML = Report.explanation(state.report);
            $('tabLiterature').innerHTML = Report.literature(state.report);
            $('tabTrace').innerHTML = Report.trace(state.report);
            selectPath(state.rank);
            $('report').hidden = false;
            $('explainProgress').hidden = true;
        } catch (err) {
            showError(err.message);
        } finally {
            $('explainBtn').disabled = false;
        }
    });

    $('tabs').addEventListener('click', (ev) => {
        const button = ev.target.closest('button');
        if (!button) return;
        $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === button));
        document.querySelectorAll('.tab').forEach((t) => { t.hidden = t.id !== button.dataset.tab; });
    });

    // ── Node drawer (click on a node) ─────────────────────────────────────
    async function openNode(nodeId) {
        const base = state.stageC.nodes[nodeId] || { name: nodeId, type_label: '' };
        $('drawerBody').innerHTML = `<h2>${esc(base.name)}</h2><p class="meta-line">${esc(base.type_label)}</p><p class="hint">Loading…</p>`;
        $('drawer').hidden = false;
        $('tooltip').hidden = true;
        try {
            const { node } = await api(`api/node/${encodeURIComponent(nodeId)}`);
            $('drawerBody').innerHTML = nodeHtml(node);
        } catch (err) {
            $('drawerBody').innerHTML += `<div class="error-box">${esc(err.message)}</div>`;
        }
    }

    function nodeHtml(n) {
        const ext = n.external;
        let html = `<h2>${esc(n.name)}</h2><p class="meta-line">${esc(n.type_label)}${n.symbol && n.symbol !== n.name ? ` · ${esc(n.symbol)}` : ''}</p>`;
        const res = n.resolution || {};
        if (res.method === 'unresolved') {
            html += `<div class="notice">Not found in the reference knowledge graph (given as “${esc(res.input)}”).</div>`;
        } else if (res.method === 'ambiguous') {
            html += `<div class="notice">The name “${esc(res.input)}” matches several entities in the reference knowledge graph
                (${(res.candidates || []).map(esc).join(', ')}); none was chosen.</div>`;
        } else if (['normalized', 'xref', 'name'].includes(res.method) && res.input !== n.id) {
            html += `<p class="meta-line">Given by the path model as “${esc(res.input)}” and found ${
                { normalized: 'after normalising the identifier', xref: 'through a cross-reference', name: 'by its exact name' }[res.method]}.</p>`;
        }
        if (n.is_generic) html += `<div class="notice">This is a very general concept linked to many things, so it says little about a specific mechanism.</div>`;
        const description = n.kg_description || (ext && ext.text) || '';
        html += `<h4>What it is</h4><p>${esc(description || 'No description is available.')}</p>`;
        if (n.kg_description && n.kg_description_source) html += `<p class="meta-line">Source: ${esc(n.kg_description_source)}</p>`;
        if (ext && ext.text && n.kg_description) {
            html += `<h4>Latest reference description</h4><p>${esc(ext.text)}</p>`;
        }
        if (ext) {
            html += `<p class="meta-line">Source: ${esc(ext.source)}${ext.url ? ` · <a href="${esc(ext.url)}" target="_blank" rel="noopener">open</a>` : ''}</p>`;
        }
        if (n.synonyms && n.synonyms.length) html += `<h4>Also known as</h4><p>${n.synonyms.map(esc).join(', ')}</p>`;
        if (state.report) {
            const arts = state.report.articles.filter((a) => a.links.some((l) => l.segment.includes(n.id)));
            if (arts.length) {
                html += `<h4>Articles that mention it</h4><ul>${arts.slice(0, 8).map((a) =>
                    `<li><a href="https://pubmed.ncbi.nlm.nih.gov/${esc(a.pmid)}/" target="_blank" rel="noopener">${esc(a.title)}</a> (${esc(a.year)})</li>`).join('')}</ul>`;
            }
        }
        html += `<p class="meta-line">Identifier: ${esc(n.id)}</p>`;
        return html;
    }

    $('drawerClose').addEventListener('click', () => { $('drawer').hidden = true; });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') $('drawer').hidden = true; });
});
