# 🎛️ Deck Board

Um "Stream Deck" no seu celular: você toca num botão no celular e a ação acontece no notebook (Windows).
Atalhos de teclado, controle de mídia e volume, abrir programas e sites, digitar textos, rodar comandos,
bloquear/desligar o PC, e sequências de várias ações num botão só.

Não precisa instalar nada no celular: ele abre uma página pelo Wi-Fi, que pode virar um ícone na tela inicial.

```
 Celular (navegador)  ──Wi-Fi──▶  Notebook: servidor Node.js  ──▶  Windows (teclas, programas, sistema)
```

## Como usar

### 1. No notebook

Precisa do [Node.js](https://nodejs.org) (versão LTS). Depois, dê dois cliques em **`iniciar.bat`**.

Na primeira vez ele instala as dependências, abre a página com o **QR code** e mostra o QR também no terminal.

> **Firewall:** na primeira vez o Windows pergunta se o Node.js pode usar a rede. Clique em **Permitir**.
> Se a sua rede estiver como **Pública**, o Windows bloqueia o celular. Mude para **Privada** em
> *Configurações → Rede e Internet → (Wi-Fi ou Ethernet) → Tipo de perfil de rede → Privada*,
> ou marque "Redes públicas" no aviso do firewall.

### 2. No celular

1. Conecte o celular **na mesma rede** do notebook.
2. Aponte a câmera para o QR code e abra o link. Pronto, já está pareado.
   *(Sem câmera: digite o endereço mostrado, tipo `http://192.168.1.13:3210`, e a senha de pareamento.)*
3. Para virar um app: no menu do navegador, toque em **Adicionar à tela inicial**.

### 3. Usando

- **Toque** num botão para executar. Ele pisca verde se deu certo, vermelho se deu erro.
- **Deslize** para os lados ou toque nas abas para trocar de página.
- Botões com "repetir" (volume, zoom, rolar) continuam executando enquanto você segura.
- **✏️** liga o modo de edição: toque num botão para editar, **＋ Novo botão** para criar, e a barra de cima
  cria/renomeia/reordena/exclui páginas, muda o número de colunas e restaura os botões padrão.
- No editor, **▶ Testar** executa sem salvar.
- **⛶** deixa em tela cheia (Android).

## Abrir sozinho com o Windows

```powershell
powershell -ExecutionPolicy Bypass -File scripts\iniciar-com-windows.ps1
```

Ele roda escondido, sem janela. O QR code continua em `http://localhost:3210/pair`.
Para desfazer: `scripts\remover-do-windows.ps1`.

## Tipos de ação

Os botões ficam salvos em `data/config.json` (criado na primeira execução a partir de
`server/default-config.json`). Dá para editar pelo celular ou direto no arquivo.

| Tipo | Exemplo | O que faz |
|---|---|---|
| `hotkey` | `{ "type": "hotkey", "keys": "ctrl+shift+t" }` | Aperta um atalho de teclado |
| `open` | `{ "type": "open", "target": "https://youtube.com" }` | Abre site, programa (`notepad`, `calc`, `spotify:`), arquivo, pasta ou tela do Windows (`ms-settings:bluetooth`). Aceita `"args"` |
| `text` | `{ "type": "text", "text": "Olá!", "enter": true }` | Digita um texto (acentos e emojis funcionam) |
| `command` | `{ "type": "command", "command": "Stop-Process -Name chrome", "shell": "powershell" }` | Roda um comando (`"shell": "cmd"` também). `"hidden": false` mostra a janela |
| `system` | `{ "type": "system", "command": "lock" }` | `lock`, `monitoroff`, `sleep`, `hibernate`, `logoff`, `restart`, `shutdown` |
| `sequence` | `{ "type": "sequence", "steps": [ ... ] }` | Várias ações em ordem |
| `wait` | `{ "type": "wait", "ms": 500 }` | Espera (usado dentro de sequências) |

Opções do botão: `"confirm": true` pede confirmação antes; `"repeat": true` repete enquanto segura.

**Nomes de teclas:** `ctrl shift alt win`, `a`–`z`, `0`–`9`, `f1`–`f24`, `enter esc tab space backspace delete insert`,
`up down left right home end pageup pagedown`, `printscreen capslock`, `plus minus comma period`,
mídia: `playpause next prev stop volumeup volumedown mute`, navegador: `browserback browserforward browserrefresh`.

## Segurança

- Só quem tem a **senha de pareamento** (que vai dentro do QR code) consegue mandar comandos.
  Ela fica em `data/secret.json`; apague esse arquivo e reinicie para gerar outra (e desparear todos os celulares).
- 20 tentativas erradas bloqueiam aquele endereço por 10 minutos.
- A página `/pair` (com a senha) só abre no próprio notebook.
- A conexão é HTTP comum, sem criptografia: use em redes de confiança (casa, não Wi-Fi público).

## Limitações

- Só Windows (as ações usam APIs do Windows).
- O Windows não deixa um programa comum mandar teclas para janelas abertas **como administrador**
  (ex.: Gerenciador de Tarefas). Para isso, rode o `iniciar.bat` como administrador.
- Celular e notebook precisam estar na mesma rede.

## Estrutura

```
iniciar.bat                 inicia o servidor (com janela e QR code)
server/index.js             servidor HTTP, pareamento e API
server/actions.js           executa as ações
server/helper.ps1           ajudante do Windows (teclas, texto, abrir programas) que fica aberto para responder rápido
server/keys.js              nomes de teclas -> códigos do Windows
server/default-config.json  botões padrão
public/                     app do celular (HTML/CSS/JS, sem build)
scripts/                    abrir junto com o Windows
```
