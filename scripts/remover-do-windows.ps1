# Tira o Deck Board da inicialização do Windows.
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Deck Board.lnk'
if (Test-Path $lnk) {
    Remove-Item $lnk
    Write-Host 'Removido da inicialização do Windows.'
} else {
    Write-Host 'O Deck Board não estava na inicialização.'
}
