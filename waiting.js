// Painel "Esperando você": conversas em que a última mensagem é do contato (você ainda não respondeu).
// Cor pelo tempo de espera: verde até 1 h, amarelo até 1 dia, vermelho depois.
// ✓ dispensa a conversa até chegar mensagem nova dela.
(() => {
  const root = document.documentElement;
  let enabled = true;
  let days = 7;
  let open = true;
  let dismissed = {}; // chatId -> t da mensagem dispensada

  chrome.storage.local.get(["wtWaitOn", "wtWaitDays", "wtWaitOpen", "wtWaitDismissed"], (r) => {
    enabled = r.wtWaitOn !== false;
    days = r.wtWaitDays || 7;
    open = r.wtWaitOpen !== false;
    dismissed = r.wtWaitDismissed || {};
    publish();
    render();
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== "local") return;
    if (c.wtWaitOn) enabled = c.wtWaitOn.newValue !== false;
    if (c.wtWaitDays) days = c.wtWaitDays.newValue || 7;
    if (c.wtWaitDismissed) dismissed = c.wtWaitDismissed.newValue || {};
    if (c.wtWaitOn || c.wtWaitDays || c.wtWaitDismissed) { publish(); last = ""; render(); }
  });

  function publish() { root.dataset.wtWaitCfg = JSON.stringify({ off: !enabled, days }); }

  function list() {
    let l = [];
    try { l = JSON.parse(root.dataset.wtWaitingInfo || "[]"); } catch (_) {}
    return l.filter((i) => !(dismissed[i.id] && dismissed[i.id] >= i.t));
  }

  function ago(t) {
    const s = Math.max(0, Date.now() / 1000 - t);
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + " min";
    if (s < 86400) return Math.round(s / 3600) + " h";
    const d = Math.floor(s / 86400);
    return d + (d === 1 ? " dia" : " dias");
  }
  function level(t) {
    const s = Date.now() / 1000 - t;
    return s < 3600 ? "ok" : s < 86400 ? "warn" : "late";
  }

  let last = "";
  function render() {
    const side = document.querySelector("#pane-side");
    let panel = document.querySelector(".wt-wpanel");
    const items = enabled ? list() : [];
    if (!side || !items.length) {
      if (panel) panel.remove();
      last = "";
      return;
    }
    // Atualiza também a cada minuto, para o tempo de espera andar.
    const sig = open + "|" + Math.floor(Date.now() / 60000) + "|" + JSON.stringify(items);
    const anchor = document.querySelector(".wt-cpanel") || side; // fica logo acima das fixadas
    if (panel && panel.nextElementSibling === anchor && sig === last) return;
    last = sig;
    if (!panel) {
      panel = document.createElement("div");
      panel.className = "wt-wpanel wt-cpanel-like";
      panel.addEventListener("click", (e) => e.stopPropagation());
    }
    if (panel.nextElementSibling !== anchor) anchor.insertAdjacentElement("beforebegin", panel);

    const late = items.filter((i) => level(i.t) === "late").length;
    panel.innerHTML = "";
    const head = document.createElement("button");
    head.type = "button";
    head.className = "wt-wpanel-head";
    head.innerHTML = "⏳ Esperando você (" + items.length + ")" + (late ? ' · <span class="wt-late-txt">' + late + " há mais de 1 dia</span>" : "") + (open ? "  ▲" : "  ▼");
    head.addEventListener("click", () => { open = !open; chrome.storage.local.set({ wtWaitOpen: open }); last = ""; render(); });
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
      n.textContent = i.name;
      const pv = document.createElement("div");
      pv.className = "wt-cprev";
      pv.textContent = i.preview;
      mid.append(n, pv);
      const right = document.createElement("div");
      right.className = "wt-cright";
      const age = document.createElement("span");
      age.className = "wt-age wt-age-" + level(i.t);
      age.textContent = ago(i.t);
      right.appendChild(age);
      if (i.unread) { const b = document.createElement("span"); b.className = "wt-cbadge"; b.textContent = i.unread > 0 ? i.unread : "•"; right.appendChild(b); }
      const ok = document.createElement("button");
      ok.type = "button";
      ok.className = "wt-cx wt-wdone";
      ok.textContent = "✓";
      ok.title = "Não precisa responder (some até chegar mensagem nova)";
      ok.addEventListener("click", (e) => {
        e.stopPropagation();
        dismissed[i.id] = i.t;
        // guarda só os últimos 500 dispensados
        const keys = Object.keys(dismissed);
        if (keys.length > 500) keys.sort((a, b) => dismissed[a] - dismissed[b]).slice(0, keys.length - 500).forEach((k) => delete dismissed[k]);
        chrome.storage.local.set({ wtWaitDismissed: dismissed });
      });
      it.append(av, mid, right, ok);
      it.addEventListener("click", () => document.dispatchEvent(new CustomEvent("wt-open-chat", { detail: JSON.stringify({ id: i.id, name: i.name }) })));
      box.appendChild(it);
    });
    panel.appendChild(box);
  }

  new MutationObserver(() => render()).observe(root, { attributes: true, attributeFilter: ["data-wt-waiting-info"] });
  let timer = null;
  new MutationObserver((muts) => {
    if (muts.every((m) => m.target.closest && m.target.closest(".wt-wpanel"))) return;
    clearTimeout(timer);
    timer = setTimeout(render, 300);
  }).observe(document.body, { childList: true, subtree: true });
  setInterval(render, 60000);
})();
