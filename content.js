// Injeta o botão "Transcrever" nos áudios recebidos e mostra o texto na conversa.
(() => {
  // Detecção dos áudios no WhatsApp Web (ajuste aqui se o WhatsApp mudar o layout).
  // Não depende de classes CSS (que o WhatsApp troca): usa o rótulo acessível do botão de play.
  const PLAY_SEL = [
    'button[aria-label]',
    '[role="button"][aria-label]',
    'span[data-icon="audio-play"]',
    'span[data-icon="ptt-play"]',
    'span[data-icon="audio-play-small"]'
  ].join(",");
  const PLAY_RE = /reproduz|play|ouvir|tocar/i;
  const NOT_PLAY_RE = /v[íi]deo|gif|pausa|pause|chamada|call|status/i;

  function isPlayButton(el) {
    if (el.matches("span[data-icon]")) return true;
    const label = el.getAttribute("aria-label") || "";
    return PLAY_RE.test(label) && !NOT_PLAY_RE.test(label);
  }

  function findPlayButtons(root) {
    return [...root.querySelectorAll(PLAY_SEL)]
      .filter(isPlayButton)
      .map((el) => (el.matches("span[data-icon]") ? el.closest("button,[role=button]") || el : el))
      .filter((el) => !el.closest(".wt-box"));
  }

  // Container da mensagem (linha da conversa).
  function messageOf(btn) {
    return (
      btn.closest("[data-id]") ||
      btn.closest('[role="row"]') ||
      btn.closest('[role="listitem"]') ||
      btn.parentElement?.parentElement?.parentElement?.parentElement ||
      btn.parentElement
    );
  }

  function isOutgoing(msg, anchor) {
    const id = msgId(msg);
    if (id && id.startsWith("true_")) return true;
    if (id && id.startsWith("false_")) return false;
    if (msg.closest(".message-out") || msg.querySelector(".message-out")) return true;
    if (msg.closest(".message-in") || msg.querySelector(".message-in")) return false;
    // Pela posição: balão à direita da linha = enviado por mim.
    const row = msg.closest('[role="row"]') || msg;
    const r = row.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    if (r.width > a.width * 1.3) return a.left + a.width / 2 > r.left + r.width / 2;
    return false;
  }

  let settings = { auto: false };
  chrome.storage.sync.get(["auto"], (s) => Object.assign(settings, s));
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === "sync" && c.auto) settings.auto = c.auto.newValue;
  });

  const pending = new Map(); // reqId -> resolve
  let lastManualPlay = null; // { msg, at }

  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.__wt !== "audio") return;
    const { reqId, mime, buf } = e.data;
    if (reqId && pending.has(reqId)) {
      pending.get(reqId)({ mime, buf });
      pending.delete(reqId);
    } else if (!reqId && settings.auto && lastManualPlay && Date.now() - lastManualPlay.at < 15000) {
      const msg = lastManualPlay.msg;
      lastManualPlay = null;
      const box = msg.querySelector(".wt-box");
      if (box && box.dataset.state !== "done" && box.dataset.state !== "busy") {
        runTranscription(msg, box, { mime, buf });
      }
    }
  });

  // Áudio tocado manualmente pelo usuário (para o modo automático).
  document.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted || !e.target.closest) return;
      const btn = e.target.closest(PLAY_SEL);
      if (!btn || btn.closest(".wt-box") || !isPlayButton(btn)) return;
      const msg = messageOf(btn);
      if (msg && msg.querySelector(".wt-box")) lastManualPlay = { msg, at: Date.now() };
    },
    true
  );

  function msgId(msg) {
    const el = msg.closest("[data-id]") || msg.querySelector("[data-id]");
    return el ? el.getAttribute("data-id") : null;
  }

  function playButtonOf(msg) {
    return findPlayButtons(msg)[0] || null;
  }

  function anchorOf(msg, playBtn) {
    let el = playBtn;
    while (el && el !== msg && el.parentElement && el.offsetWidth < 180) el = el.parentElement;
    return el && el !== msg ? el : null;
  }

  function setBox(box, state, text) {
    box.dataset.state = state;
    const out = box.querySelector(".wt-text");
    const btn = box.querySelector(".wt-btn");
    btn.disabled = state === "busy";
    btn.textContent = state === "busy" ? "Transcrevendo…" : state === "done" ? "↻ Transcrever de novo" : "📝 Transcrever";
    out.textContent = text || "";
    out.hidden = !text;
    box.querySelector(".wt-copy").hidden = state !== "done";
  }

  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  function captureAudio(msg) {
    const btn = playButtonOf(msg);
    if (!btn) return Promise.reject(new Error("Botão de play não encontrado."));
    const reqId = Math.random().toString(36).slice(2);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        pending.delete(reqId);
        reject(new Error("Não consegui obter o áudio. Toque o áudio uma vez e tente de novo."));
      }, 20000);
      pending.set(reqId, (r) => { clearTimeout(t); resolve(r); });
      document.dispatchEvent(new CustomEvent("wt-arm", { detail: reqId }));
      btn.click();
    });
  }

  async function runTranscription(msg, box, audio) {
    setBox(box, "busy", "");
    try {
      if (!audio) audio = await captureAudio(msg);
      const res = await chrome.runtime.sendMessage({
        type: "transcribe",
        audio: toBase64(audio.buf),
        mime: audio.mime
      });
      if (!res || !res.ok) throw new Error((res && res.error) || "Falha na transcrição.");
      const text = res.text.trim() || "(áudio sem fala reconhecível)";
      setBox(box, "done", text);
      const id = msgId(msg);
      if (id) chrome.storage.local.set({ ["tx:" + id]: text });
    } catch (err) {
      setBox(box, "error", "⚠️ " + (err.message || err));
    }
  }

  function decorate(playBtn) {
    const msg = messageOf(playBtn);
    if (!msg || msg.querySelector(".wt-box") || msg.dataset.wtSkip) return false;
    const anchor = anchorOf(msg, playBtn) || playBtn;
    if (isOutgoing(msg, anchor)) {
      msg.dataset.wtSkip = "1";
      return false;
    }

    const box = document.createElement("div");
    box.className = "wt-box";
    box.innerHTML =
      '<div class="wt-actions"><button class="wt-btn" type="button"></button>' +
      '<button class="wt-copy" type="button" title="Copiar texto">Copiar</button></div>' +
      '<div class="wt-text" hidden></div>';
    box.addEventListener("click", (e) => e.stopPropagation());
    box.querySelector(".wt-btn").addEventListener("click", () => runTranscription(msg, box));
    box.querySelector(".wt-copy").addEventListener("click", (e) => {
      navigator.clipboard.writeText(box.querySelector(".wt-text").textContent);
      e.target.textContent = "Copiado!";
      setTimeout(() => (e.target.textContent = "Copiar"), 1500);
    });

    if (anchor !== playBtn) anchor.insertAdjacentElement("afterend", box);
    else msg.appendChild(box);
    setBox(box, "idle", "");

    const id = msgId(msg);
    if (id) {
      chrome.storage.local.get("tx:" + id, (r) => {
        if (r["tx:" + id]) setBox(box, "done", r["tx:" + id]);
      });
    }
    return true;
  }

  let lastLog = "";
  function scan() {
    const btns = findPlayButtons(document);
    let added = 0;
    btns.forEach((b) => { if (decorate(b)) added++; });
    const info = btns.length + " botões de play, " + document.querySelectorAll(".wt-box").length + " com transcrição";
    if (info !== lastLog) {
      lastLog = info;
      console.debug("[Transcritor]", info, btns.map((b) => b.getAttribute("aria-label")));
    }
  }

  let timer = null;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 300);
  }).observe(document.body, { childList: true, subtree: true });
  scan();
})();
