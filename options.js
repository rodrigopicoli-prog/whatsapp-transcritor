const DEFAULT_MODEL = { groq: "whisper-large-v3-turbo", openai: "gpt-4o-mini-transcribe" };
const HELP = {
  groq: "Crie a chave em console.groq.com/keys",
  openai: "Crie a chave em platform.openai.com/api-keys"
};
const $ = (id) => document.getElementById(id);

function refresh() {
  const p = $("provider").value;
  $("model").placeholder = DEFAULT_MODEL[p];
  $("keyHelp").textContent = HELP[p];
}

chrome.storage.sync.get(["provider", "apiKey", "model", "language", "auto"], (s) => {
  $("provider").value = s.provider || "groq";
  $("apiKey").value = s.apiKey || "";
  $("model").value = s.model || "";
  $("language").value = s.language || "pt";
  $("auto").checked = !!s.auto;
  refresh();
});

$("provider").addEventListener("change", refresh);

$("save").addEventListener("click", () => {
  chrome.storage.sync.set(
    {
      provider: $("provider").value,
      apiKey: $("apiKey").value.trim(),
      model: $("model").value.trim(),
      language: $("language").value.trim() || "pt",
      auto: $("auto").checked
    },
    () => {
      $("status").textContent = "Salvo! Recarregue o WhatsApp Web se ele já estiver aberto.";
    }
  );
});

function showLists() {
  chrome.storage.local.get(["wtLists", "wtShowTags"], (r) => {
    $("showTags").checked = r.wtShowTags !== false;
    const l = r.wtLists || {};
    const names = Object.keys(l).sort();
    $("lists").innerHTML = "";
    if (!names.length) $("lists").innerHTML = "<li><small>Nenhuma lista lida ainda.</small></li>";
    names.forEach((n) => {
      const li = document.createElement("li");
      li.textContent = n + " — " + l[n].length + " conversas";
      $("lists").appendChild(li);
    });
  });
}
showLists();
$("showTags").addEventListener("change", () => chrome.storage.local.set({ wtShowTags: $("showTags").checked }));
$("clearLists").addEventListener("click", () => {
  if (confirm("Apagar todas as listas lidas?")) chrome.storage.local.set({ wtLists: {} }, showLists);
});

// ---------- mensagens apagadas ----------
function showDeleted() {
  chrome.storage.local.get(["wtDeleted", "wtShowDeleted"], (r) => {
    $("showDeleted").checked = r.wtShowDeleted !== false;
    const list = r.wtDeleted || [];
    const ul = $("deleted");
    ul.innerHTML = "";
    if (!list.length) ul.innerHTML = "<li><small>Nenhuma mensagem apagada ainda.</small></li>";
    list.slice(0, 50).forEach((d) => {
      const li = document.createElement("li");
      const when = new Date(d.deletedAt * 1000).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      li.textContent = when + " · " + (d.chat || d.from || "?") + ": " + (d.body || "(texto não guardado)");
      li.style.marginBottom = "4px";
      ul.appendChild(li);
    });
  });
}
showDeleted();
$("showDeleted").addEventListener("change", () => chrome.storage.local.set({ wtShowDeleted: $("showDeleted").checked }));
$("clearDeleted").addEventListener("click", () => {
  if (confirm("Limpar a lista de mensagens apagadas?")) chrome.storage.local.set({ wtDeleted: [] }, showDeleted);
});

// ---------- fixar conversas ----------
chrome.storage.local.get(["wtChatPinsOn", "wtChatPins"], (r) => {
  $("pinsOn").checked = r.wtChatPinsOn !== false;
  const p = r.wtChatPins || [];
  $("pinsInfo").textContent = p.length ? p.length + " conversas fixadas: " + p.map((x) => x.name).join(", ") : "Nenhuma conversa fixada ainda.";
});
$("pinsOn").addEventListener("change", () => chrome.storage.local.set({ wtChatPinsOn: $("pinsOn").checked }));

// ---------- atualização pelo GitHub ----------
const INSTALL_CMD = /Win/i.test(navigator.platform)
  ? "No PowerShell: irm https://raw.githubusercontent.com/rodrigopicoli-prog/whatsapp-transcritor/main/updater/setup-windows.ps1 | iex"
  : "No Terminal: cd ~/Projetos && git clone https://github.com/rodrigopicoli-prog/whatsapp-transcritor.git && bash whatsapp-transcritor/updater/install-mac.sh";
$("ver").textContent = chrome.runtime.getManifest().version;
function showUpd(r) {
  $("updBtn").hidden = true;
  if (!r || !r.ok) { $("updText").innerHTML = "Versão <b>" + chrome.runtime.getManifest().version + "</b> · " + ((r && r.error) || "não consegui verificar"); return; }
  if (r.has) {
    $("updText").innerHTML = "Versão <b>" + r.current + "</b> · nova versão <b>" + r.latest + "</b> disponível";
    $("updBtn").hidden = false;
  } else {
    $("updText").innerHTML = "Versão <b>" + r.current + "</b> · ✅ atualizada";
  }
}
function check() {
  $("updMsg").textContent = "";
  chrome.runtime.sendMessage({ type: "checkUpdate" }, showUpd);
}
check();
$("checkBtn").addEventListener("click", check);
$("updBtn").addEventListener("click", () => {
  $("updBtn").disabled = true;
  $("updBtn").textContent = "Atualizando…";
  chrome.runtime.sendMessage({ type: "runUpdate" }, (r) => {
    if (r && r.ok) {
      $("updMsg").textContent = "✅ Atualizado! A extensão e o WhatsApp Web vão recarregar.";
      return;
    }
    $("updBtn").disabled = false;
    $("updBtn").textContent = "⬇️ Atualizar agora";
    $("updMsg").textContent = r && r.noHost
      ? "O atualizador ainda não está instalado neste computador. Rode uma vez:\n" + INSTALL_CMD
      : "Não deu certo: " + ((r && r.error) || "erro desconhecido");
  });
});

// ---------- esperando você ----------
chrome.storage.local.get(["wtWaitOn", "wtWaitDays"], (r) => {
  $("waitOn").checked = r.wtWaitOn !== false;
  $("waitDays").value = String(r.wtWaitDays || 7);
});
$("waitOn").addEventListener("change", () => chrome.storage.local.set({ wtWaitOn: $("waitOn").checked }));
$("waitDays").addEventListener("change", () => chrome.storage.local.set({ wtWaitDays: Number($("waitDays").value) }));
