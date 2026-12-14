// Fixar conversas sem limite (o WhatsApp só deixa 3).
// Botão 📌 em cada conversa da lista (aparece ao passar o mouse) e um painel "Fixadas" no topo da lista.
// Fica salvo só neste navegador; não muda nada no WhatsApp do celular.
(() => {
  const root = document.documentElement;
  let pins = []; // [{ id, name, at }]
  let enabled = true;
  let open = true;

  chrome.storage.local.get(["wtChatPins", "wtChatPinsOn", "wtChatPinsOpen"], (r) => {
    pins = r.wtChatPins || [];
    enabled = r.wtChatPinsOn !== false;
    open = r.wtChatPinsOpen !== false;
    publish();
    scan();
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== "local") return;
    if (c.wtChatPins) pins = c.wtChatPins.newValue || [];
    if (c.wtChatPinsOn) enabled = c.wtChatPinsOn.newValue !== false;
    if (c.wtChatPins || c.wtChatPinsOn) { publish(); lastSig = ""; scan(); }
  });

  const save = () => chrome.storage.local.set({ wtChatPins: pins });
  // Passa a lista para o store-hook (contexto da página), que devolve nome, não lidas e última mensagem.
  function publish() { root.dataset.wtPinned = JSON.stringify(enabled ? pins.map((p) => ({ id: p.id || "", name: p.name })) : []); }

  function info() {
    try { return JSON.parse(root.dataset.wtPinnedInfo || "[]"); } catch (_) { return []; }
  }

  function rowName(row) {
    const s = row.querySelector("span[title]");
    return s ? (s.getAttribute("title") || "").trim() : "";
  }

  const findPin = (name) => pins.find((p) => p.name === name);

  function togglePin(name) {
    if (!name) return;
    if (findPin(name)) pins = pins.filter((p) => p.name !== name);
    else pins.push({ id: "", name, at: Date.now() });
    publish();
    save();
  }

  // Quando o store-hook acha o id da conversa, guardamos (assim o pin sobrevive à troca de nome).
  function syncIds(list) {
    let changed = false;
    list.forEach((i) => {
      if (!i.id || i.missing) return;
      const p = pins.find((x) => (x.id && x.id === i.id) || (!x.id && x.name === i.key));
      if (p && (p.id !== i.id || p.name !== i.name)) { p.id = i.id; p.name = i.name; changed = true; }
    });
    if (changed) save();
  }

  function openChat(p) {
    document.dispatchEvent(new CustomEvent("wt-open-chat", { detail: JSON.stringify({ id: p.id || "", name: p.name }) }));
  }

  function fmtTime(t) {
    if (!t) return "";
    const d = new Date(t * 1000);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return "Ontem";
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  }

  // ---------- painel "Fixadas" ----------
  let lastSig = "";
  function renderPanel() {
    const side = document.querySelector("#pane-side");
    let panel = document.querySelector(".wt-cpanel");
    if (!side || !enabled || !pins.length) {
      if (panel) panel.remove();
      lastSig = "";
      return;
    }
    const list = info();
    syncIds(list);
    const byKey = {};
    list.forEach((i) => { byKey[i.id] = i; byKey[i.key] = i; });
    const items = pins
      .map((p) => Object.assign({ name: p.name, id: p.id }, byKey[p.id] || byKey[p.name] || {}))
      .sort((a, b) => (b.t || 0) - (a.t || 0));
    const sig = open + JSON.stringify(items);
    if (panel && panel.nextElementSibling === side && sig === lastSig) return;
    lastSig = sig;
    if (!panel) {
      panel = document.createElement("div");
      panel.className = "wt-cpanel";
      panel.addEventListener("click", (e) => e.stopPropagation());
    }
    if (panel.nextElementSibling !== side) side.insertAdjacentElement("beforebegin", panel);

    panel.innerHTML = "";
    const unreadTotal = items.reduce((n, i) => n + (i.unread > 0 ? 1 : 0), 0);
    const head = document.createElement("button");
    head.type = "button";
    head.className = "wt-cpanel-head";
    head.textContent = "📌 Fixadas (" + items.length + ")" + (unreadTotal ? " · " + unreadTotal + " com mensagem nova" : "") + (open ? "  ▲" : "  ▼");
    head.addEventListener("click", () => { open = !open; chrome.storage.local.set({ wtChatPinsOpen: open }); lastSig = ""; renderPanel(); });
    panel.appendChild(head);
    if (!open) return;

    const box = document.createElement("div");
    box.className = "wt-cpanel-list";
    items.forEach((i) => {
      const it = document.createElement("div");
      it.className = "wt-citem" + (i.active ? " wt-active" : "") + (i.unread ? " wt-unread" : "");
      it.title = "Abrir conversa";
      const av = document.createElement("div");
      av.className = "wt-cav";
      if (i.pic) { const img = document.createElement("img"); img.src = i.pic; img.referrerPolicy = "no-referrer"; av.appendChild(img); }
      else av.textContent = (i.name || "?").trim().charAt(0).toUpperCase();
      const mid = document.createElement("div");
      mid.className = "wt-cmid";
      const n = document.createElement("div");
      n.className = "wt-cname";
      n.textContent = i.name || "(conversa)";
      const pv = document.createElement("div");
      pv.className = "wt-cprev";
      pv.textContent = i.missing ? "Não encontrei essa conversa" : i.preview || "";
      mid.append(n, pv);
      const right = document.createElement("div");
      right.className = "wt-cright";
      const tm = document.createElement("div");
      tm.className = "wt-ctime";
      tm.textContent = fmtTime(i.t);
      right.appendChild(tm);
      if (i.unread) { const b = document.createElement("span"); b.className = "wt-cbadge"; b.textContent = i.unread > 0 ? i.unread : "•"; right.appendChild(b); }
      const x = document.createElement("button");
      x.type = "button";
      x.className = "wt-cx";
      x.textContent = "✕";
      x.title = "Desafixar";
      x.addEventListener("click", (e) => { e.stopPropagation(); pins = pins.filter((p) => p.name !== i.name && (!i.id || p.id !== i.id)); publish(); save(); });
      it.append(av, mid, right, x);
      it.addEventListener("click", () => openChat(i));
      box.appendChild(it);
    });
    panel.appendChild(box);
  }

  // ---------- botão 📌 em cada conversa da lista ----------
  function decorate(row) {
    const name = rowName(row);
    let btn = row.querySelector(":scope .wt-cpin");
    if (!enabled || !name) { if (btn) btn.remove(); return; }
    if (!btn) {
      if (getComputedStyle(row).position === "static") row.style.position = "relative";
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wt-cpin";
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        togglePin(rowName(row));
      }, true);
      btn.addEventListener("mousedown", (e) => e.stopPropagation(), true);
      row.appendChild(btn);
    }
    const on = !!findPin(name);
    if (btn.dataset.on !== String(on)) {
      btn.dataset.on = String(on);
      btn.textContent = "📌";
      btn.title = on ? "Desafixar conversa (extensão)" : "Fixar conversa no topo (extensão)";
    }
  }

  function scan() {
    const side = document.querySelector("#pane-side");
    if (side) side.querySelectorAll('[role="row"], [role="listitem"]').forEach(decorate);
    renderPanel();
  }

  let timer = null;
  new MutationObserver((muts) => {
    if (muts.every((m) => m.target.closest && m.target.closest(".wt-cpanel"))) return;
    clearTimeout(timer);
    timer = setTimeout(scan, 250);
  }).observe(document.body, { childList: true, subtree: true });
  // Atualiza não lidas / última mensagem.
  new MutationObserver(() => renderPanel()).observe(root, { attributes: true, attributeFilter: ["data-wt-pinned-info"] });
})();
