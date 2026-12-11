/* ==========================================================================
   inspector.js — right-hand inspector panel, summary and header stats
   Depends on: ArchState (state.js), ArchCanvas (canvas.js)
   ========================================================================== */
(function (global) {
  "use strict";

  const A = global.ArchState;
  const S = A.state;

  const inspectorEl = document.getElementById("inspector");
  const summaryEl = document.getElementById("summary");
  const statNodes = document.getElementById("statNodes");
  const statEdges = document.getElementById("statEdges");
  const statLatency = document.getElementById("statLatency");

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function optionList(list, current) {
    return list.map(function (item) {
      return '<option value="' + esc(item) + '"' + (item === current ? " selected" : "") + ">" + esc(item) + "</option>";
    }).join("");
  }

  /* ---------- stats & summary ---------- */
  function renderStats() {
    statNodes.textContent = S.nodes.length;
    statEdges.textContent = S.edges.length;
    statLatency.textContent = Math.round(A.estimateLatency()) + " ms";
  }

  function renderSummary() {
    const counts = {};
    S.nodes.forEach(function (n) {
      const key = n.status || "Planned";
      counts[key] = (counts[key] || 0) + 1;
    });
    const statusLines = Object.keys(counts).map(function (k) {
      return "<div>" + esc(k) + ": <b>" + counts[k] + "</b></div>";
    }).join("") || "<div>No nodes yet.</div>";

    const protocols = {};
    S.edges.forEach(function (e) {
      const p = e.protocol || "REST";
      protocols[p] = (protocols[p] || 0) + 1;
    });
    const protoLines = Object.keys(protocols).map(function (p) {
      return "<div>" + esc(p) + ": <b>" + protocols[p] + "</b></div>";
    }).join("") || "<div>No connections yet.</div>";

    summaryEl.innerHTML =
      "<div>Critical path: <b>" + Math.round(A.estimateLatency()) + " ms</b></div>" +
      "<div style='margin-top:8px'>Status</div>" + statusLines +
      "<div style='margin-top:8px'>Protocols</div>" + protoLines;
  }

  /* ---------- inspector forms ---------- */
  function renderEmpty() {
    inspectorEl.innerHTML =
      '<div class="inspector-empty">' +
      "<p>Select a node or connection to edit its details, tech stack, latency and notes.</p>" +
      '<div class="summary-card"><div class="panel-title small">Architecture Summary</div>' +
      '<div id="summary" class="summary"></div></div></div>';
    global.ArchInspector.refreshSummaryRef();
    renderSummary();
  }

  function renderNodeForm(node) {
    inspectorEl.innerHTML =
      '<div class="inspector-head"><span class="kind-chip">' + esc(node.kind) + "</span>" +
      '<span class="mono">' + esc(node.id.slice(-6)) + "</span></div>" +
      '<div class="field"><label for="f-title">Title</label>' +
      '<input id="f-title" value="' + esc(node.title) + '" /></div>' +
      '<div class="field"><label for="f-tech">Tech stack</label>' +
      '<input id="f-tech" placeholder="e.g. PostgreSQL 16" value="' + esc(node.tech) + '" /></div>' +
      '<div class="field"><label for="f-sub">Subtitle</label>' +
      '<input id="f-sub" value="' + esc(node.subtitle) + '" /></div>' +
      '<div class="field-row">' +
      '<div class="field"><label for="f-latency">Latency (ms)</label>' +
      '<input id="f-latency" type="number" min="0" value="' + esc(node.latency) + '" /></div>' +
      '<div class="field"><label for="f-status">Status</label>' +
      '<select id="f-status">' + optionList(A.STATUSES, node.status) + "</select></div>" +
      "</div>" +
      '<div class="field"><label for="f-notes">Architecture notes</label>' +
      '<textarea id="f-notes" placeholder="Scaling, failover, SLA…">' + esc(node.notes) + "</textarea></div>" +
      '<div class="inspector-actions">' +
      '<button class="btn ghost" id="f-dup">Duplicate</button>' +
      '<button class="btn danger" id="f-del">Delete</button></div>';

    bindNodeForm(node.id);
  }

  function renderEdgeForm(edge) {
    const from = A.getNode(edge.from);
    const to = A.getNode(edge.to);
    inspectorEl.innerHTML =
      '<div class="inspector-head"><span class="kind-chip">' + esc(edge.style === "async" ? "async" : "sync") + "</span>" +
      '<span class="mono">' + esc((from ? from.title : "?") + " → " + (to ? to.title : "?")) + "</span></div>" +
      '<div class="field"><label for="f-label">Label</label>' +
      '<input id="f-label" value="' + esc(edge.label) + '" /></div>' +
      '<div class="field-row">' +
      '<div class="field"><label for="f-proto">Protocol</label>' +
      '<select id="f-proto">' + optionList(A.PROTOCOLS, edge.protocol) + "</select></div>" +
      '<div class="field"><label for="f-estyle">Line style</label>' +
      '<select id="f-estyle">' +
      '<option value="sync"' + (edge.style !== "async" ? " selected" : "") + ">Solid · sync</option>" +
      '<option value="async"' + (edge.style === "async" ? " selected" : "") + ">Dashed · async</option>" +
      "</select></div></div>" +
      '<div class="field"><label for="f-elat">Latency (ms)</label>' +
      '<input id="f-elat" type="number" min="0" value="' + esc(edge.latency) + '" /></div>' +
      '<div class="inspector-actions">' +
      '<button class="btn danger" id="f-del">Delete connection</button></div>';

    bindEdgeForm(edge.id);
  }

  /* Live editing: update the model on input, commit once per edit burst */
  function bindField(id, handler) {
    const input = document.getElementById(id);
    if (!input) return;
    const evt = input.tagName === "SELECT" ? "change" : "input";
    input.addEventListener(evt, function () { handler(input.value); });
  }

  function bindNodeForm(nodeId) {
    const node = A.getNode(nodeId);
    if (!node) return;
    const update = function (key, value, skipRender) {
      node[key] = value;
      A.commit();
      if (!skipRender) global.ArchCanvas.render();
      renderStats();
      renderSummary();
    };
    bindField("f-title", function (v) { update("title", v, true); });
    bindField("f-tech", function (v) { update("tech", v, true); });
    bindField("f-sub", function (v) { update("subtitle", v, true); });
    bindField("f-latency", function (v) { update("latency", Math.max(0, Number(v) || 0), true); });
    bindField("f-status", function (v) { update("status", v); });
    bindField("f-notes", function (v) { update("notes", v, true); });

    const dup = document.getElementById("f-dup");
    if (dup) dup.addEventListener("click", function () {
      A.duplicateSelection();
      global.ArchApp.toast("Node duplicated.");
    });
    const del = document.getElementById("f-del");
    if (del) del.addEventListener("click", function () {
      A.removeSelection();
      global.ArchApp.toast("Node deleted.");
    });
  }

  function bindEdgeForm(edgeId) {
    const edge = A.getNode && A.getEdge(edgeId);
    if (!edge) return;
    bindField("f-label", function (v) { edge.label = v; A.commit(); global.ArchCanvas.render(); });
    bindField("f-proto", function (v) { edge.protocol = v; A.commit(); global.ArchCanvas.render(); });
    bindField("f-estyle", function (v) { edge.style = v; A.commit(); global.ArchCanvas.render(); });
    bindField("f-elat", function (v) {
      edge.latency = Math.max(0, Number(v) || 0);
      A.commit();
      global.ArchCanvas.render();
      renderStats();
    });
    const del = document.getElementById("f-del");
    if (del) del.addEventListener("click", function () {
      A.removeSelection();
      global.ArchApp.toast("Connection deleted.");
    });
  }

  /* ---------- refresh on selection/model change ---------- */
  function refresh() {
    renderStats();
    const selNodes = S.selection.nodes;
    const selEdges = S.selection.edges;

    if (selNodes.length === 1 && A.getNode(selNodes[0])) {
      renderNodeForm(A.getNode(selNodes[0]));
    } else if (selEdges.length === 1 && A.getEdge(selEdges[0])) {
      renderEdgeForm(A.getEdge(selEdges[0]));
    } else if (selNodes.length > 1) {
      inspectorEl.innerHTML =
        '<div class="inspector-empty"><p>' + selNodes.length + " nodes selected. Press Delete to remove them or Ctrl+D to duplicate.</p></div>";
    } else {
      renderEmpty();
    }
  }

  global.ArchInspector = {
    refresh: refresh,
    renderStats: renderStats,
    renderSummary: renderSummary,
    refreshSummaryRef: function () {
      // re-bind the summary element after the inspector DOM is rebuilt
      const fresh = document.getElementById("summary");
      if (fresh) fresh.id = "summary";
    }
  };

  // Keep the summary in sync and refresh the inspector whenever the canvas redraws
  global.ArchCanvas.setSelectionListener(function () {
    refresh();
  });

  A.on(function (type) {
    if (type === "change") renderStats();
  });
})(window);