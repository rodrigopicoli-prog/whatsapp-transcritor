// Envia o áudio ao serviço de transcrição escolhido (roda no service worker, sem bloqueio de CORS).
const PROVIDERS = {
  groq: {
    url: "https://api.groq.com/openai/v1/audio/transcriptions",
    model: "whisper-large-v3-turbo"
  },
  openai: {
    url: "https://api.openai.com/v1/audio/transcriptions",
    model: "gpt-4o-mini-transcribe"
  }
};

function fromBase64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function transcribe({ audio, mime }) {
  const s = await chrome.storage.sync.get(["provider", "apiKey", "model", "language"]);
  const p = PROVIDERS[s.provider || "groq"];
  if (!s.apiKey) throw new Error("Configure sua chave de API clicando no ícone da extensão.");

  const type = (mime || "audio/ogg").split(";")[0];
  const ext = type.includes("mp4") || type.includes("m4a") ? "m4a" : type.includes("mpeg") ? "mp3" : "ogg";
  const form = new FormData();
  form.append("file", new Blob([fromBase64(audio)], { type }), "audio." + ext);
  form.append("model", s.model || p.model);
  form.append("language", s.language || "pt");
  form.append("response_format", "json");

  const r = await fetch(p.url, {
    method: "POST",
    headers: { Authorization: "Bearer " + s.apiKey },
    body: form
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data.error && data.error.message) || "Erro " + r.status + " no serviço de transcrição.");
  return data.text || "";
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "transcribe") {
    transcribe(msg)
      .then((text) => sendResponse({ ok: true, text }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
});

// ---------- atualização pelo GitHub ----------
const REPO_RAW = "https://raw.githubusercontent.com/rodrigopicoli-prog/whatsapp-transcritor/main/manifest.json";
const HOST = "net.picoli.transcritor_updater";

function newer(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

async function checkUpdate() {
  const current = chrome.runtime.getManifest().version;
  try {
    const r = await fetch(REPO_RAW + "?t=" + Date.now(), { cache: "no-store" });
    const latest = (await r.json()).version;
    const has = newer(latest, current);
    await chrome.storage.local.set({ wtUpdate: { current, latest, has, checkedAt: Date.now() } });
    chrome.action.setBadgeText({ text: has ? "↑" : "" });
    if (has) chrome.action.setBadgeBackgroundColor({ color: "#25d366" });
    return { ok: true, current, latest, has };
  } catch (e) {
    return { ok: false, current, error: "Sem conexão com o GitHub." };
  }
}

function runUpdate() {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendNativeMessage(HOST, { cmd: "update" }, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, noHost: true, error: chrome.runtime.lastError.message });
        } else resolve(res || { ok: false, error: "Sem resposta do atualizador." });
      });
    } catch (e) {
      resolve({ ok: false, noHost: true, error: e.message });
    }
  });
}

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg && msg.type === "checkUpdate") { checkUpdate().then(sendResponse); return true; }
  if (msg && msg.type === "runUpdate") {
    runUpdate().then(async (res) => {
      sendResponse(res);
      if (res && res.ok) {
        await chrome.storage.local.set({ wtJustUpdated: true });
        setTimeout(() => chrome.runtime.reload(), 400); // recarrega a extensão com os arquivos novos
      }
    });
    return true;
  }
});

// Depois de atualizar: recarrega as abas do WhatsApp Web para usar a versão nova.
chrome.runtime.onInstalled.addListener(async () => {
  const { wtJustUpdated } = await chrome.storage.local.get("wtJustUpdated");
  if (wtJustUpdated) {
    await chrome.storage.local.remove("wtJustUpdated");
    const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
    tabs.forEach((t) => chrome.tabs.reload(t.id));
  }
  chrome.alarms.create("wtCheckUpdate", { periodInMinutes: 360 });
  checkUpdate();
});
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create("wtCheckUpdate", { periodInMinutes: 360 });
  checkUpdate();
});
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "wtCheckUpdate") checkUpdate(); });
