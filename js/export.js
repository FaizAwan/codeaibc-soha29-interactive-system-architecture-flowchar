/* ==========================================================================
   export.js — Mermaid code, SVG / high-res PNG export, JSON save & load
   Depends on: ArchState (state.js), ArchApp (app.js) for toasts
   ========================================================================== */
(function (global) {
  "use strict";

  const A = global.ArchState;
  const S = A.state;
  const NS = "http://www.w3.org/2000/svg";

  function safeLabel(text) {
    return String(text || "").replace(/["<>\[\]{}()|#;]/g, " ").replace(/\s+/g, " ").trim() || "Node";
  }

  function nodeShape(node) {
    switch (node.kind) {
      case "database": return ["[(", ")]"];
      case "cache": return ["((", "))"];
      case "llm": return ["{{", "}}"];
      case "queue": return ["[[", "]]"];
      case "auth": return ["{", "}"];
      default: return ["[", "]"];
    }
  }

  /* ---------- Mermaid ---------- */
  function toMermaid() {
    const lines = ["flowchart LR"];
    const idOf = {};
    S.nodes.forEach(function (n, i) {
      const id = "N" + (i + 1);
      idOf[n.id] = id;
      const label = safeLabel(n.title) + (n.tech ? "<br/>" + safeLabel(n.tech) : "") +
        (n.latency ? "<br/>" + n.latency + "ms" : "");
      const shape = nodeShape(n);
      lines.push("  " + id + shape[0] + '"' + label + '"' + shape[1]);
    });
    S.edges.forEach(function (e) {
      const a = idOf[e.from];
      const b = idOf[e.to];
      if (!a || !b) return;
      const text = safeLabel(e.label) + (e.protocol ? " · " + safeLabel(e.protocol) : "");
      const arrow = e.style === "async" ? "-.->" : "-->";
      lines.push("  " + a + " " + arrow + '|"' + text + '"| ' + b);
    });
    if (!S.nodes.length) lines.push("  %% empty diagram");
    return lines.join("\n");
  }

  /* ---------- SVG / PNG ---------- */
  function diagramBounds() {
    if (!S.nodes.length) return { x: 0, y: 0, w: 800, h: 500 };
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    S.nodes.forEach(function (n) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    });
    const pad = 80;
    return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
  }

  function buildExportSvg() {
    const b = diagramBounds();
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("xmlns", NS);
    svg.setAttribute("viewBox", b.x + " " + b.y + " " + b.w + " " + b.h);
    svg.setAttribute("width", b.w);
    svg.setAttribute("height", b.h);

    const style = document.createElementNS(NS, "style");
    style.textContent =
      "text{font-family:Inter,Helvetica,Arial,sans-serif}" +
      ".mono{font-family:'JetBrains Mono',Menlo,Consolas,monospace}" +
      ".title{fill:#e5e7eb;font-size:13px;font-weight:700}" +
      ".sub{fill:#8b95a7;font-size:11px}" +
      ".tag{fill:#cbd5e1;font-size:10px;font-family:'JetBrains Mono',monospace}" +
      ".lat{fill:#10b981;font-size:10px;font-family:'JetBrains Mono',monospace}" +
      ".elabel{fill:#a5f3fc;font-size:11px;font-family:'JetBrains Mono',monospace}";
    svg.appendChild(style);

    const bg = document.createElementNS(NS, "rect");
    bg.setAttribute("x", b.x); bg.setAttribute("y", b.y);
    bg.setAttribute("width", b.w); bg.setAttribute("height", b.h);
    bg.setAttribute("fill", "#090d16");
    svg.appendChild(bg);

    const defs = document.createElementNS(NS, "defs");
    defs.innerHTML =
      '<marker id="xarrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">' +
      '<path d="M0,0 L10,5 L0,10 z" fill="#06b6d4"/></marker>';
    svg.appendChild(defs);

    const edgeG = document.createElementNS(NS, "g");
    const nodeG = document.createElementNS(NS, "g");
    svg.appendChild(edgeG);
    svg.appendChild(nodeG);

    function add(parent, tag, attrs, text) {
      const e = document.createElementNS(NS, tag);
      Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
      if (text != null) e.textContent = text;
      parent.appendChild(e);
      return e;
    }

    S.edges.forEach(function (edge) {
      const from = A.getNode(edge.from);
      const to = A.getNode(edge.to);
      if (!from || !to) return;
      const p1 = A.portOut(from);
      const p2 = A.portIn(to);
      const dx = Math.max(60, Math.abs(p2.x - p1.x) * 0.5);
      const d = "M" + p1.x + "," + p1.y + " C" + (p1.x + dx) + "," + p1.y + " " + (p2.x - dx) + "," + p2.y + " " + p2.x + "," + p2.y;
      add(edgeG, "path", {
        d: d, fill: "none", stroke: "#06b6d4", "stroke-width": 1.8,
        "stroke-dasharray": edge.style === "async" ? "7 5" : null,
        "marker-end": "url(#xarrow)"
      });
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const text = edge.label || "";
      const w = text.length * 6.6 + 16;
      add(edgeG, "rect", { x: mx - w / 2, y: my - 22, width: w, height: 18, rx: 6, fill: "#0d1320", stroke: "#2a3648" });
      add(edgeG, "text", { x: mx, y: my - 9, "text-anchor": "middle", class: "elabel" }, text);
    });

    S.nodes.forEach(function (n) {
      const g = add(nodeG, "g", { transform: "translate(" + n.x + "," + n.y + ")" });
      add(g, "rect", { width: n.w, height: n.h, rx: 12, fill: "#111827", stroke: "#2a3648", "stroke-width": 1.2 });
      add(g, "rect", { width: 4, height: n.h, rx: 2, fill: n.color });
      add(g, "rect", { x: 16, y: 14, width: 30, height: 30, rx: 8, fill: "#0b1a22", stroke: n.color, "stroke-opacity": 0.35 });
      add(g, "text", { x: 31, y: 34, "text-anchor": "middle", fill: n.color, "font-size": 15 }, n.icon || "•");
      add(g, "text", { x: 56, y: 27, class: "title" }, String(n.title || "").slice(0, 22));
      add(g, "text", { x: 16, y: 62, class: "sub" }, String(n.tech || n.subtitle || "").slice(0, 30));
      add(g, "text", { x: 16, y: 78, class: "tag" }, String(n.status || "Planned").toUpperCase());
      if (n.latency) {
        add(g, "text", { x: n.w - 12, y: 22, "text-anchor": "end", class: "lat" }, n.latency + " ms");
      }
    });

    return { svg: svg, bounds: b };
  }

  function serializeSvg() {
    const built = buildExportSvg();
    return new XMLSerializer().serializeToString(built.svg);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function exportSvg() {
    const markup = serializeSvg();
    downloadBlob(new Blob([markup], { type: "image/svg+xml" }), "architecture.svg");
    global.ArchApp.toast("SVG exported.");
  }

  function exportPng() {
    const built = buildExportSvg();
    const scale = 3;
    const markup = new XMLSerializer().serializeToString(built.svg);
    const img = new Image();
    const blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    img.onload = function () {
      const canvas = document.createElement("canvas");
      canvas.width = built.bounds.w * scale;
      canvas.height = built.bounds.h * scale;
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, built.bounds.w, built.bounds.h);
      URL.revokeObjectURL(url);
      canvas.toBlob(function (pngBlob) {
        if (!pngBlob) { global.ArchApp.toast("PNG export failed."); return; }
        downloadBlob(pngBlob, "architecture@3x.png");
        global.ArchApp.toast("PNG exported at 3×.");
      }, "image/png");
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      global.ArchApp.toast("PNG export failed. Try SVG instead.");
    };
    img.src = url;
  }

  /* ---------- JSON ---------- */
  function saveJson() {
    const json = JSON.stringify(A.toProjectJSON(), null, 2);
    downloadBlob(new Blob([json], { type: "application/json" }), "architecture.archflow.json");
    global.ArchApp.toast("Project saved as JSON.");
  }

  function loadJsonFile(file) {
    const reader = new FileReader();
    reader.onload = function () {
      try {
        A.loadProjectJSON(JSON.parse(reader.result));
        global.ArchCanvas.resetView();
        global.ArchApp.toast("Project loaded.");
      } catch (err) {
        global.ArchApp.toast("Could not load file: " + err.message);
      }
    };
    reader.readAsText(file);
  }

  async function copyMermaid() {
    const code = toMermaid();
    const out = document.getElementById("mermaidOut");
    if (out) out.value = code;
    try {
      await navigator.clipboard.writeText(code);
      global.ArchApp.toast("Mermaid code copied to clipboard.");
    } catch (err) {
      if (out) { out.focus(); out.select(); }
      global.ArchApp.toast("Select the code below and copy it manually.");
    }
  }

  global.ArchExport = {
    toMermaid: toMermaid,
    exportSvg: exportSvg,
    exportPng: exportPng,
    saveJson: saveJson,
    loadJsonFile: loadJsonFile,
    copyMermaid: copyMermaid
  };
})(window);