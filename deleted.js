// Mensagens apagadas: guarda o texto das mensagens recebidas e, quando o contato apaga,
// mostra embaixo do aviso "Esta mensagem foi apagada" o que estava escrito.
(() => {
  const DELETED_RE = /^\s*(🚫\s*)?(esta mensagem foi apagada|mensagem apagada|essa mensagem foi apagada|this message was deleted)/i;
  const KEEP_DAYS = 30;
  const TYPE_LABEL = { image: "📷 Foto", video: "🎥 Vídeo", ptt: "🎤 Áudio", audio: "🎤 Áudio", document: "📄 Documento", sticker: "Figurinha" };

  let enabled = true;
  chrome.storage.local.get(["wtShowDeleted"], (r) => { enabled = r.wtShowDeleted !== false; scan(); });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === "local" && c.wtShowDeleted) { enabled = c.wtShowDeleted.newValue !== false; scan(); }
  });

  // ---------- gravação em lote ----------
  let buffer = {};
  let flushTimer = null;
  const known = new Set(); // ids já gravados nesta sessão
  function remember(rec) {
    if (!rec || !rec.id || known.has(rec.id)) return;
    known.add(rec.id);
    buffer["dm:" + rec.id] = rec;
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      const b = buffer; buffer = {};
      chrome.storage.local.set(b);
    }, 800);
  }

  function lookup(id) {
    if (buffer["dm:" + id]) return Promise.resolve(buffer["dm:" + id]);
    return new Promise((res) => chrome.storage.local.get("dm:" + id, (r) => res(r["dm:" + id] || null)));
  }

  // Registro das últimas mensagens apagadas (aparece no popup da extensão).
  async function logDeleted(id, chatName) {
    const rec = await lookup(id);
    chrome.storage.local.get(["wtDeleted"], (r) => {
      const list = (r.wtDeleted || []).filter((d) => d.id !== id);
      list.unshift({
        id,
        chat: chatName || (rec && rec.chatName) || "",
        from: (rec && rec.from) || "",
        body: rec ? rec.body || TYPE_LABEL[rec.type] || "" : "",
        sentAt: rec ? rec.t : null,
        deletedAt: Math.floor(Date.now() / 1000)
      });
      chrome.storage.local.set({ wtDeleted: list.slice(0, 300) });
    });
  }

  // Limpeza diária: apaga o que tem mais de 30 dias.
  chrome.storage.local.get(["wtPrunedAt"], (r) => {
    const now = Date.now();
    if (r.wtPrunedAt && now - r.wtPrunedAt < 86400000) return;
    chrome.storage.local.get(null, (all) => {
      const limit = now / 1000 - KEEP_DAYS * 86400;
      const old = Object.keys(all).filter((k) => k.startsWith("dm:") && (!all[k].t || all[k].t < limit));
      if (old.length) chrome.storage.local.remove(old);
      chrome.storage.local.set({ wtPrunedAt: now });
    });
  });

  // ---------- mensagens vindas do WhatsApp (store-hook.js) ----------
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.__wt !== "store") return;
    const d = e.data;
    if (d.kind === "msg") remember(d.msg);
    else if (d.kind === "revoked") { logDeleted(d.id, d.chatName); setTimeout(scan, 500); }
  });

  // ---------- leitura da tela (reserva, caso o store-hook não funcione) ----------
  function textOf(row) {
    const sel = row.querySelector(".copyable-text .selectable-text, span.selectable-text");
    return sel ? sel.innerText.trim() : "";
  }

  function headerName() {
    const h = document.querySelector("#main header");
    const s = h && h.querySelector("span[dir='auto'], span[title]");
    return s ? (s.getAttribute("title") || s.textContent || "").trim() : "";
  }

  function fmt(t) {
    if (!t) return "";
    const d = new Date(t * 1000);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " +
      d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }

  const isMine = (row, id) => id.startsWith("true_") || row.getAttribute("data-wt-me") === "1";
  function cacheFromDom(row, id) {
    if (known.has(id) || row.getAttribute("data-wt-me") !== "0") return;
    const body = textOf(row);
    if (!body || DELETED_RE.test(body)) return;
    const pre = row.querySelector("[data-pre-plain-text]");
    const preTxt = pre ? pre.getAttribute("data-pre-plain-text") || "" : "";
    const m = preTxt.match(/\]\s*(.+?):\s*$/);
    remember({ id, fromMe: false, type: "chat", body, t: Math.floor(Date.now() / 1000), chat: document.documentElement.dataset.wtChat || "", chatName: document.documentElement.dataset.wtChatName || headerName(), from: m ? m[1] : "" });
  }

  async function showDeleted(row, id) {
    if (row.querySelector(".wt-deleted")) return;
    const rec = await lookup(id);
    if (!rec || row.querySelector(".wt-deleted")) return;
    const box = document.createElement("div");
    box.className = "wt-deleted";
    const label = rec.body || TYPE_LABEL[rec.type] || "(sem texto)";
    const extra = !rec.body ? "" : rec.type !== "chat" && TYPE_LABEL[rec.type] ? TYPE_LABEL[rec.type] + " — " : "";
    box.innerHTML = '<div class="wt-deleted-h">🗑️ Mensagem apagada pelo contato' + (rec.t ? " · enviada " + fmt(rec.t) : "") + "</div>";
    const txt = document.createElement("div");
    txt.className = "wt-deleted-t";
    txt.textContent = extra + label;
    box.appendChild(txt);
    box.addEventListener("click", (e) => e.stopPropagation());
    // Acha o balão: parte do texto "apagada" e sobe até um bloco com largura de balão.
    let bubble = [...row.querySelectorAll("div,span")].reverse().find((d) => DELETED_RE.test(d.innerText || "")) || row;
    while (bubble.parentElement && bubble.parentElement !== row && bubble.parentElement.offsetWidth < 520) bubble = bubble.parentElement;
    bubble.appendChild(box);
    if (!row.dataset.wtLogged) {
      row.dataset.wtLogged = "1";
      chrome.storage.local.get(["wtDeleted"], (r) => {
        if (!(r.wtDeleted || []).some((d) => d.id === id)) logDeleted(id, headerName());
      });
    }
  }

  function scan() {
    const main = document.querySelector("#main");
    if (!main) return;
    main.querySelectorAll("[data-id]").forEach((row) => {
      const id = row.getAttribute("data-id");
      if (!id || isMine(row, id)) return;
      const text = (row.innerText || "").trim();
      if (DELETED_RE.test(text) || DELETED_RE.test(text.split("\n").find((l) => /apagada|deleted/i.test(l)) || "")) {
        if (enabled) showDeleted(row, id);
      } else {
        cacheFromDom(row, id);
      }
    });
    if (!enabled) document.querySelectorAll(".wt-deleted").forEach((b) => b.remove());
  }

  let timer = null;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 400);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  scan();
})();
