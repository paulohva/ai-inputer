# IA Interface Bot

Aplicação web auto-modificável. Descreva uma feature no formulário e um agente AI (Claude) vai implementar as mudanças diretamente nos arquivos do projeto. Com hot reload do Vite, as mudanças aparecem instantaneamente no browser.

## Setup

1. Instale as dependências:

```bash
npm install
```

2. Crie o arquivo `.env` com sua chave da API Anthropic:

```bash
cp .env.example .env
# Edite .env e coloque sua ANTHROPIC_API_KEY
```

3. Rode em modo dev:

```bash
npm run dev
```

4. Acesse `http://localhost:3000` no navegador.

## Como funciona

1. Você descreve uma feature/mudança no formulário
2. O backend lê todos os arquivos do projeto e envia como contexto para a API do Claude
3. O Claude retorna as operações de arquivo necessárias (criar, atualizar, deletar)
4. O backend aplica as mudanças nos arquivos do projeto
5. O Vite detecta as mudanças e faz hot reload no browser

## Arquitetura

- **Frontend**: React 19 + TypeScript + Vite (porta 3000)
- **Backend**: Express + TypeScript (porta 3001)
- **AI**: Claude (Anthropic API)
- O Vite faz proxy de `/api/*` para o backend

## Segurança

Arquivos protegidos (o agente não pode modificar):
- `server/index.ts`
- `server/ai-agent.ts`
- `.env`
- `package.json`
- `vite.config.ts`
- `tsconfig.json`
