// Roda no contexto da própria página (world: MAIN).
// Captura o áudio decodificado que o WhatsApp Web toca, sem depender da API interna dele.
(() => {
  if (window.__wtHooked) return;
  window.__wtHooked = true;

  const blobs = new Map(); // blob: URL -> Blob de áudio
  const origCreate = URL.createObjectURL;
  URL.createObjectURL = function (obj) {
    const url = origCreate.apply(this, arguments);
    try {
      if (obj instanceof Blob && /^audio\//i.test(obj.type || "")) {
        blobs.set(url, obj);
        if (blobs.size > 300) blobs.delete(blobs.keys().next().value);
      }
    } catch (_) {}
    return url;
  };

  // Pedido "armado" pelo content script: o próximo play é só para capturar o áudio (mudo e pausado).
  let armed = null;
  // Evento síncrono (o postMessage chegaria depois do clique no play).
  document.addEventListener("wt-arm", (e) => {
    armed = { id: String(e.detail), at: Date.now() };
  });

  async function report(el, req) {
    const src = el.currentSrc || el.src;
    if (!src) return;
    let blob = blobs.get(src);
    if (!blob && src.startsWith("blob:")) {
      try { blob = await (await fetch(src)).blob(); } catch (_) {}
    }
    if (!blob) return;
    const buf = await blob.arrayBuffer();
    window.postMessage(
      { __wt: "audio", reqId: req ? req.id : null, mime: blob.type || "audio/ogg", buf },
      "*",
      [buf]
    );
  }

  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    const req = armed && Date.now() - armed.at < 20000 ? armed : null;
    if (req) {
      armed = null;
      this.__wtPrevMuted = this.muted;
      this.muted = true;
    }
    const p = origPlay.apply(this, arguments);
    const el = this;
    Promise.resolve(p)
      .catch(() => {})
      .finally(() => {
        if (req) {
          try { el.pause(); el.currentTime = 0; el.muted = el.__wtPrevMuted; } catch (_) {}
        }
        report(el, req);
      });
    return p;
  };
})();
