# Atualizador da extensão no Windows (Native Messaging do Chrome).
# Baixa a versão nova do GitHub para esta mesma pasta. Não faz mais nada no computador.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Send($obj) {
  $b = [Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Compress))
  $stdout.Write([BitConverter]::GetBytes([int]$b.Length), 0, 4)
  $stdout.Write($b, 0, $b.Length)
  $stdout.Flush()
}

try {
  $len = New-Object byte[] 4
  if ($stdin.Read($len, 0, 4) -lt 4) { exit 0 }
  $n = [BitConverter]::ToInt32($len, 0)
  $buf = New-Object byte[] $n
  $r = 0
  while ($r -lt $n) { $r += $stdin.Read($buf, $r, $n - $r) }
  $msg = [Text.Encoding]::UTF8.GetString($buf) | ConvertFrom-Json
  $ext = Split-Path -Parent $PSScriptRoot

  if ($msg.cmd -eq "ping") { Send @{ ok = $true; dir = $ext }; exit 0 }
  if ($msg.cmd -ne "update") { Send @{ ok = $false; error = "Comando desconhecido" }; exit 0 }

  $tmp = Join-Path $env:TEMP ("wt-upd-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $zip = Join-Path $tmp "ext.zip"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -UseBasicParsing "https://codeload.github.com/rodrigopicoli-prog/whatsapp-transcritor/zip/refs/heads/main" -OutFile $zip | Out-Null
  Expand-Archive -Path $zip -DestinationPath $tmp -Force | Out-Null
  $src = Join-Path $tmp "whatsapp-transcritor-main"
  Copy-Item -Path (Join-Path $src "*") -Destination $ext -Recurse -Force | Out-Null
  Remove-Item -Recurse -Force $tmp | Out-Null
  Send @{ ok = $true }
} catch {
  Send @{ ok = $false; error = $_.Exception.Message }
}
