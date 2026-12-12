' Inicia o Deck Board sem abrir janela (usado na inicialização do Windows).
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = root
shell.Run "node """ & root & "\server\index.js""", 0, False
