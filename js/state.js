/* ==========================================================================
   state.js — diagram model, undo/redo, persistence, templates
   Exposes a global `ArchState` object used by every other script.
   ========================================================================== */
(function (global) {
  "use strict";

  const STORAGE_KEY = "archflow.diagram.v1";
  const MAX_HISTORY = 100;

  /* Palette definition: categories and node kinds ------------------------- */
  const CATEGORIES = [
    {
      name: "Compute",
      items: [
        { kind: "client", label: "Client / Frontend", sub: "Web or mobile app", icon: "▣", color: "#06b6d4", latency: 0, tech: "React 18" },
        { kind: "gateway", label: "API Gateway", sub: "Routing & rate limits", icon: "⇆", color: "#06b6d4", latency: 8, tech: "Kong / NGINX" },
        { kind: "service", label: "Microservice", sub: "Business logic", icon: "⚙", color: "#06b6d4", latency: 25, tech: "Node.js 20" }
      ]
    },
    {
      name: "Data & Storage",
      items: [
        { kind: "database", label: "Database", sub: "Primary data store", icon: "◉", color: "#10b981", latency: 12, tech: "PostgreSQL 16" },
        { kind: "cache", label: "Cache", sub: "In-memory lookups", icon: "⚡", color: "#10b981", latency: 2, tech: "Redis 7" }
      ]
    },
    {
      name: "AI & Messaging",
      items: [
        { kind: "llm", label: "AI / LLM Engine", sub: "Inference & embeddings", icon: "✦", color: "#a78bfa", latency: 650, tech: "Gemini API" },
        { kind: "queue", label: "Queue / Worker", sub: "Async job processing", icon: "≋", color: "#a78bfa", latency: 40, tech: "RabbitMQ" }
      ]
    },
    {
      name: "Security & Edge",
      items: [
        { kind: "auth", label: "Auth Service", sub: "Identity & tokens", icon: "⛨", color: "#f59e0b", latency: 15, tech: "OAuth 2.1 / JWT" }
      ]
    }
  ];

  const KIND_INDEX = {};
  CATEGORIES.forEach(function (c) {
    c.items.forEach(function (it) { KIND_INDEX[it.kind] = it; });
  });

  const PROTOCOLS = ["REST", "GraphQL", "WebSocket", "gRPC", "SQL", "Vector Query", "Message", "HTTPS / JSON"];
  const STATUSES = ["Planned", "In Progress", "Live", "Deprecated"];

  /* Model ---------------------------------------------------------------- */
  let uid = 0;
  function newId(prefix) {
    uid += 1;
    return prefix + Date.now().toString(36) + uid.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  function makeNode(kind, x, y, overrides) {
    const def = KIND_INDEX[kind] || KIND_INDEX.service;
    return Object.assign({
      id: newId("n"),
      kind: def.kind,
      x: x,
      y: y,
      w: 200,
      h: 84,
      title: def.label,
      subtitle: def.sub,
      tech: def.tech,
      latency: def.latency,
      status: "Planned",
      notes: "",
      color: def.color,
      icon: def.icon
    }, overrides || {});
  }

  function makeEdge(from, to, overrides) {
    return Object.assign({
      id: newId("e"),
      from: from,
      to: to,
      label: "HTTPS / JSON",
      protocol: "REST",
      style: "sync",
      latency: 0
    }, overrides || {});
  }

  /* State ---------------------------------------------------------------- */
  const state = {
    nodes: [],
    edges: [],
    view: { x: 0, y: 0, zoom: 1 },
    snap: true,
    selection: { nodes: [], edges: [] }
  };

  const history = { past: [], future: [] };
  const listeners = [];

  function snapshot() {
    return JSON.stringify({ nodes: state.nodes, edges: state.edges });
  }

  let lastSnapshot = snapshot();

  function emit(type) {
    listeners.forEach(function (fn) { fn(type, state); });
  }

  function on(fn) { listeners.push(fn); }

  /* Record history after a mutation; call after changes to nodes/edges. */
  function commit() {
    const now = snapshot();
    if (now === lastSnapshot) return;
    history.past.push(lastSnapshot);
    if (history.past.length > MAX_HISTORY) history.past.shift();
    history.future = [];
    lastSnapshot = now;
    persist();
    emit("change");
  }

  function restoreSnapshot(json) {
    const data = JSON.parse(json);
    state.nodes = data.nodes;
    state.edges = data.edges;
    lastSnapshot = json;
    pruneSelection();
    persist();
    emit("change");
  }

  function undo() {
    if (!history.past.length) return false;
    history.future.push(lastSnapshot);
    restoreSnapshot(history.past.pop());
    return true;
  }

  function redo() {
    if (!history.future.length) return false;
    history.past.push(lastSnapshot);
    restoreSnapshot(history.future.pop());
    return true;
  }

  function pruneSelection() {
    const nodeIds = new Set(state.nodes.map(function (n) { return n.id; }));
    const edgeIds = new Set(state.edges.map(function (e) { return e.id; }));
    state.selection.nodes = state.selection.nodes.filter(function (id) { return nodeIds.has(id); });
    state.selection.edges = state.selection.edges.filter(function (id) { return edgeIds.has(id); });
  }

  /* Queries -------------------------------------------------------------- */
  function getNode(id) { return state.nodes.find(function (n) { return n.id === id; }) || null; }
  function getEdge(id) { return state.edges.find(function (e) { return e.id === id; }) || null; }

  function portOut(node) { return { x: node.x + node.w, y: node.y + node.h / 2 }; }
  function portIn(node) { return { x: node.x, y: node.y + node.h / 2 }; }

  /* Path latency: longest path through the directed graph (cycle-safe). */
  function estimateLatency() {
    const adj = {};
    state.nodes.forEach(function (n) { adj[n.id] = []; });
    state.edges.forEach(function (e) {
      if (adj[e.from]) adj[e.from].push({ to: e.to, w: e.latency || 0 });
    });
    const memo = {};
    function best(id, stack) {
      if (memo[id] !== undefined) return memo[id];
      if (stack.has(id)) return 0;
      stack.add(id);
      const node = getNode(id);
      let max = 0;
      (adj[id] || []).forEach(function (edge) {
        const v = best(edge.to, stack) + edge.w;
        if (v > max) max = v;
      });
      stack.delete(id);
      const total = (node ? node.latency || 0 : 0) + max;
      memo[id] = total;
      return total;
    }
    let worst = 0;
    state.nodes.forEach(function (n) {
      const v = best(n.id, new Set());
      if (v > worst) worst = v;
    });
    return worst;
  }

  /* Mutations ------------------------------------------------------------- */
  function addNode(kind, x, y) {
    const node = makeNode(kind, x, y);
    if (state.snap) {
      node.x = Math.round(node.x / 24) * 24;
      node.y = Math.round(node.y / 24) * 24;
    }
    state.nodes.push(node);
    state.selection = { nodes: [node.id], edges: [] };
    commit();
    return node;
  }

  function addEdge(fromId, toId) {
    if (!fromId || !toId || fromId === toId) return null;
    const exists = state.edges.some(function (e) { return e.from === fromId && e.to === toId; });
    if (exists) return null;
    const edge = makeEdge(fromId, toId);
    state.edges.push(edge);
    state.selection = { nodes: [], edges: [edge.id] };
    commit();
    return edge;
  }

  function removeSelection() {
    const nodeSet = new Set(state.selection.nodes);
    const edgeSet = new Set(state.selection.edges);
    state.nodes = state.nodes.filter(function (n) { return !nodeSet.has(n.id); });
    state.edges = state.edges.filter(function (e) {
      return !edgeSet.has(e.id) && !nodeSet.has(e.from) && !nodeSet.has(e.to);
    });
    state.selection = { nodes: [], edges: [] };
    commit();
  }

  function duplicateSelection() {
    const idMap = {};
    const copies = [];
    state.selection.nodes.forEach(function (id) {
      const src = getNode(id);
      if (!src) return;
      const copy = Object.assign({}, src, { id: newId("n"), x: src.x + 36, y: src.y + 36, title: src.title + " (copy)" });
      idMap[src.id] = copy.id;
      copies.push(copy);
    });
    copies.forEach(function (c) { state.nodes.push(c); });
    state.edges
      .filter(function (e) { return idMap[e.from] && idMap[e.to]; })
      .forEach(function (e) {
        state.edges.push(Object.assign({}, e, { id: newId("e"), from: idMap[e.from], to: idMap[e.to] }));
      });
    state.selection = { nodes: copies.map(function (c) { return c.id; }), edges: [] };
    commit();
  }

  function clearAll() {
    state.nodes = [];
    state.edges = [];
    state.selection = { nodes: [], edges: [] };
    commit();
  }

  function loadTemplate(name) {
    const tpl = TEMPLATES[name];
    if (!tpl) return false;
    const idMap = {};
    state.nodes = tpl.nodes.map(function (spec) {
      const n = makeNode(spec.kind, spec.x, spec.y, spec.overrides);
      idMap[spec.key] = n.id;
      return n;
    });
    state.edges = tpl.edges.map(function (spec) {
      return makeEdge(idMap[spec.from], idMap[spec.to], spec.overrides);
    });
    state.selection = { nodes: [], edges: [] };
    state.view = { x: 0, y: 0, zoom: 1 };
    commit();
    return true;
  }

  /* Persistence ----------------------------------------------------------- */
  let autosaveTimer = null;
  function persist() {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(function () {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          nodes: state.nodes,
          edges: state.edges,
          view: state.view,
          snap: state.snap,
          savedAt: new Date().toISOString()
        }));
        emit("saved");
      } catch (err) {
        emit("saveError");
      }
    }, 250);
  }

  function restoreFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!Array.isArray(data.nodes)) return false;
      state.nodes = data.nodes;
      state.edges = Array.isArray(data.edges) ? data.edges : [];
      state.view = data.view || state.view;
      state.snap = data.snap !== false;
      lastSnapshot = snapshot();
      return true;
    } catch (err) {
      return false;
    }
  }

  /* Project JSON ---------------------------------------------------------- */
  function toProjectJSON() {
    return {
      format: "archflow-project",
      version: 1,
      exportedAt: new Date().toISOString(),
      nodes: state.nodes,
      edges: state.edges
    };
  }

  function loadProjectJSON(data) {
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
      throw new Error("Invalid ArchFlow project file.");
    }
    state.nodes = data.nodes;
    state.edges = data.edges;
    state.selection = { nodes: [], edges: [] };
    state.view = { x: 0, y: 0, zoom: 1 };
    commit();
  }

  /* Templates ------------------------------------------------------------- */
  const TEMPLATES = {
    "Full-Stack Web App": {
      label: "Full-Stack Web App",
      nodes: [
        { key: "client", kind: "client", x: 0, y: 120, overrides: { status: "Live" } },
        { key: "gw", kind: "gateway", x: 300, y: 120 },
        { key: "api", kind: "service", x: 600, y: 120, overrides: { title: "Core API" } },
        { key: "auth", kind: "auth", x: 600, y: 300 },
        { key: "cache", kind: "cache", x: 900, y: 40 },
        { key: "db", kind: "database", x: 900, y: 220 }
      ],
      edges: [
        { from: "client", to: "gw", overrides: { label: "HTTPS / JSON", protocol: "REST", latency: 25 } },
        { from: "gw", to: "api", overrides: { label: "REST", protocol: "REST", latency: 10 } },
        { from: "gw", to: "auth", overrides: { label: "JWT verify", protocol: "gRPC", latency: 8 } },
        { from: "api", to: "cache", overrides: { label: "GET / SET", protocol: "REST", latency: 2 } },
        { from: "api", to: "db", overrides: { label: "SQL", protocol: "SQL", style: "sync", latency: 12 } }
      ]
    },
    "AI RAG Pipeline": {
      label: "AI RAG Pipeline",
      nodes: [
        { key: "client", kind: "client", x: 0, y: 150 },
        { key: "api", kind: "gateway", x: 280, y: 150, overrides: { title: "Chat API" } },
        { key: "queue", kind: "queue", x: 560, y: 60, overrides: { title: "Ingest Worker" } },
        { key: "db", kind: "database", x: 560, y: 240, overrides: { title: "Vector Store", tech: "pgvector" } },
        { key: "llm", kind: "llm", x: 860, y: 150 }
      ],
      edges: [
        { from: "client", to: "api", overrides: { label: "WebSocket", protocol: "WebSocket", latency: 20 } },
        { from: "api", to: "db", overrides: { label: "Vector Query", protocol: "SQL", latency: 18 } },
        { from: "api", to: "llm", overrides: { label: "Prompt + context", protocol: "REST", latency: 0 } },
        { from: "queue", to: "db", overrides: { label: "Upsert embeddings", protocol: "SQL", style: "async", latency: 0 } }
      ]
    },
    "Event-Driven Microservices": {
      label: "Event-Driven Microservices",
      nodes: [
        { key: "gw", kind: "gateway", x: 0, y: 160 },
        { key: "orders", kind: "service", x: 280, y: 60, overrides: { title: "Orders Service" } },
        { key: "bus", kind: "queue", x: 280, y: 240, overrides: { title: "Event Bus", tech: "Kafka 3.7" } },
        { key: "pay", kind: "service", x: 580, y: 60, overrides: { title: "Payments Service" } },
        { key: "notify", kind: "queue", x: 580, y: 240, overrides: { title: "Notification Worker" } },
        { key: "db", kind: "database", x: 860, y: 160, overrides: { title: "Orders DB" } }
      ],
      edges: [
        { from: "gw", to: "orders", overrides: { label: "gRPC", protocol: "gRPC", latency: 6 } },
        { from: "orders", to: "bus", overrides: { label: "Publish event", protocol: "Message", style: "async", latency: 4 } },
        { from: "bus", to: "pay", overrides: { label: "Consume", protocol: "Message", style: "async", latency: 4 } },
        { from: "bus", to: "notify", overrides: { label: "Consume", protocol: "Message", style: "async", latency: 4 } },
        { from: "pay", to: "db", overrides: { label: "SQL", protocol: "SQL", latency: 12 } }
      ]
    },
    "Blank Canvas": {
      label: "Blank Canvas",
      nodes: [],
      edges: []
    }
  };

  /* Public API ------------------------------------------------------------ */
  global.ArchState = {
    state: state,
    CATEGORIES: CATEGORIES,
    KIND_INDEX: KIND_INDEX,
    PROTOCOLS: PROTOCOLS,
    STATUSES: STATUSES,
    TEMPLATES: TEMPLATES,
    on: on,
    commit: commit,
    undo: undo,
    redo: redo,
    canUndo: function () { return history.past.length > 0; },
    canRedo: function () { return history.future.length > 0; },
    getNode: getNode,
    getEdge: getEdge,
    portOut: portOut,
    portIn: portIn,
    estimateLatency: estimateLatency,
    addNode: addNode,
    addEdge: addEdge,
    removeSelection: removeSelection,
    duplicateSelection: duplicateSelection,
    clearAll: clearAll,
    loadTemplate: loadTemplate,
    persist: persist,
    restoreFromStorage: restoreFromStorage,
    toProjectJSON: toProjectJSON,
    loadProjectJSON: loadProjectJSON,
    pruneSelection: pruneSelection
  };
})(window);