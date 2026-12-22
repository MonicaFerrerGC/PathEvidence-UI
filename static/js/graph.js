// graph.js — draws one route with vis-network.
// Edge colour and width show the path model's score of each step, when the model gives one
// (BNN: certainty). Generators without per-step scores (GNN, files) draw neutral edges.
// Point at a step or a circle to see more; click a circle to open its description.

const Graph = (() => {
    const NODE_COLORS = {
        drug:            { background: '#dbe8ff', border: '#1d5fd1' },
        disorder:        { background: '#fde2e0', border: '#c0392b' },
        gene:            { background: '#dcf3e6', border: '#1e7b45' },
        protein:         { background: '#fdebd3', border: '#c46a00' },
        go:              { background: '#ece3fb', border: '#6b3fc4' },
        phenotype:       { background: '#fbf1cc', border: '#9a7a00' },
        pathway:         { background: '#d8f1f6', border: '#127a8f' },
        side_effect:     { background: '#fbe1ee', border: '#b0306f' },
        tissue:          { background: '#ececec', border: '#6b6b6b' },
        signature:       { background: '#e8f1d8', border: '#5b7f22' },
        genomic_variant: { background: '#efe4fb', border: '#8a52c9' },
        other:           { background: '#e6eef3', border: '#4f6b80' },
    };
    let network = null;

    function lerp(a, b, t) {
        const p = (h, i) => parseInt(h.slice(i, i + 2), 16);
        const mix = (i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, '0');
        return `#${mix(1)}${mix(3)}${mix(5)}`;
    }

    // certainty in [0,1] -> red / amber / green
    function certColor(c) {
        return c < 0.5 ? lerp('#d64545', '#e0a106', c / 0.5) : lerp('#e0a106', '#2f9e5b', (c - 0.5) / 0.5);
    }

    const NEUTRAL = '#7a8794';

    function edgeScore(e) {
        const s = e.model ? e.model.score : null;
        return (s === null || s === undefined) ? null : s;
    }

    function certWord(c) {
        return c >= 0.8 ? 'high' : (c >= 0.5 ? 'medium' : 'low');
    }

    function esc(text) {
        return String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    }

    function legendHtml(types) {
        return types.map((t) => {
            const c = NODE_COLORS[t.type] || NODE_COLORS.other;
            return `<span><span class="dot" style="background:${c.background};border-color:${c.border}"></span>${esc(t.label)}</span>`;
        }).join('');
    }

    // Place the hover card next to the mouse, keeping it inside the window.
    function placeTooltip(tooltip, ev) {
        const src = ev && ev.srcEvent ? ev.srcEvent : ev;
        const mx = src?.clientX ?? ev?.center?.x ?? 0;
        const my = src?.clientY ?? ev?.center?.y ?? 0;
        const w = tooltip.offsetWidth || 280;
        const h = tooltip.offsetHeight || 80;
        let x = mx + 16;
        let y = my + 16;
        if (x + w > window.innerWidth - 8) x = mx - w - 16;
        if (y + h > window.innerHeight - 8) y = my - h - 16;
        tooltip.style.left = `${Math.max(8, x)}px`;
        tooltip.style.top = `${Math.max(8, y)}px`;
    }

    // path: stage C route; nodes: id -> {name, type, type_label}; evidence: optional assessed route (stage D)
    function render(container, tooltip, path, nodes, onNodeClick, evidence) {
        const assessedEdges = evidence ? evidence.edges : null;
        const visNodes = new vis.DataSet(path.nodes.map((id, i) => {
            const n = nodes[id] || { name: id, type: 'other', type_label: 'Other' };
            const c = NODE_COLORS[n.type] || NODE_COLORS.other;
            return {
                id, level: i, label: wrap(n.name),
                color: { ...c, highlight: c, hover: c },
                // dashed border: not found (or ambiguous) in the reference knowledge graph
                shapeProperties: { borderDashes: ['unresolved', 'ambiguous'].includes((n.resolution || {}).method) ? [4, 4] : false },
                _info: n,
            };
        }));
        const visEdges = new vis.DataSet(path.edges.map((e, i) => {
            const score = edgeScore(e);
            const col = score === null ? NEUTRAL : certColor(score);
            const unknownRelation = e.relation_origin === 'unspecified';
            return {
                // The model score is written on the edge, so the figure does not need a hover.
                id: i, from: e.from, to: e.to,
                label: (e.phrase || e.relation) + (score === null ? '' : `  ·  ${Math.round(score * 100)}%`),
                arrows: unknownRelation ? '' : (e.direction === 1 ? 'to' : 'from'),
                dashes: ['absent', 'unspecified', 'other_relation'].includes(e.kg && e.kg.status),
                width: score === null ? 3 : 2 + score * 5,
                color: { color: col, highlight: col, hover: col },
                font: { align: 'top', color: '#3d4a5a', strokeWidth: 5, strokeColor: '#f6f8fb',
                        size: 12, face: 'Inter', vadjust: -5 },
                _edge: e, _assessed: assessedEdges ? assessedEdges[i] : null,
            };
        }));
        const options = {
            layout: { hierarchical: { direction: 'LR', levelSeparation: 230, nodeSpacing: 110 } },
            physics: false,
            nodes: {
                shape: 'dot', size: 17, borderWidth: 3,
                font: { color: '#0f1720', size: 13, face: 'Inter' },
            },
            edges: { smooth: { type: 'curvedCW', roundness: 0.08 } },
            interaction: { hover: true, zoomView: true, dragView: true },
        };
        if (network) network.destroy();
        network = new vis.Network(container, { nodes: visNodes, edges: visEdges }, options);
        network.once('afterDrawing', () => network.fit({ animation: false }));

        const show = (html, ev) => {
            tooltip.innerHTML = html;
            tooltip.hidden = false;
            placeTooltip(tooltip, ev);
        };

        network.on('hoverEdge', (p) => {
            const edge = visEdges.get(p.edge);
            const e = edge._edge;
            const a = edge._assessed;
            const from = (nodes[e.from] || {}).name || e.from;
            const to = (nodes[e.to] || {}).name || e.to;
            const score = edgeScore(e);
            let html = `<div class="tt-title">${esc(from)} → ${esc(to)}</div>`;
            if (score !== null) {
                html += `<div>Model ${esc(Graph.scoreLabel)}: <b style="color:${certColor(score)}">${certWord(score)}</b> (${Math.round(score * 100)}%)</div>`;
            }
            if (e.kg) html += `<div>Reference graph: <b>${esc(e.kg.text)}</b></div>`;
            if (a) {
                const lit = a.literature;
                const litText = !lit ? 'not searched' : (lit.pmids.length ? `${lit.pmids.length} article(s) found` : 'no articles found');
                html += `<div>Literature: <b>${litText}</b></div>`;
                if (a.semantics && a.semantics.note) html += `<div class="hint">${esc(a.semantics.note)}</div>`;
            }
            show(html, p.event);
        });
        network.on('hoverNode', (p) => {
            const n = visNodes.get(p.node)._info;
            const res = n.resolution || {};
            const flag = res.method === 'unresolved' ? '<div class="hint">Not found in the reference knowledge graph</div>'
                : (res.method === 'ambiguous' ? '<div class="hint">Name matches several entities in the reference graph</div>' : '');
            show(`<div class="tt-title">${esc(n.name)}</div><div>${esc(n.type_label)}</div>${flag}<div class="hint">Click to read more</div>`, p.event);
        });
        network.on('blurEdge', () => { tooltip.hidden = true; });
        network.on('blurNode', () => { tooltip.hidden = true; });
        network.on('dragStart', () => { tooltip.hidden = true; });
        network.on('click', (p) => { if (p.nodes.length) onNodeClick(p.nodes[0]); });
        container.onmousemove = (ev) => { if (!tooltip.hidden) placeTooltip(tooltip, ev); };
        container.onmouseleave = () => { tooltip.hidden = true; };
    }

    // Remove the current diagram (used when a new search starts).
    function clear(container, tooltip) {
        if (network) { network.destroy(); network = null; }
        container.innerHTML = '';
        container.onmousemove = null;
        container.onmouseleave = null;
        if (tooltip) tooltip.hidden = true;
    }

    function wrap(text, width = 22) {
        const words = String(text).split(' ');
        const lines = [''];
        words.forEach((w) => {
            if ((lines[lines.length - 1] + ' ' + w).trim().length > width && lines[lines.length - 1]) lines.push('');
            lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + w).trim();
        });
        return lines.slice(0, 3).join('\n');
    }

    return { render, clear, certColor, certWord, legendHtml, esc, edgeScore, scoreLabel: 'certainty' };
})();
