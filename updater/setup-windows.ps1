# Instala o "Transcritor de Áudios do WhatsApp" com atualização pelo GitHub no Windows (uma vez só).
# Uso (PowerShell):  irm https://raw.githubusercontent.com/rodrigopicoli-prog/whatsapp-transcritor/main/updater/setup-windows.ps1 | iex
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$dest = Join-Path $HOME "whatsapp-transcritor"
$name = "net.picoli.transcritor_updater"
$extId = "pidngapiefcmmjbpcfhcgmildkghegkd"

Write-Host "Baixando a extensão do GitHub..."
$tmp = Join-Path $env:TEMP ("wt-setup-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null
$zip = Join-Path $tmp "ext.zip"
Invoke-WebRequest -UseBasicParsing "https://codeload.github.com/rodrigopicoli-prog/whatsapp-transcritor/zip/refs/heads/main" -OutFile $zip
Expand-Archive -Path $zip -DestinationPath $tmp -Force
New-Item -ItemType Directory -Path $dest -Force | Out-Null
Copy-Item -Path (Join-Path $tmp "whatsapp-transcritor-main\*") -Destination $dest -Recurse -Force
Remove-Item -Recurse -Force $tmp

$json = Join-Path $dest "updater\$name.json"
$manifest = @{
  name = $name
  description = "Atualizador do Transcritor de Audios do WhatsApp"
  path = (Join-Path $dest "updater\host.bat")
  type = "stdio"
  allowed_origins = @("chrome-extension://$extId/")
} | ConvertTo-Json
[IO.File]::WriteAllText($json, $manifest, (New-Object Text.UTF8Encoding $false))

foreach ($k in @("HKCU:\Software\Google\Chrome\NativeMessagingHosts\$name", "HKCU:\Software\Chromium\NativeMessagingHosts\$name")) {
  New-Item -Path $k -Force | Out-Null
  Set-ItemProperty -Path $k -Name "(default)" -Value $json
}

Write-Host ""
Write-Host "OK! Extensao e atualizador instalados." -ForegroundColor Green
Write-Host "Pasta da extensao: $dest"
Write-Host "Agora no Chrome: chrome://extensions -> Modo do desenvolvedor -> Carregar sem compactacao -> escolha a pasta acima."
