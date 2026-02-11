# IA Interface Bot

Aplicação web auto-modificável. Descreva uma feature no formulário e o agente do Cursor CLI implementa as mudanças nos arquivos do projeto. Com hot reload do Vite, as mudanças aparecem no browser na hora.

## Setup

1. Instale o **Cursor CLI**:
   - **Windows (PowerShell):** `irm 'https://cursor.com/install?win32=true' | iex`
   - **macOS/Linux/WSL:** `curl https://cursor.com/install -fsSL | bash`

2. Autentique (um dos dois):
   - No terminal: `agent login` (abre o browser), ou
   - Crie uma API key no [Cursor Dashboard](https://cursor.com) (Integrations → User API Keys) e no `.env`: `CURSOR_API_KEY=...`

3. Instale as dependências do projeto:

```bash
npm install
```

4. Opcional: crie `.env` com `CURSOR_API_KEY=...` (se não usar `agent login`).

5. Rode em modo dev:

```bash
npm run dev
```

6. Acesse `http://localhost:3000`.

## Como funciona

1. Você descreve uma feature/mudança no formulário.
2. O backend executa `agent -p --force "sua mensagem"` no diretório do projeto (Cursor CLI em modo headless).
3. O agente do Cursor modifica os arquivos; a saída é usada como resumo. Se houver git, a lista de arquivos alterados vem de `git diff --name-only`.
4. O Vite faz hot reload e as mudanças aparecem no browser.

## Arquitetura

- **Frontend**: React 19 + TypeScript + Vite (porta 3000)
- **Backend**: Express + TypeScript (porta 3001)
- **Agente**: Cursor CLI (`agent -p --force`)
- Proxy: Vite redireciona `/api/*` para o backend

## Segurança

O prompt instrui o agente a modificar apenas `src/` e `index.html`, sem alterar `server/`, `.env`, `package.json`, `vite.config.ts`, `tsconfig.json`. O Cursor CLI tem acesso total ao diretório.
