# Ajudante do Deck Board: fica aberto em segundo plano e executa, no Windows,
# os comandos que o servidor Node envia (um por linha), respondendo "id ok" ou "id err mensagem".
#
# Protocolo (texto vem em Base64 UTF-8 para não ter problema com acentos e espaços):
#   <id> keys 17,16,84         -> aperta as teclas (códigos virtuais) juntas e solta na ordem inversa
#   <id> text <b64>            -> digita o texto
#   <id> open <b64> [<b64>]    -> abre programa, arquivo, pasta ou link (com argumentos opcionais)
#   <id> monitoroff            -> desliga a tela
#   <id> ping                  -> só responde ok

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch {}

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class DeckNative {
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Sequential)]
    struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }

    [StructLayout(LayoutKind.Explicit)]
    struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }

    [StructLayout(LayoutKind.Sequential)]
    struct INPUT { public uint type; public InputUnion u; }

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll")]
    static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    const uint INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    const uint KEYEVENTF_KEYUP = 0x0002;
    const uint KEYEVENTF_UNICODE = 0x0004;

    static bool IsExtended(ushort vk) {
        return (vk >= 0x21 && vk <= 0x28) || vk == 0x2C || vk == 0x2D || vk == 0x2E ||
               vk == 0x5B || vk == 0x5C || vk == 0x5D || vk == 0x6F || vk == 0x90 ||
               vk == 0xA3 || vk == 0xA5 || (vk >= 0xA6 && vk <= 0xB7);
    }

    static INPUT Key(ushort vk, ushort scan, uint flags) {
        INPUT i = new INPUT();
        i.type = INPUT_KEYBOARD;
        i.u.ki.wVk = vk;
        i.u.ki.wScan = scan;
        i.u.ki.dwFlags = flags;
        return i;
    }

    static void Send(List<INPUT> list) {
        if (list.Count == 0) return;
        INPUT[] arr = list.ToArray();
        uint sent = SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT)));
        if (sent != arr.Length) {
            throw new Exception("O Windows bloqueou a tecla (a janela ativa pode estar rodando como administrador).");
        }
    }

    public static void Keys(ushort[] vks) {
        List<INPUT> list = new List<INPUT>();
        foreach (ushort vk in vks) list.Add(Key(vk, 0, IsExtended(vk) ? KEYEVENTF_EXTENDEDKEY : 0));
        for (int i = vks.Length - 1; i >= 0; i--)
            list.Add(Key(vks[i], 0, (IsExtended(vks[i]) ? KEYEVENTF_EXTENDEDKEY : 0) | KEYEVENTF_KEYUP));
        Send(list);
    }

    public static void Text(string text) {
        List<INPUT> list = new List<INPUT>();
        foreach (char c in text) {
            if (c == '\r') continue;
            if (c == '\n') { list.Add(Key(0x0D, 0, 0)); list.Add(Key(0x0D, 0, KEYEVENTF_KEYUP)); continue; }
            if (c == '\t') { list.Add(Key(0x09, 0, 0)); list.Add(Key(0x09, 0, KEYEVENTF_KEYUP)); continue; }
            list.Add(Key(0, c, KEYEVENTF_UNICODE));
            list.Add(Key(0, c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
        }
        Send(list);
    }

    public static void MonitorOff() {
        // HWND_BROADCAST, WM_SYSCOMMAND, SC_MONITORPOWER, 2 = desligar
        PostMessage((IntPtr)0xFFFF, 0x0112, (IntPtr)0xF170, (IntPtr)2);
    }
}
'@

function Decode([string]$b64) {
    if ([string]::IsNullOrEmpty($b64)) { return '' }
    return [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64))
}

$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding($false)))
[Console]::Out.WriteLine('ready')
[Console]::Out.Flush()

while ($null -ne ($line = $stdin.ReadLine())) {
    $parts = $line.Split(' ')
    $id = $parts[0]
    $op = if ($parts.Length -gt 1) { $parts[1] } else { '' }
    try {
        switch ($op) {
            'keys' {
                $codes = [uint16[]]($parts[2].Split(',') | ForEach-Object { [uint16]$_ })
                [DeckNative]::Keys($codes)
            }
            'text' { [DeckNative]::Text((Decode $parts[2])) }
            'open' {
                $target = Decode $parts[2]
                $argList = if ($parts.Length -gt 3) { Decode $parts[3] } else { '' }
                if ($argList) { Start-Process -FilePath $target -ArgumentList $argList }
                else { Start-Process -FilePath $target }
            }
            'monitoroff' { [DeckNative]::MonitorOff() }
            'ping' { }
            default { throw "Operação desconhecida: $op" }
        }
        [Console]::Out.WriteLine("$id ok")
    }
    catch {
        $msg = ($_.Exception.Message -replace '\r?\n', ' ')
        [Console]::Out.WriteLine("$id err $msg")
    }
    [Console]::Out.Flush()
}
