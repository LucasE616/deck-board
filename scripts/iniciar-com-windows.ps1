# Faz o Deck Board abrir sozinho (sem janela) quando você entra no Windows.
# Para desfazer: scripts\remover-do-windows.ps1
$root = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $PSScriptRoot 'iniciar-oculto.vbs'
$startup = [Environment]::GetFolderPath('Startup')
$lnk = Join-Path $startup 'Deck Board.lnk'

if (-not (Test-Path (Join-Path $root 'node_modules'))) {
    Write-Host 'Instalando dependências...'
    Push-Location $root; npm install --omit=dev; Pop-Location
}

$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = 'wscript.exe'
$s.Arguments = '"' + $vbs + '"'
$s.WorkingDirectory = $root
$s.Description = 'Deck Board - atalhos pelo celular'
$s.Save()

Write-Host "Pronto! O Deck Board vai abrir sozinho ao entrar no Windows."
Write-Host "Atalho criado em: $lnk"
Write-Host "Para ver o QR code: http://localhost:3210/pair"
