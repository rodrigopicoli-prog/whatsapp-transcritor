// Etiquetas das listas do WhatsApp na lista de conversas.
// O WhatsApp Web não mostra a que listas cada conversa pertence, então a extensão aprende:
// com um filtro de lista ativo, guarda quem aparece nele (botão "Ler lista" faz a leitura completa).
(() => {
  const BUILTIN = ["tudo", "todas", "não lidas", "nao lidas", "favoritas", "grupos", "comunidades",
    "contatos", "all", "unread", "favorites", "favourites", "groups", "communities", "contacts"];
  const PALETTE = ["#25a35a", "#2e86de", "#e67e22", "#8e44ad", "#c0392b", "#16a085", "#d35400", "#2c3e50", "#b7950b", "#e84393"];

  const MAIN_MENU_RE = /^(mudar lista|change list|arquivar|desarquivar|reativar|silenciar|desativar notifica|fixar|desafixar|marcar como|adicionar aos favoritos|remover dos favoritos|bloquear|desbloquear|limpar conversa|apagar conversa|denunciar|sair do grupo|dados|archive|unarchive|mute|unmute|pin|unpin|mark as|add to favo|remove from favo|block|unblock|clear chat|delete chat|report|exit group)\b/i;
  let lists = {}; // nome da lista -> [nomes das conversas]
  let show = true;
  let reading = false;

  chrome.storage.local.get(["wtLists", "wtShowTags"], (r) => {
    lists = r.wtLists || {};
    show = r.wtShowTags !== false;
    cleanLists();
    tick();
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area !== "local") return;
    if (c.wtLists) lists = c.wtLists.newValue || {};
    if (c.wtShowTags) show = c.wtShowTags.newValue !== false;
    if (c.wtLists || c.wtShowTags) renderTags();
  });

  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => chrome.storage.local.set({ wtLists: lists }), 500);
  }

  // ---------- localizar elementos ----------
  function chatPane() {
    return (
      document.querySelector("#pane-side") ||
      [...document.querySelectorAll("[aria-label]")].find((e) => /lista de conversas|chat list/i.test(e.getAttribute("aria-label")))
    );
  }

  function scroller(pane) {
    let el = pane;
    while (el && el !== document.body) {
      if (el.scrollHeight > el.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
      el = el.parentElement;
    }
    return [...pane.querySelectorAll("*")].find(
      (e) => e.scrollHeight > e.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(e).overflowY)
    ) || pane;
  }

  function rows(pane) {
    let r = pane.querySelectorAll('[role="listitem"]');
    if (!r.length) r = pane.querySelectorAll('[role="row"]');
    return [...r];
  }

  function chatName(row) {
    const t = row.querySelector("span[title]");
    if (t && t.getAttribute("title").trim()) return t.getAttribute("title").trim();
    const d = row.querySelector('span[dir="auto"]');
    return d ? d.textContent.trim() : null;
  }

  const isBuiltin = (label) => BUILTIN.some((b) => label.toLowerCase().startsWith(b));

  // Nome de lista válido (não é ícone, botão do menu ou filtro padrão).
  function validListName(n) {
    return !!n && n.length <= 60 && !/^ic-|^wds-|expand-more|^[a-z]+(-[a-z]+)+$/.test(n) &&
      !/^(nova lista|new list|criar lista|create list|mudar lista|change list|cancelar|cancel|salvar|save|ok)$/i.test(n) &&
      !/transcrev|transcri|copiar|copiado|📝|↻/i.test(n) &&
      !isBuiltin(n) && !MAIN_MENU_RE.test(n);
  }

  function cleanLists() {
    let changed = false;
    for (const k of Object.keys(lists)) {
      if (!validListName(k)) { delete lists[k]; changed = true; }
    }
    if (changed) chrome.storage.local.set({ wtLists: lists });
  }

  function filterChips() {
    const all = [...document.querySelectorAll('button,[role="tab"],[role="button"]')];
    const tudo = all.find((b) => /^(tudo|all)$/i.test(b.textContent.trim()));
    if (!tudo) return [];
    // Sobe até o container que tem mais de um filtro.
    let bar = tudo.parentElement;
    for (let i = 0; i < 6 && bar; i++, bar = bar.parentElement) {
      const n = bar.querySelectorAll('button,[role="tab"],[role="button"]').length;
      if (n >= 2 && bar.textContent.length < 600) break;
    }
    if (!bar) return [];
    return [...bar.querySelectorAll('button,[role="tab"],[role="button"]')].filter(
      (b) => b.textContent.trim() && b.textContent.trim().length < 40
    );
  }

  // 1º: o campo de busca vira "Pesquisar em <lista>…" quando há uma lista filtrada.
  const SEARCH_RE = /(?:pesquisar em|buscar em|search in|search)\s+(.+?)\s*(?:…|\.\.\.)?\s*$/i;
  function listFromSearch() {
    const boxes = document.querySelectorAll('input, [contenteditable="true"], [role="textbox"]');
    for (const b of boxes) {
      const cands = [
        b.getAttribute("placeholder"), b.getAttribute("aria-label"),
        b.getAttribute("aria-placeholder"), b.getAttribute("data-placeholder"), b.getAttribute("title")
      ];
      let p = b.parentElement;
      for (let i = 0; i < 3 && p; i++, p = p.parentElement) {
        const t = p.textContent.trim();
        if (t && t.length < 80) cands.push(t);
      }
      for (const c of cands) {
        const m = c && c.trim().match(SEARCH_RE);
        if (m && !/^(ou|or)\b/i.test(m[1])) return m[1].trim();
      }
    }
    return null;
  }

  function activeList() {
    let label = listFromSearch();
    if (!label) {
      const sel = filterChips().find((b) =>
        ["aria-selected", "aria-pressed", "aria-checked"].some((a) => b.getAttribute(a) === "true")
      );
      label = sel && sel.textContent.trim();
    }
    return validListName(label) ? label : null;
  }

  // ---------- aprender ----------
  let current = null, since = 0;
  function learnVisible() {
    const name = activeList();
    if (name !== current) { current = name; since = Date.now(); if (name) setTimeout(tick, 1600); }
    updateReadButton(name);
    if (!name || reading || Date.now() - since < 1500) return;
    const pane = chatPane();
    if (!pane) return;
    const set = new Set(lists[name] || []);
    const before = set.size;
    rows(pane).forEach((r) => { const n = chatName(r); if (n) set.add(n); });
    if (set.size !== before) { lists[name] = [...set]; save(); }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function readFullList(name, btn) {
    const pane = chatPane();
    if (!pane) return;
    const sc = scroller(pane);
    reading = true;
    const found = new Set();
    sc.scrollTop = 0;
    await sleep(600);
    let stuck = 0, last = -1;
    while (stuck < 3) {
      rows(pane).forEach((r) => { const n = chatName(r); if (n) found.add(n); });
      btn.textContent = "Lendo… " + found.size + " conversas";
      sc.scrollTop += Math.max(200, sc.clientHeight * 0.7);
      await sleep(450);
      if (sc.scrollTop === last) stuck++; else stuck = 0;
      last = sc.scrollTop;
    }
    rows(pane).forEach((r) => { const n = chatName(r); if (n) found.add(n); });
    sc.scrollTop = 0;
    lists[name] = [...found];
    chrome.storage.local.set({ wtLists: lists });
    reading = false;
    btn.textContent = "✓ " + found.size + " conversas em \"" + name + "\"";
    setTimeout(() => updateReadButton(activeList(), true), 2500);
  }

  let readBtn = null;
  function updateReadButton(name, force) {
    if (!readBtn) {
      readBtn = document.createElement("button");
      readBtn.className = "wt-read-list";
      readBtn.addEventListener("click", () => {
        const n = activeList();
        if (n && !reading) readFullList(n, readBtn);
      });
      document.body.appendChild(readBtn);
    }
    if (!name) { readBtn.hidden = true; return; }
    const pane = chatPane();
    if (pane) {
      const r = pane.getBoundingClientRect();
      readBtn.style.left = r.left + r.width / 2 + "px";
      readBtn.style.top = Math.max(r.bottom - 56, r.top) + "px";
    }
    readBtn.hidden = false;
    if (!reading && (force || readBtn.dataset.list !== name)) {
      readBtn.dataset.list = name;
      readBtn.textContent = "🏷️ Ler lista \"" + name + "\" (" + (lists[name] || []).length + ")";
    }
  }

  // ---------- acompanhar "Mudar lista" ----------
  // Sabe de qual conversa é o menu (última linha clicada na coluna, ou a conversa aberta)
  // e, ao clicar numa lista do submenu, marca/desmarca conforme o ✓ que ela tinha antes.
  const NEW_LIST_RE = /nova lista|new list|criar lista|create list/i;
  const CHANGE_LIST_RE = /^(mudar lista|change list|alterar lista|adicionar à lista|adicionar a lista|add to list)/i;
  let changeListAt = 0; // quando o usuário abriu/passou por "Mudar lista"
  let menuChat = null; // { name, at }

  function openChatName() {
    const main = document.querySelector("#main") || document.querySelector('[data-testid="conversation-panel-wrapper"]');
    const h = main && main.querySelector("header");
    if (!h) return null;
    const t = h.querySelector("span[title]") || h.querySelector('span[dir="auto"]');
    return t ? (t.getAttribute("title") || t.textContent).trim() : null;
  }

  function rememberRow(e) {
    const pane = chatPane();
    if (!pane || !e.target.closest || !pane.contains(e.target)) return;
    const row = e.target.closest('[role="listitem"],[role="row"]');
    const n = row && chatName(row);
    if (n) menuChat = { name: n, at: Date.now() };
  }
  document.addEventListener("pointerdown", rememberRow, true);

  function touchesChangeList(e) {
    let el = e.target;
    for (let i = 0; i < 5 && el && el !== document.body; i++, el = el.parentElement) {
      const t = (el.textContent || "").trim();
      if (t.length > 40) break;
      if (CHANGE_LIST_RE.test(t)) { changeListAt = Date.now(); return; }
    }
  }
  document.addEventListener("pointerover", touchesChangeList, true);
  document.addEventListener("pointerdown", touchesChangeList, true);
  document.addEventListener("contextmenu", rememberRow, true);

  function listMenuItem(target) {
    if (!target.closest) return null;
    // Só vale logo depois de abrir "Mudar lista", e nunca na coluna de conversas ou na barra de filtros.
    if (Date.now() - changeListAt > 30000) return null;
    if (target.closest(".wt-box,.wt-tags,.wt-read-list,#main,footer,header")) return null;
    const pane = chatPane();
    if (pane && pane.contains(target)) return null;
    if (filterChips().some((c) => c.contains(target) || target.contains(c))) return null;
    let item = target.closest('[role^="menuitem"],[role="option"],li,[role="button"],button');
    if (!item) return null;
    // Container do submenu = ancestral que tem "Nova lista".
    let box = item.parentElement;
    for (let i = 0; i < 8 && box; i++, box = box.parentElement) {
      if (NEW_LIST_RE.test(box.textContent) && box.textContent.length < 1500) break;
    }
    if (!box || box === document.body) return null;
    const label = item.textContent.trim();
    if (!validListName(label)) return null;
    const siblings = [...box.querySelectorAll('[role^="menuitem"],[role="option"],li,[role="button"],button')]
      .filter((x) => x.textContent.trim() && x.textContent.trim().length <= 60);
    return { item, label, siblings };
  }

  function isChecked(item, siblings) {
    if (item.getAttribute("aria-checked") === "true" || item.getAttribute("aria-selected") === "true") return true;
    if (item.querySelector('[aria-checked="true"],[data-icon*="check"]')) return true;
    // O ✓ é um ícone: marcado = tem ícone que as outras listas não têm.
    const withIcon = siblings.filter((x) => x.querySelector("svg,img,[data-icon]")).length;
    return !!item.querySelector("svg,img,[data-icon]") && withIcon < siblings.length - 1;
  }

  document.addEventListener("pointerdown", (e) => {
    if (Date.now() - changeListAt > 30000) return;
    const m = listMenuItem(e.target);
    if (!m) {
      console.log("[Transcritor/listas] clique após 'Mudar lista' não reconhecido como lista:",
        (e.target.textContent || "").trim().slice(0, 40));
      return;
    }
    let chat = menuChat && Date.now() - menuChat.at < 60000 ? menuChat.name : null;
    if (!chat) chat = openChatName();
    const wasChecked = isChecked(m.item, m.siblings);
    if (!chat) { console.log("[Transcritor/listas] lista", m.label, "clicada, mas não identifiquei a conversa"); return; }
    const set = new Set(lists[m.label] || []);
    if (wasChecked) set.delete(chat); else set.add(chat);
    lists[m.label] = [...set];
    chrome.storage.local.set({ wtLists: lists });
    console.log("[Transcritor/listas]", wasChecked ? "removido de" : "adicionado a", m.label + ":", chat);
    renderTags();
  }, true);

  // ---------- mostrar etiquetas ----------
  function color(name) {
    let h = 0;
    for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  function renderTags() {
    const pane = chatPane();
    if (!pane) return;
    for (const row of rows(pane)) {
      const n = chatName(row);
      const tags = show && n ? Object.keys(lists).filter((l) => (lists[l] || []).includes(n)) : [];
      const key = tags.join("|");
      let box = row.querySelector(":scope > .wt-tags");
      if (box && box.dataset.key === key) continue;
      if (!tags.length) { if (box) box.remove(); continue; }
      if (!box) {
        box = document.createElement("div");
        box.className = "wt-tags";
        if (getComputedStyle(row).position === "static") row.style.position = "relative";
        row.appendChild(box);
      }
      box.dataset.key = key;
      box.replaceChildren(...tags.map((t) => {
        const s = document.createElement("span");
        s.className = "wt-tag";
        s.textContent = t;
        s.style.background = color(t);
        return s;
      }));
    }
  }

  let lastLog = "";
  function tick() {
    learnVisible();
    renderTags();
    const pane = chatPane();
    const info = "lista ativa: " + activeList() + ", conversas visíveis: " + (pane ? rows(pane).length : "painel não achado") +
      ", filtros: " + filterChips().map((b) => b.textContent.trim()).join(" / ");
    if (info !== lastLog) { lastLog = info; console.debug("[Transcritor/listas]", info); }
  }

  let timer = null;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(tick, 250); })
    .observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-selected", "aria-pressed", "aria-checked"] });
  setInterval(tick, 2000);
})();
