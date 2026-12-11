/* ==========================================================================
   app.js — bootstrap: palette, templates, welcome modal, toolbar, shortcuts
   Loaded last. Depends on state.js, canvas.js, inspector.js, export.js
   ========================================================================== */
(function (global) {
  "use strict";

  const A = global.ArchState;
  const C = global.ArchCanvas;
  const I = global.ArchInspector;
  const X = global.ArchExport;
  const S = A.state;

  const WELCOME_KEY = "archflow.welcome.dismissed";
  const toastEl = document.getElementById("toast");
  let toastTimer = null;

  /* ---------- toast ---------- */
  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 2600);
  }

  /* ---------- palette ---------- */
  function buildPalette() {
    const host = document.getElementById("palette");
    host.innerHTML = "";
    A.CATEGORIES.forEach(function (cat) {
      const wrap = document.createElement("div");
      wrap.className = "category";
      const h = document.createElement("h4");
      h.textContent = cat.name;
      wrap.appendChild(h);

      cat.items.forEach(function (item) {
        const btn = document.createElement("button");
        btn.className = "palette-item";
        btn.type = "button";
        btn.draggable = true;
        btn.dataset.kind = item.kind;
        btn.title = "Drag onto the canvas, or click to place";
        btn.innerHTML =
          '<span class="palette-icon">' + item.icon + "</span>" +
          '<span><span class="p-name" style="display:block">' + item.label + "</span>" +
          '<span class="p-kind">' + item.sub + "</span></span>";

        btn.addEventListener("dragstart", function (ev) {
          ev.dataTransfer.setData("text/archkind", item.kind);
          ev.dataTransfer.effectAllowed = "copy";
        });
        btn.addEventListener("click", function () {
          placeAtCenter(item.kind);
        });
        wrap.appendChild(btn);
      });
      host.appendChild(wrap);
    });
  }

  function placeAtCenter(kind) {
    const rect = document.getElementById("canvas").getBoundingClientRect();
    const x = (rect.width / 2 - S.view.x) / S.view.zoom - 100;
    const y = (rect.height / 2 - S.view.y) / S.view.zoom - 42;
    const snap = function (v) { return S.snap ? Math.round(v / 24) * 24 : v; };
    const node = A.addNode(kind, snap(x), snap(y));
    afterCanvasChange(node);
  }

  function afterCanvasChange(node) {
    C.render();
    if (node) {
      toast(node.title + " added.");
    }
  }

  /* ---------- templates ---------- */
  function loadTemplateByName(name) {
    if (A.state.nodes.length && !global.confirm("Replace the current diagram with the \"" + name + "\" template?")) return;
    A.loadTemplate(name);
    C.applyView();
    C.render();
    toast("Template loaded: " + name);
  }

  function buildTemplates() {
    const names = Object.keys(A.TEMPLATES);
    const list = document.getElementById("templateList");
    const pills = document.getElementById("welcomePills");
    list.innerHTML = "";
    pills.innerHTML = "";

    names.forEach(function (name) {
      const tpl = A.TEMPLATES[name];
      const btn = document.createElement("button");
      btn.className = "template-btn";
      btn.type = "button";
      btn.innerHTML = "<strong>" + tpl.label + "</strong><span>" + tpl.nodes.length + " nodes · " + tpl.edges.length + " connections</span>";
      btn.addEventListener("click", function () { loadTemplateByName(name); });
      list.appendChild(btn);

      const pill = document.createElement("button");
      pill.className = "pill";
      pill.type = "button";
      pill.textContent = name;
      pill.addEventListener("click", function () {
        closeModal("welcome");
        loadTemplateByName(name);
      });
      pills.appendChild(pill);
    });
  }

  /* ---------- modals ---------- */
  function openModal(id) {
    document.getElementById(id).classList.add("open");
  }
  function closeModal(id) {
    document.getElementById(id).classList.remove("open");
  }

  function bindModals() {
    document.querySelectorAll("[data-close]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.getAttribute("data-close");
        if (id === "welcome") {
          const dont = document.getElementById("dontShowAgain");
          if (dont && dont.checked) localStorage.setItem(WELCOME_KEY, "1");
        }
        closeModal(id);
      });
    });
    document.querySelectorAll(".modal-backdrop").forEach(function (bd) {
      bd.addEventListener("click", function (ev) {
        if (ev.target === bd) bd.classList.remove("open");
      });
    });
    document.getElementById("btnGuide").addEventListener("click", function () { openModal("welcome"); });
    document.getElementById("btnExport").addEventListener("click", function () { openModal("exportModal"); });
    document.getElementById("exPng").addEventListener("click", X.exportPng);
    document.getElementById("exSvg").addEventListener("click", X.exportSvg);
    document.getElementById("exMermaid").addEventListener("click", X.copyMermaid);
    document.getElementById("exJsonSave").addEventListener("click", X.saveJson);
    document.getElementById("jsonFile").addEventListener("change", function (ev) {
      const file = ev.target.files && ev.target.files[0];
      if (file) X.loadJsonFile(file);
      ev.target.value = "";
    });
  }

  /* ---------- toolbar ---------- */
  function refreshToolbar() {
    document.getElementById("btnUndo").disabled = !A.canUndo();
    document.getElementById("btnRedo").disabled = !A.canRedo();
    const snapBtn = document.getElementById("btnSnap");
    document.getElementById("snapState").textContent = S.snap ? "On" : "Off";
    snapBtn.classList.toggle("on", S.snap);
  }

  function bindToolbar() {
    document.getElementById("btnZoomIn").addEventListener("click", C.zoomIn);
    document.getElementById("btnZoomOut").addEventListener("click", C.zoomOut);
    document.getElementById("btnZoomReset").addEventListener("click", C.resetView);
    document.getElementById("btnSim").addEventListener("click", C.toggleSimulation);
    document.getElementById("btnUndo").addEventListener("click", function () { A.undo(); C.render(); });
    document.getElementById("btnRedo").addEventListener("click", function () { A.redo(); C.render(); });
    document.getElementById("btnDuplicate").addEventListener("click", function () {
      if (!S.selection.nodes.length) return toast("Select a node to duplicate.");
      A.duplicateSelection();
      C.render();
    });
    document.getElementById("btnDelete").addEventListener("click", function () {
      if (!S.selection.nodes.length && !S.selection.edges.length) return toast("Nothing selected.");
      A.removeSelection();
      C.render();
    });
    document.getElementById("btnSnap").addEventListener("click", function () {
      S.snap = !S.snap;
      A.persist();
      refreshToolbar();
      toast("Snap to grid " + (S.snap ? "on" : "off"));
    });
  }

  /* ---------- keyboard shortcuts ---------- */
  function bindKeys() {
    document.addEventListener("keydown", function (ev) {
      if (C.isTyping(ev)) return;
      const mod = ev.ctrlKey || ev.metaKey;
      const key = ev.key.toLowerCase();

      if (key === "escape") {
        document.querySelectorAll(".modal-backdrop.open").forEach(function (m) { m.classList.remove("open"); });
        C.clearSelection();
        return;
      }
      if (mod && key === "z" && !ev.shiftKey) { ev.preventDefault(); A.undo(); C.render(); return; }
      if (mod && (key === "y" || (key === "z" && ev.shiftKey))) { ev.preventDefault(); A.redo(); C.render(); return; }
      if (mod && key === "d") { ev.preventDefault(); document.getElementById("btnDuplicate").click(); return; }
      if (mod && key === "s") { ev.preventDefault(); X.saveJson(); return; }
      if (key === "delete" || key === "backspace") {
        if (S.selection.nodes.length || S.selection.edges.length) {
          ev.preventDefault();
          A.removeSelection();
          C.render();
        }
        return;
      }
      if (key === "+" || key === "=") C.zoomIn();
      if (key === "-") C.zoomOut();
      if (key === "0") C.resetView();
    });
  }

  /* ---------- autosave indicator ---------- */
  function bindAutosave() {
    const label = document.getElementById("autosaveState");
    A.on(function (type) {
      if (type === "saved") label.textContent = "Auto-saved " + new Date().toLocaleTimeString();
      if (type === "saveError") label.textContent = "Auto-save unavailable";
      if (type === "change") {
        label.textContent = "Saving…";
        refreshToolbar();
      }
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    const restored = A.restoreFromStorage();
    if (!restored) A.loadTemplate("Full-Stack Web App");

    buildPalette();
    buildTemplates();
    bindModals();
    bindToolbar();
    bindKeys();
    bindAutosave();

    if (!restored) C.resetView();
    C.applyView();
    C.render();
    I.refresh();
    refreshToolbar();

    if (!localStorage.getItem(WELCOME_KEY)) openModal("welcome");
  }

  global.ArchApp = {
    toast: toast,
    afterCanvasChange: afterCanvasChange,
    openModal: openModal,
    closeModal: closeModal
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);