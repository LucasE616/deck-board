# 🎛️ Deck Board

Um "Stream Deck" no seu celular: você toca num botão no celular e a ação acontece no notebook (Windows).
Atalhos de teclado, controle de mídia e volume, abrir programas e sites, digitar textos, rodar comandos,
bloquear/desligar o PC, e sequências de várias ações num botão só.

No celular não precisa de loja de apps: ele abre pelo Wi-Fi e pode ser **instalado como app (PWA)**,
com ícone, tela cheia e abrindo na hora mesmo com o notebook desligado.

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
### 3. Instalar como app (opcional, recomendado)

Para o celular instalar um site como app, a conexão precisa ser HTTPS. O Deck Board cria sozinho um
certificado da sua rede local, e o celular precisa instalá-lo **uma vez**:

1. No deck aberto no celular, toque no aviso **📲 Instalar**. A página mostra o passo a passo para Android e iPhone.
2. Baixe o certificado, instale (Android: *Certificado de CA*; iPhone: instalar o perfil **e** ativar a confiança).
3. Toque em **Testar e abrir**. O deck passa para `https://IP:3211`, já pareado.
4. Toque em **⬇️** no topo (Android) ou **Compartilhar → Adicionar à Tela de Início** (iPhone).

Depois disso, abrir pelo endereço http leva sozinho para a versão HTTPS.

**O certificado é seguro?** Ele tem uma trava (*name constraints*) que o limita a endereços de rede local
(`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`, `127.x`, `localhost`, `*.local`). O celular o recusa para
qualquer site da internet, então ele não serve para interceptar seu banco ou e-mail. A impressão digital
aparece em `localhost:3210/pair` e na página de instalação, para conferir.

Como app, o Deck Board:
- abre na hora, mesmo com o notebook desligado (mostra os botões e o ponto vermelho até reconectar);
- abre em tela cheia, sem barra do navegador;
- mantém a tela do celular ligada enquanto está aberto (dá para desligar no modo ✏️).

> Dica: reserve um IP fixo para o notebook no roteador. Se o IP mudar, o certificado é refeito sozinho, mas o
> app instalado aponta para o endereço antigo e precisa ser reinstalado.

### 4. Usando

- **Toque** num botão para executar. Ele pisca verde se deu certo, vermelho se deu erro.
- **Deslize** para os lados ou toque nas abas para trocar de página.
- Botões com "repetir" (volume, zoom, rolar) continuam executando enquanto você segura.
- **✏️** liga o modo de edição: toque num botão para editar, **＋ Novo botão** para criar, e a barra de cima
  cria/renomeia/reordena/exclui páginas, muda o número de colunas e restaura os botões padrão.
- No editor, **▶ Testar** executa sem salvar.
- **⛶** deixa em tela cheia (Android).

## Touchpad (controlar o mouse)

Toque no ícone de touchpad no topo e o celular vira um trackpad do notebook:

| Gesto | O que faz |
|---|---|
| 1 dedo | move o cursor (devagar = preciso, rápido = atravessa a tela) |
| toque | clique; dois toques rápidos = clique duplo |
| toque com 2 dedos | botão direito |
| toque com 3 dedos | botão do meio |
| 2 dedos deslizando | rola (vertical e horizontal) |
| faixa ↕ da direita | rola com 1 dedo |
| segurar parado ~0,5 s e mover | arrasta (o celular vibra quando começa) |

Embaixo ficam os botões **esquerdo / meio / direito**: segure um deles e mova com outro dedo para arrastar.
**⌨ teclado** abre um campo para digitar no notebook (enviar vazio = Enter) e teclas rápidas
(esc, tab, ⌫, setas, copiar, colar, alt+tab). Velocidade e rolagem natural ficam salvas no celular.

O touchpad usa uma conexão em tempo real (WebSocket em `/ws`) com a mesma senha de pareamento.
Se a conexão cair no meio de um arraste, o notebook solta o botão do mouse sozinho.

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
- Na versão instalada (HTTPS) a conexão é criptografada. Pelo endereço http comum ela não é: nesse caso,
  use em redes de confiança (casa, não Wi-Fi público).
- As chaves dos certificados ficam em `data/` (fora do Git). Para gerar outro certificado, apague
  `data/ca-*.pem` e `data/server-*` e reinicie; aí é preciso instalar o novo no celular.

## Limitações

- Só Windows (as ações usam APIs do Windows).
- O Windows não deixa um programa comum mandar teclas para janelas abertas **como administrador**
  (ex.: Gerenciador de Tarefas). Para isso, rode o `iniciar.bat` como administrador.
- Celular e notebook precisam estar na mesma rede.

## Estrutura

```
iniciar.bat                 inicia o servidor (com janela e QR code)
server/index.js             servidor HTTP (3210) e HTTPS (3211), pareamento e API
server/certs.js             certificado local restrito à rede local (para o PWA)
server/actions.js           executa as ações
server/touchpad.js          touchpad: WebSocket que move o mouse
server/helper.ps1           ajudante do Windows (teclas, texto, mouse, abrir programas) que fica aberto para responder rápido
server/keys.js              nomes de teclas -> códigos do Windows
server/default-config.json  botões padrão
public/                     app do celular (HTML/CSS/JS, sem build)
public/theme.js             tema claro/escuro/sistema (identidade do lucasemanuel.com.br)
public/fonts/               JetBrains Mono (licença SIL OFL, em OFL.txt)
public/touchpad.js          gestos do touchpad no celular
public/sw.js                service worker (abre offline, na hora)
public/instalar.html        passo a passo para instalar o certificado e o app
scripts/                    abrir junto com o Windows; gerar-icones.mjs refaz os ícones PNG
```
