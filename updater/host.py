#!/usr/bin/env python3
# Atualizador da extensão (Native Messaging do Chrome).
# O botão "Atualizar" da extensão chama este script, que baixa a versão nova do GitHub
# para esta mesma pasta (git). Não faz mais nada no computador.
import json, os, struct, subprocess, sys

EXT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRANCH = "main"


def read_msg():
    raw = sys.stdin.buffer.read(4)
    if len(raw) < 4:
        return {}
    size = struct.unpack("<I", raw)[0]
    return json.loads(sys.stdin.buffer.read(size).decode("utf-8") or "{}")


def send(obj):
    data = json.dumps(obj).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(data)))
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def git(*args):
    r = subprocess.run(["git", "-C", EXT_DIR, *args], capture_output=True, text=True, timeout=120)
    return r.returncode, (r.stdout + r.stderr).strip()


def main():
    msg = read_msg()
    cmd = msg.get("cmd")
    if cmd == "ping":
        send({"ok": True, "dir": EXT_DIR})
        return
    if cmd == "update":
        code, out = git("fetch", "--depth", "1", "origin", BRANCH)
        if code != 0:
            send({"ok": False, "error": "Não consegui baixar do GitHub: " + out[-400:]})
            return
        # Deixa a pasta exatamente igual ao GitHub (descarta mudanças locais).
        code, out = git("reset", "--hard", "origin/" + BRANCH)
        send({"ok": code == 0, "error": None if code == 0 else out[-400:], "out": out[-300:]})
        return
    send({"ok": False, "error": "Comando desconhecido"})


try:
    main()
except Exception as e:  # noqa: BLE001
    send({"ok": False, "error": str(e)})
