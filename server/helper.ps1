# Ajudante do Deck Board: fica aberto em segundo plano e executa, no Windows,
# os comandos que o servidor Node envia (um por linha), respondendo "id ok" ou "id err mensagem".
#
# Protocolo (texto vem em Base64 UTF-8 para não ter problema com acentos e espaços):
#   <id> keys 17,16,84         -> aperta as teclas (códigos virtuais) juntas e solta na ordem inversa
#   <id> text <b64>            -> digita o texto
#   <id> open <b64> [<b64>]    -> abre programa, arquivo, pasta ou link (com argumentos opcionais)
#   <id> monitoroff            -> desliga a tela
#   <id> move <dx> <dy>        -> move o mouse (relativo)
#   <id> button <left|right|middle> <down|up|click|double>
#   <id> wheel <v|h> <delta>   -> rola (120 = um dente da roda)
#   <id> ping                  -> só responde ok
# Com id 0 o comando não tem resposta (usado pelo touchpad, que manda dezenas por segundo).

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

    // ---------- mouse ----------
    const uint INPUT_MOUSE = 0;
    const uint MOUSEEVENTF_MOVE = 0x0001;
    const uint MOUSEEVENTF_WHEEL = 0x0800;
    const uint MOUSEEVENTF_HWHEEL = 0x1000;

    static INPUT Mouse(int dx, int dy, uint flags, int data) {
        INPUT i = new INPUT();
        i.type = INPUT_MOUSE;
        i.u.mi.dx = dx;
        i.u.mi.dy = dy;
        i.u.mi.mouseData = unchecked((uint)data);
        i.u.mi.dwFlags = flags;
        return i;
    }

    static uint ButtonFlag(string button, bool down) {
        switch (button) {
            case "right": return down ? 0x0008u : 0x0010u;
            case "middle": return down ? 0x0020u : 0x0040u;
            default: return down ? 0x0002u : 0x0004u; // esquerdo
        }
    }

    /// Move o cursor relativo à posição atual (a aceleração do Windows também se aplica).
    public static void Move(int dx, int dy) {
        List<INPUT> list = new List<INPUT>();
        list.Add(Mouse(dx, dy, MOUSEEVENTF_MOVE, 0));
        Send(list);
    }

    /// action: down, up, click ou double
    public static void Button(string button, string action) {
        List<INPUT> list = new List<INPUT>();
        int times = action == "double" ? 2 : 1;
        for (int n = 0; n < times; n++) {
            if (action != "up") list.Add(Mouse(0, 0, ButtonFlag(button, true), 0));
            if (action != "down") list.Add(Mouse(0, 0, ButtonFlag(button, false), 0));
        }
        Send(list);
    }

    /// Rolagem: 120 = um "dente" da roda. Positivo = para cima (vertical) ou para a direita (horizontal).
    public static void Wheel(int delta, bool horizontal) {
        List<INPUT> list = new List<INPUT>();
        list.Add(Mouse(0, 0, horizontal ? MOUSEEVENTF_HWHEEL : MOUSEEVENTF_WHEEL, delta));
        Send(list);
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
            'move' { [DeckNative]::Move([int]$parts[2], [int]$parts[3]) }
            'button' { [DeckNative]::Button($parts[2], $parts[3]) }
            'wheel' { [DeckNative]::Wheel([int]$parts[3], $parts[2] -eq 'h') }
            'ping' { }
            default { throw "Operação desconhecida: $op" }
        }
        # id 0 = comando rápido do touchpad: não precisa de resposta
        if ($id -ne '0') { [Console]::Out.WriteLine("$id ok") }
    }
    catch {
        $msg = ($_.Exception.Message -replace '\r?\n', ' ')
        if ($id -ne '0') { [Console]::Out.WriteLine("$id err $msg") }
    }
    if ($id -ne '0') { [Console]::Out.Flush() }
}
