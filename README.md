# IA Interface Bot

Aplicação **auto-modificável**: você descreve uma tarefa (na interface web ou pelo Telegram) e o **Cursor CLI** aplica as alterações no próprio projeto. Com hot reload do Vite, as mudanças aparecem no navegador na hora.

## O que a solução faz

- **Interface web (React):** formulário onde você digita um pedido (ex.: “adicionar um botão X”). O backend chama o agente do Cursor CLI, que edita os arquivos do projeto. O resultado (resumo e lista de arquivos alterados) aparece na tela; o Vite recarrega e você vê as mudanças.
- **Bot no Telegram:** o mesmo fluxo por mensagem de texto. Você manda a instrução para o bot; ele executa o agente e responde com o resumo (ou envia uma nova mensagem se não puder editar a anterior).
- **Regras do agente:** ele só pode criar ou editar arquivos em `src/`, `server/` e `index.html`. Não mexe em `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `.env`, `.env.example` nem `README.md`.

## Como rodar

### 1. Instalar o Cursor CLI

- **Windows (PowerShell):**  
  `irm 'https://cursor.com/install?win32=true' | iex`
- **macOS / Linux / WSL:**  
  `curl https://cursor.com/install -fsSL | bash`

No Windows, o **ripgrep** costuma ser necessário para o agente. Se der erro relacionado a `rg`, instale:  
`winget install BurntSushi.ripgrep.GNU`

### 2. Autenticar o agente

Uma das opções:

- No terminal: `agent login` (abre o navegador para autenticar), ou  
- Criar uma API key no [Cursor Dashboard](https://cursor.com) (Integrations → User API Keys) e colocar no `.env` (veja abaixo).

### 3. Instalar dependências do projeto

```bash
npm install
```

### 4. Configurar o `.env`

Copie o exemplo e ajuste:

```bash
cp .env.example .env
```

No `.env`:

- **CURSOR_API_KEY** (opcional se você já fez `agent login` no terminal): sua API key do Cursor.
- **TELEGRAM_BOT_TOKEN** (opcional): token do bot no Telegram (criado com o [@BotFather](https://t.me/BotFather)). Se não definir, o bot do Telegram fica desligado.

Exemplo:

```env
# CURSOR_API_KEY=sua_chave_aqui
TELEGRAM_BOT_TOKEN=123456:ABC...
```

### 5. Subir o projeto

```bash
npm run dev
```

Isso sobe:

- **Frontend:** [http://localhost:3000](http://localhost:3000) (Vite + React)
- **Backend:** [http://localhost:3001](http://localhost:3001) (Express); o Vite faz proxy de `/api/*` para o backend

No terminal você verá se `CURSOR_API_KEY` e o Telegram estão configurados. Abra o site, digite um pedido no formulário ou mande uma mensagem para o bot no Telegram.

## Scripts

| Comando        | Descrição |
|----------------|-----------|
| `npm run dev`  | Sobe cliente (Vite) e servidor (Express + bot Telegram) em paralelo |
| `npm run dev:client` | Só o frontend (porta 3000) |
| `npm run dev:server` | Só o backend (porta 3001) e bot Telegram |
| `npm run build` | Build TypeScript + Vite para produção |

## Arquitetura

- **Frontend:** React 19 + TypeScript + Vite (porta 3000).
- **Backend:** Express em `server/index.ts` (porta 3001):
  - `POST /api/agent` — recebe o prompt e chama o Cursor CLI; suporta `?stream=1` para resposta em SSE.
- **Agente:** `server/cursor-cli-agent.ts` — monta o prompt com regras, chama `agent -p --force` (no Windows usa ficheiro temporário para o prompt) e devolve resumo + lista de arquivos alterados (`git diff --name-only`).
- **Telegram:** `server/telegram-bot.ts` — escuta mensagens de texto, chama o mesmo agente e responde no chat (editando a mensagem de “Processando…” ou enviando uma nova se o Telegram não permitir edição).

## Segurança

O agente tem acesso ao diretório do projeto. As regras no prompt limitam alterações a `src/`, `server/` e `index.html`. Não coloque segredos em arquivos que o agente possa alterar; use `.env` (que está fora do escopo do agente) e não faça commit do `.env`.

---

Em resumo: **interface web + bot Telegram** para pedir tarefas em linguagem natural; o **Cursor CLI** aplica as mudanças no código e você vê o resultado na hora no navegador ou no chat.
