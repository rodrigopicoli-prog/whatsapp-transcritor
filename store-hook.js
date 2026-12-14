// Roda no contexto da própria página (world: MAIN).
// Guarda o texto de cada mensagem assim que ela chega, para mostrar depois se o contato apagar.
// Usa os módulos internos do WhatsApp Web; se eles mudarem, a extensão continua funcionando
// pela leitura da tela (deleted.js), só que apenas para conversas que você abriu.
(() => {
  if (window.__wtStoreHooked) return;
  window.__wtStoreHooked = true;

  const DELETED_TYPES = ["revoked", "admin_revoke"];

  function send(payload) {
    try { window.postMessage(Object.assign({ __wt: "store" }, payload), "*"); } catch (_) {}
  }

  function req(name) {
    try { return typeof window.require === "function" ? window.require(name) : null; } catch (_) { return null; }
  }

  function chatName(C, remote) {
    try {
      const chat = C.Chat && C.Chat.get(remote);
      return (chat && (chat.formattedTitle || chat.name || (chat.contact && chat.contact.pushname))) || "";
    } catch (_) { return ""; }
  }

  const str = (x) => { try { return x ? String(x._serialized || x) : ""; } catch (_) { return ""; } };
  const shortId = (m) => (m && m.id && (m.id.id || str(m.id))) || "";
  const fromMeById = new Map(); // id curto (o mesmo do data-id na tela) -> enviada por mim?

  function info(C, m) {
    try {
      if (!m || !m.id || !shortId(m)) return null;
      const body = m.type === "chat" ? m.body : m.caption || "";
      const remote = str(m.id.remote);
      let from = "";
      try {
        const s = m.senderObj || (m.author && C.Contact && C.Contact.get(m.author)) || null;
        from = (s && (s.name || s.pushname || s.formattedName)) || m.notifyName || "";
      } catch (_) {}
      return {
        id: shortId(m),
        full: str(m.id),
        fromMe: !!m.id.fromMe,
        type: m.type,
        body: body || "",
        t: m.t || Math.floor(Date.now() / 1000),
        chat: remote || "",
        chatName: chatName(C, remote),
        from
      };
    } catch (_) { return null; }
  }

  function save(C, m) {
    try { if (m && m.id) fromMeById.set(shortId(m), !!m.id.fromMe); } catch (_) {}
    if (!m || DELETED_TYPES.includes(m.type)) return;
    if (m.id && m.id.fromMe) return; // só mensagens recebidas
    const i = info(C, m);
    if (!i) return;
    if (!i.body && !["image", "video", "ptt", "audio", "document", "sticker"].includes(i.type)) return;
    send({ kind: "msg", msg: i });
  }

  function attach() {
    if (window.__wtStoreAttached) return true;
    const C = req("WAWebCollections");
    const Msg = C && C.Msg;
    if (!Msg || typeof Msg.on !== "function") return false;

    try {
      const all = typeof Msg.getModelsArray === "function" ? Msg.getModelsArray() : Msg.models || [];
      all.forEach((m) => save(C, m));
    } catch (_) {}

    window.__wtStoreAttached = true;
    Msg.on("add", (m) => save(C, m));
    Msg.on("change:type", (m) => {
      try {
        if (DELETED_TYPES.includes(m.type) && m.id && !m.id.fromMe) {
          send({ kind: "revoked", id: shortId(m), chatName: chatName(C, str(m.id.remote)) });
        }
      } catch (_) {}
    });
    // Marca na tela quem enviou cada mensagem e qual conversa está aberta (as outras partes leem isso).
    const root = document.documentElement;
    setInterval(() => {
      try {
        const chat = C.Chat.getModelsArray().find((c) => c.active);
        const id = chat ? str(chat.id) : "";
        if (root.dataset.wtChat !== id) {
          root.dataset.wtChat = id;
          root.dataset.wtChatName = chat ? chat.formattedTitle || chat.name || "" : "";
        }
        document.querySelectorAll("#main [data-id]:not([data-wt-me])").forEach((row) => {
          const v = fromMeById.get(row.getAttribute("data-id"));
          if (v !== undefined) row.setAttribute("data-wt-me", v ? "1" : "0");
        });
      } catch (_) {}
    }, 700);

    // ---------- conversas fixadas pela extensão (chatpins.js) ----------
    function lastPreview(ch) {
      try {
        const arr = ch.msgs && (typeof ch.msgs.getModelsArray === "function" ? ch.msgs.getModelsArray() : ch.msgs.models);
        const m = arr && arr[arr.length - 1];
        if (!m) return "";
        const lbl = { image: "📷 Foto", video: "🎥 Vídeo", ptt: "🎤 Áudio", audio: "🎤 Áudio", document: "📄 Documento", sticker: "Figurinha", revoked: "🚫 Mensagem apagada" };
        const txt = m.type === "chat" ? m.body : m.caption || lbl[m.type] || "";
        return (m.id && m.id.fromMe ? "Você: " : "") + String(txt || "").slice(0, 120);
      } catch (_) { return ""; }
    }
    function pic(ch) {
      try {
        const t = (C.ProfilePicThumb && C.ProfilePicThumb.get(ch.id)) || ch.contact && ch.contact.profilePicThumb;
        return (t && (t.eurl || t.imgFull || t.img)) || "";
      } catch (_) { return ""; }
    }
    function findChat(p) {
      const all = C.Chat.getModelsArray();
      return (p.id && all.find((c) => str(c.id) === p.id)) || (p.name && all.find((c) => (c.formattedTitle || c.name) === p.name)) || null;
    }
    let lastInfo = "";
    setInterval(() => {
      try {
        const want = JSON.parse(root.dataset.wtPinned || "[]");
        const info = want.map((p) => {
          const ch = findChat(p);
          if (!ch) return { key: p.id || p.name, name: p.name, missing: true };
          return { key: p.id || p.name, id: str(ch.id), name: ch.formattedTitle || ch.name || p.name, unread: ch.unreadCount || 0, t: ch.t || 0, preview: lastPreview(ch), pic: pic(ch), active: !!ch.active };
        });
        const j = JSON.stringify(info);
        if (j !== lastInfo) { lastInfo = j; root.dataset.wtPinnedInfo = j; }
      } catch (_) {}
    }, 1000);
    document.addEventListener("wt-open-chat", async (e) => {
      try {
        const ch = findChat(JSON.parse(e.detail));
        if (!ch) return;
        const Cmd = req("WAWebCmd").Cmd;
        try { await Cmd.openChatBottom({ chat: ch }); } catch (_) { await Cmd.openChatBottom(ch); }
      } catch (err) { console.debug("[Transcritor] não abriu a conversa", err); }
    });

    // ---------- "Esperando você": conversas cuja última mensagem é do contato (waiting.js) ----------
    const REAL = ["chat", "ptt", "audio", "image", "video", "document", "sticker", "location", "vcard", "multi_vcard", "poll_creation", "list", "interactive", "album"];
    const LBL = { image: "📷 Foto", video: "🎥 Vídeo", ptt: "🎤 Áudio", audio: "🎤 Áudio", document: "📄 Documento", sticker: "Figurinha", location: "📍 Localização", vcard: "👤 Contato", multi_vcard: "👤 Contatos", poll_creation: "📊 Enquete", album: "📷 Fotos" };
    function lastReal(ch) {
      try {
        const arr = typeof ch.msgs.getModelsArray === "function" ? ch.msgs.getModelsArray() : ch.msgs.models || [];
        for (let i = arr.length - 1; i >= 0; i--) if (REAL.includes(arr[i].type) || arr[i].type === "revoked") return arr[i];
      } catch (_) {}
      return null;
    }
    let lastWait = "";
    setInterval(() => {
      try {
        let cfg = {};
        try { cfg = JSON.parse(root.dataset.wtWaitCfg || "{}"); } catch (_) {}
        if (cfg.off) { if (root.dataset.wtWaitingInfo !== "[]") root.dataset.wtWaitingInfo = "[]"; return; }
        const maxAge = (cfg.days || 7) * 86400;
        const now = Date.now() / 1000;
        const out = [];
        C.Chat.getModelsArray().forEach((ch) => {
          const id = str(ch.id);
          if (!id || /@g\.us$|@newsletter$|@broadcast$|^status@|@bot$/.test(id) || ch.archive) return;
          if (ch.isSelf || /\(você\)$/.test(ch.formattedTitle || "")) return;
          const m = lastReal(ch);
          if (!m || !m.id || m.id.fromMe || m.type === "revoked") return;
          if (!m.t || now - m.t > maxAge) return;
          const txt = m.type === "chat" ? m.body : m.caption || LBL[m.type] || "";
          out.push({ id, name: ch.formattedTitle || ch.name || id.split("@")[0], t: m.t, preview: String(txt || "").slice(0, 120), unread: ch.unreadCount || 0, pic: pic(ch), active: !!ch.active });
        });
        out.sort((a, b) => a.t - b.t); // quem espera há mais tempo primeiro
        const j = JSON.stringify(out);
        if (j !== lastWait) { lastWait = j; root.dataset.wtWaitingInfo = j; }
      } catch (_) {}
    }, 1500);
    console.debug("[Transcritor] guardando mensagens recebidas para recuperar apagadas");
    return true;
  }

  // Tenta por até 4 min enquanto o WhatsApp carrega; liga uma vez só.
  let tries = 0;
  let attached = false;
  (function retry() {
    if (attached) return;
    try { attached = attach(); } catch (e) { attached = false; }
    if (!attached && ++tries < 120) setTimeout(retry, 2000);
  })();
})();
