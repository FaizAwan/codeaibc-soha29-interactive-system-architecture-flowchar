/* ==========================================================================
   canvas.js — SVG rendering, pan/zoom, dragging, connections, simulation
   Depends on: ArchState (state.js)
   ========================================================================== */
(function (global) {
  "use strict";

  const A = global.ArchState;
  const S = A.state;
  const NS = "http://www.w3.org/2000/svg";
  const SNAP = 24;

  const svg = document.getElementById("canvas");
  const wrap = document.getElementById("canvasWrap");
  const viewport = document.getElementById("viewport");
  const edgeLayer = document.getElementById("edgeLayer");
  const nodeLayer = document.getElementById("nodeLayer");
  const pendingLayer = document.getElementById("pendingLayer");
  const emptyHint = document.getElementById("emptyHint");
  const zoomReadout = document.getElementById("zoomReadout");

  let spaceDown = false;
  let simulating = false;
  let simTimer = null;
  let activeNodes = new Set();
  let activeEdges = new Set();
  let drag = null;            // current pointer interaction
  let onSelectionChange = function () {};

  /* ---------- helpers ---------- */
  function el(tag, attrs, parent) {
    const node = document.createElementNS(NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function clientToWorld(clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    const v = S.view;
    return {
      x: (clientX - rect.left - v.x) / v.zoom,
      y: (clientY - rect.top - v.y) / v.zoom
    };
  }

  function snapValue(v) {
    return S.snap ? Math.round(v / SNAP) * SNAP : v;
  }

  function bezierPath(p1, p2) {
    const dx = Math.max(60, Math.abs(p2.x - p1.x) * 0.5);
    return "M" + p1.x + "," + p1.y +
      " C" + (p1.x + dx) + "," + p1.y +
      " " + (p2.x - dx) + "," + p2.y +
      " " + p2.x + "," + p2.y;
  }

  function bezierMidpoint(p1, p2) {
    return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  }

  /* ---------- transform ---------- */
  function applyView() {
    const v = S.view;
    viewport.setAttribute("transform", "translate(" + v.x + "," + v.y + ") scale(" + v.zoom + ")");
    zoomReadout.textContent = Math.round(v.zoom * 100) + "%";
    const grid = svg.querySelector("#dotGrid");
    if (grid) {
      const size = 24 * v.zoom;
      grid.setAttribute("width", size);
      grid.setAttribute("height", size);
      grid.setAttribute("x", v.x);
      grid.setAttribute("y", v.y);
    }
  }

  function zoomAt(factor, cx, cy) {
    const v = S.view;
    const newZoom = Math.min(2.5, Math.max(0.25, v.zoom * factor));
    const rect = svg.getBoundingClientRect();
    const px = cx == null ? rect.width / 2 : cx - rect.left;
    const py = cy == null ? rect.height / 2 : cy - rect.top;
    const wx = (px - v.x) / v.zoom;
    const wy = (py - v.y) / v.zoom;
    v.zoom = newZoom;
    v.x = px - wx * newZoom;
    v.y = py - wy * newZoom;
    applyView();
    A.persist();
  }

  function resetView() {
    S.view.x = 80;
    S.view.y = 60;
    S.view.zoom = 1;
    applyView();
    A.persist();
  }

  /* ---------- rendering ---------- */
  function render() {
    renderEdges();
    renderNodes();
    emptyHint.classList.toggle("hidden", S.nodes.length > 0);
    onSelectionChange();
  }

  function renderNodes() {
    nodeLayer.innerHTML = "";
    S.nodes.forEach(function (node) {
      const selected = S.selection.nodes.indexOf(node.id) !== -1;
      const active = activeNodes.has(node.id);
      const g = el("g", {
        class: "node" + (selected ? " selected" : "") + (active ? " active" : ""),
        "data-id": node.id,
        transform: "translate(" + node.x + "," + node.y + ")"
      }, nodeLayer);

      el("rect", { class: "node-body", width: node.w, height: node.h, rx: 12 }, g);
      el("rect", { class: "node-accent", x: 0, y: 0, width: 4, height: node.h, rx: 2, fill: node.color }, g);

      const iconBox = el("g", { transform: "translate(16,14)" }, g);
      el("rect", { width: 30, height: 30, rx: 8, fill: "#0b1a22", stroke: node.color, "stroke-opacity": 0.35 }, iconBox);
      const icon = el("text", { x: 15, y: 20, "text-anchor": "middle", fill: node.color, "font-size": 15, "font-family": "Inter, sans-serif" }, iconBox);
      icon.textContent = node.icon || "•";

      const title = el("text", { class: "node-title", x: 56, y: 27 }, g);
      title.textContent = truncate(node.title, 20);

      const sub = el("text", { class: "node-sub", x: 16, y: 62 }, g);
      sub.textContent = truncate(node.tech || node.subtitle || "", 28);

      const tag = el("text", { class: "badge-status-text", x: 16, y: 78 }, g);
      tag.textContent = (node.status || "Planned").toUpperCase();

      if (node.latency) {
        const label = node.latency + " ms";
        const w = label.length * 6.6 + 14;
        el("rect", { class: "node-latency-badge", x: node.w - w - 10, y: 10, width: w, height: 18, rx: 9 }, g);
        const lt = el("text", { class: "node-latency-text", x: node.w - 10 - w / 2, y: 22.5, "text-anchor": "middle" }, g);
        lt.textContent = label;
      }

      // ports
      const pIn = el("circle", { class: "port in", cx: 0, cy: node.h / 2, r: 6, "data-port": "in", "data-node": node.id }, g);
      const pOut = el("circle", { class: "port out", cx: node.w, cy: node.h / 2, r: 6, "data-port": "out", "data-node": node.id }, g);
      pIn.dataset.role = "in";
      pOut.dataset.role = "out";
    });
  }

  function renderEdges() {
    edgeLayer.innerHTML = "";
    S.edges.forEach(function (edge) {
      const from = A.getNode(edge.from);
      const to = A.getNode(edge.to);
      if (!from || !to) return;
      const p1 = A.portOut(from);
      const p2 = A.portIn(to);
      const d = bezierPath(p1, p2);
      const selected = S.selection.edges.indexOf(edge.id) !== -1;
      const active = activeEdges.has(edge.id);

      const g = el("g", { "data-edge": edge.id }, edgeLayer);
      el("path", { class: "edge-hit", d: d, "data-edge-hit": edge.id }, g);
      el("path", {
        class: "edge" + (edge.style === "async" ? " async" : "") + (selected ? " selected" : ""),
        d: d,
        "data-edge-hit": edge.id,
        stroke: active ? "#10b981" : null
      }, g);

      const m = bezierMidpoint(p1, p2);
      const label = edge.label || "";
      const lw = label.length * 6.6 + 16;
      el("rect", { class: "edge-label-bg", x: m.x - lw / 2, y: m.y - 22, width: lw, height: 18, rx: 6 }, g);
      const t = el("text", { class: "edge-label", x: m.x, y: m.y - 9, "text-anchor": "middle" }, g);
      t.textContent = label;
      if (edge.latency) {
        const lat = el("text", { class: "node-latency-text", x: m.x, y: m.y + 12, "text-anchor": "middle" }, g);
        lat.textContent = edge.protocol + " · " + edge.latency + "ms";
      }
    });
  }

  function truncate(s, n) {
    s = String(s || "");
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  /* ---------- simulation ---------- */
  function pathIdsFromEdges() {
    // mark every node/edge that is part of a directed path (simple flood)
    activeNodes = new Set();
    activeEdges = new Set();
    S.edges.forEach(function (e) {
      activeEdges.add(e.id);
      activeNodes.add(e.from);
      activeNodes.add(e.to);
    });
  }

  function spawnPacket(edge, delay) {
    const from = A.getNode(edge.from);
    const to = A.getNode(edge.to);
    if (!from || !to) return;
    const p1 = A.portOut(from);
    const p2 = A.portIn(to);
    const d = bezierPath(p1, p2);
    const dot = el("circle", { class: "packet", r: 5 }, pendingLayer);
    const anim = el("animateMotion", {
      dur: (edge.style === "async" ? 2.6 : 1.8) + "s",
      begin: delay + "s",
      fill: "freeze",
      path: d
    }, dot);
    anim.addEventListener("endEvent", function () { dot.remove(); });
    setTimeout(function () { if (dot.parentNode) dot.remove(); }, (delay + 3.2) * 1000);
  }

  function startSimulation() {
    if (simulating) return;
    if (!S.edges.length) {
      global.ArchApp && global.ArchApp.toast("Add at least one connection to simulate.");
      return;
    }
    simulating = true;
    pathIdsFromEdges();
    renderEdges();
    renderNodes();
    document.getElementById("simDot").classList.add("live");
    document.getElementById("btnSim").classList.add("on");
    const tick = function () {
      pendingLayer.innerHTML = "";
      S.edges.forEach(function (e, i) { spawnPacket(e, i * 0.35); });
    };
    tick();
    simTimer = setInterval(tick, 3200);
  }

  function stopSimulation() {
    simulating = false;
    clearInterval(simTimer);
    pendingLayer.innerHTML = "";
    activeNodes = new Set();
    activeEdges = new Set();
    document.getElementById("simDot").classList.remove("live");
    document.getElementById("btnSim").classList.remove("on");
    render();
  }

  function toggleSimulation() {
    simulating ? stopSimulation() : startSimulation();
  }

  /* ---------- selection ---------- */
  function selectNode(id, additive) {
    if (!additive) S.selection = { nodes: [], edges: [] };
    if (S.selection.nodes.indexOf(id) === -1) S.selection.nodes.push(id);
    else if (additive) S.selection.nodes = S.selection.nodes.filter(function (x) { return x !== id; });
    render();
  }

  function selectEdge(id) {
    S.selection = { nodes: [], edges: [id] };
    render();
  }

  function clearSelection() {
    S.selection = { nodes: [], edges: [] };
    render();
  }

  /* ---------- pointer interactions ---------- */
  function findPortTarget(target) {
    return target && target.classList && target.classList.contains("port") ? target : null;
  }

  svg.addEventListener("pointerdown", function (ev) {
    const target = ev.target;

    // Output port -> begin connection drag
    const port = findPortTarget(target);
    if (port && port.dataset.role === "out") {
      ev.preventDefault();
      const node = A.getNode(port.dataset.node);
      drag = { type: "connect", fromId: node.id, pointerId: ev.pointerId };
      svg.setPointerCapture(ev.pointerId);
      return;
    }

    // Edge selection
    const edgeId = target.getAttribute && target.getAttribute("data-edge-hit");
    if (edgeId) {
      selectEdge(edgeId);
      return;
    }

    // Node interaction
    const nodeG = target.closest && target.closest(".node");
    if (nodeG) {
      const id = nodeG.getAttribute("data-id");
      const additive = ev.shiftKey;
      if (!port && (S.selection.nodes.indexOf(id) === -1 || additive)) {
        selectNode(id, additive);
      }
      if (!port) {
        const node = A.getNode(id);
        const pt = clientToWorld(ev.clientX, ev.clientY);
        drag = {
          type: "move",
          pointerId: ev.pointerId,
          startX: pt.x,
          startY: pt.y,
          origin: S.selection.nodes.map(function (sid) {
            const n = A.getNode(sid);
            return { id: sid, x: n.x, y: n.y };
          }),
          moved: false
        };
        svg.setPointerCapture(ev.pointerId);
      }
      return;
    }

    // Background: pan (drag or Space) or marquee-select
    if (spaceDown || ev.button === 1 || ev.altKey) {
      drag = { type: "pan", pointerId: ev.pointerId, sx: ev.clientX, sy: ev.clientY, vx: S.view.x, vy: S.view.y };
      wrap.classList.add("panning");
      svg.setPointerCapture(ev.pointerId);
      return;
    }

    clearSelection();
    drag = { type: "pan", pointerId: ev.pointerId, sx: ev.clientX, sy: ev.clientY, vx: S.view.x, vy: S.view.y, background: true };
    wrap.classList.add("panning");
    svg.setPointerCapture(ev.pointerId);
  });

  svg.addEventListener("pointermove", function (ev) {
    if (!drag) return;

    if (drag.type === "pan") {
      S.view.x = drag.vx + (ev.clientX - drag.sx);
      S.view.y = drag.vy + (ev.clientY - drag.sy);
      applyView();
      return;
    }

    const pt = clientToWorld(ev.clientX, ev.clientY);

    if (drag.type === "move") {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      drag.moved = true;
      drag.origin.forEach(function (o) {
        const n = A.getNode(o.id);
        if (!n) return;
        n.x = snapValue(o.x + dx);
        n.y = snapValue(o.y + dy);
      });
      renderEdges();
      renderNodes();
      return;
    }

    if (drag.type === "connect") {
      pendingLayer.innerHTML = "";
      const from = A.getNode(drag.fromId);
      if (!from) return;
      const p1 = A.portOut(from);
      el("path", { class: "pending", d: bezierPath(p1, pt) }, pendingLayer);
      drag.hoverTarget = null;
      document.querySelectorAll(".port.in.target").forEach(function (p) { p.classList.remove("target"); });
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const port = findPortTarget(under);
      if (port && port.dataset.role === "in" && port.dataset.node !== drag.fromId) {
        port.classList.add("target");
        drag.hoverTarget = port.dataset.node;
      }
    }
  });

  function endPointer(ev) {
    if (!drag) return;
    wrap.classList.remove("panning");

    if (drag.type === "move" && drag.moved) {
      A.commit();
    }

    if (drag.type === "connect") {
      pendingLayer.innerHTML = "";
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const port = findPortTarget(under);
      let targetId = null;
      if (port && port.dataset.role === "in") targetId = port.dataset.node;
      else if (drag.hoverTarget) targetId = drag.hoverTarget;
      if (targetId && targetId !== drag.fromId) {
        const edge = A.addEdge(drag.fromId, targetId);
        if (edge) global.ArchApp && global.ArchApp.toast("Connection created — edit it in the inspector.");
      }
      document.querySelectorAll(".port.in.target").forEach(function (p) { p.classList.remove("target"); });
    }

    if (drag.type === "pan" && drag.background && !dragMoved(ev, drag)) {
      clearSelection();
    }

    drag = null;
    render();
  }

  function dragMoved(ev, d) {
    return Math.abs(ev.clientX - d.sx) + Math.abs(ev.clientY - d.sy) > 3;
  }

  svg.addEventListener("pointerup", endPointer);
  svg.addEventListener("pointercancel", endPointer);

  /* Wheel zoom */
  wrap.addEventListener("wheel", function (ev) {
    ev.preventDefault();
    zoomAt(ev.deltaY < 0 ? 1.1 : 0.9, ev.clientX, ev.clientY);
  }, { passive: false });

  /* Drag & drop from palette */
  wrap.addEventListener("dragover", function (ev) { ev.preventDefault(); });
  wrap.addEventListener("drop", function (ev) {
    ev.preventDefault();
    const kind = ev.dataTransfer.getData("text/archkind");
    if (!kind) return;
    const pt = clientToWorld(ev.clientX, ev.clientY);
    const node = A.addNode(kind, snapValue(pt.x - 100), snapValue(pt.y - 42));
    global.ArchApp && global.ArchApp.afterCanvasChange && global.ArchApp.afterCanvasChange(node);
  });

  /* Space key for pan */
  document.addEventListener("keydown", function (ev) {
    if (ev.code === "Space" && !isTyping(ev)) {
      spaceDown = true;
      wrap.classList.add("space");
    }
  });
  document.addEventListener("keyup", function (ev) {
    if (ev.code === "Space") {
      spaceDown = false;
      wrap.classList.remove("space");
    }
  });

  function isTyping(ev) {
    const t = ev.target;
    return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
  }

  /* ---------- public API ---------- */
  A.on(function (type) {
    if (type === "change") render();
    if (type === "change" && simulating) pathIdsFromEdges();
  });

  global.ArchCanvas = {
    render: render,
    applyView: applyView,
    zoomIn: function () { zoomAt(1.2); },
    zoomOut: function () { zoomAt(1 / 1.2); },
    resetView: resetView,
    toggleSimulation: toggleSimulation,
    isSimulating: function () { return simulating; },
    stopSimulation: stopSimulation,
    setSelectionListener: function (fn) { onSelectionChange = fn; },
    clearSelection: clearSelection,
    selectNode: selectNode,
    selectEdge: selectEdge,
    isTyping: isTyping,
    centerOn: function (node) {
      const rect = svg.getBoundingClientRect();
      S.view.x = rect.width / 2 - (node.x + node.w / 2) * S.view.zoom;
      S.view.y = rect.height / 2 - (node.y + node.h / 2) * S.view.zoom;
      applyView();
    }
  };
})(window);