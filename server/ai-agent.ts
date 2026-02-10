import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";
import path from "path";
import { glob } from "glob";

const PROJECT_ROOT = process.cwd();

// Extensões de arquivo que o agente pode ler/modificar
const ALLOWED_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".css",
  ".html",
  ".json",
  ".md",
  ".env.example",
]);

// Pastas/arquivos a ignorar
const IGNORE_PATTERNS = [
  "**/node_modules/**",
  "**/dist/**",
  "**/.git/**",
  "**/package-lock.json",
  "**/.env",
];

interface FileOperation {
  operation: "create" | "update" | "delete";
  filePath: string;
  content?: string;
}

interface AgentResult {
  summary: string;
  filesChanged: string[];
}

/**
 * Lê todos os arquivos relevantes do projeto para dar contexto ao AI
 */
async function readProjectFiles(): Promise<Record<string, string>> {
  const files: Record<string, string> = {};

  const matches = await glob("**/*", {
    cwd: PROJECT_ROOT,
    nodir: true,
    ignore: IGNORE_PATTERNS,
  });

  for (const relPath of matches) {
    const ext = path.extname(relPath);
    const basename = path.basename(relPath);

    if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_EXTENSIONS.has(basename)) {
      continue;
    }

    try {
      const absPath = path.join(PROJECT_ROOT, relPath);
      const content = fs.readFileSync(absPath, "utf-8");
      // Limitar tamanho de cada arquivo
      if (content.length < 50000) {
        files[relPath] = content;
      }
    } catch {
      // ignorar arquivos ilegíveis
    }
  }

  return files;
}

/**
 * Monta a representação dos arquivos do projeto para o prompt
 */
function formatProjectContext(files: Record<string, string>): string {
  let ctx = "=== ARQUIVOS DO PROJETO ===\n\n";

  for (const [filePath, content] of Object.entries(files)) {
    ctx += `--- ${filePath} ---\n${content}\n\n`;
  }

  return ctx;
}

/**
 * Parseia a resposta do AI em busca de operações de arquivo
 */
function parseFileOperations(response: string): FileOperation[] {
  const operations: FileOperation[] = [];

  // Regex para encontrar blocos de operação
  // Formato: <<<OPERATION:tipo|caminho>>>conteudo<<<END>>>
  const regex =
    /<<<OPERATION:(create|update|delete)\|([^>]+)>>>([\s\S]*?)<<<END>>>/g;

  let match;
  while ((match = regex.exec(response)) !== null) {
    operations.push({
      operation: match[1] as FileOperation["operation"],
      filePath: match[2].trim(),
      content: match[3],
    });
  }

  return operations;
}

/**
 * Aplica as operações de arquivo no projeto
 */
function applyFileOperations(operations: FileOperation[]): string[] {
  const changed: string[] = [];

  for (const op of operations) {
    const absPath = path.resolve(PROJECT_ROOT, op.filePath);

    // Segurança: garantir que está dentro do projeto
    if (!absPath.startsWith(PROJECT_ROOT)) {
      console.warn(`⚠️  Caminho fora do projeto ignorado: ${op.filePath}`);
      continue;
    }

    // Não permitir alterar arquivos do servidor/agente
    const dangerousPaths = ["server/index.ts", "server/ai-agent.ts", ".env"];
    if (dangerousPaths.some((d) => op.filePath.replace(/\\/g, "/").includes(d))) {
      console.warn(`⚠️  Alteração em arquivo protegido ignorada: ${op.filePath}`);
      continue;
    }

    try {
      switch (op.operation) {
        case "create":
        case "update": {
          const dir = path.dirname(absPath);
          if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
          }
          fs.writeFileSync(absPath, op.content || "", "utf-8");
          changed.push(op.filePath);
          console.log(`  📝 ${op.operation}: ${op.filePath}`);
          break;
        }
        case "delete": {
          if (fs.existsSync(absPath)) {
            fs.unlinkSync(absPath);
            changed.push(op.filePath);
            console.log(`  🗑️  delete: ${op.filePath}`);
          }
          break;
        }
      }
    } catch (err: any) {
      console.error(`  ❌ Erro em ${op.filePath}: ${err.message}`);
    }
  }

  return changed;
}

/**
 * Extrai o sumário (texto fora dos blocos de operação)
 */
function extractSummary(response: string): string {
  return response
    .replace(/<<<OPERATION:(create|update|delete)\|[^>]+>>>[\s\S]*?<<<END>>>/g, "")
    .trim();
}

/**
 * Roda o agente AI: lê o projeto, envia para a API, aplica as mudanças
 */
export async function runAgent(userPrompt: string): Promise<AgentResult> {
  const client = new Anthropic();

  // 1. Ler todos os arquivos do projeto
  const projectFiles = await readProjectFiles();
  const projectContext = formatProjectContext(projectFiles);

  // 2. Montar o prompt do sistema
  const systemPrompt = `Você é um agente de desenvolvimento que modifica uma aplicação web React + Node.js.
Você recebe o código-fonte completo do projeto e uma solicitação do usuário.
Sua tarefa é implementar a mudança solicitada gerando as operações de arquivo necessárias.

REGRAS IMPORTANTES:
1. Responda SEMPRE em português brasileiro.
2. Para cada arquivo que precisa ser criado ou modificado, use este formato EXATO:

<<<OPERATION:create|caminho/do/arquivo.ext>>>
conteúdo completo do arquivo aqui
<<<END>>>

<<<OPERATION:update|caminho/do/arquivo.ext>>>
conteúdo COMPLETO atualizado do arquivo aqui
<<<END>>>

<<<OPERATION:delete|caminho/do/arquivo.ext>>>
<<<END>>>

3. Para operações "update", inclua o conteúdo COMPLETO do arquivo (não apenas as partes alteradas).
4. NUNCA modifique: server/index.ts, server/ai-agent.ts, .env, package.json, vite.config.ts, tsconfig.json
5. Você pode modificar: src/**/*.tsx, src/**/*.ts, src/**/*.css, index.html e criar novos arquivos em src/
6. Mantenha a compatibilidade com o React 19, TypeScript, e CSS Modules
7. Use o estilo visual existente (dark theme com variáveis CSS definidas em index.css)
8. Antes dos blocos de operação, escreva um breve resumo do que foi feito.
9. Gere código TypeScript válido, sem erros.
10. Preserve toda funcionalidade existente ao modificar arquivos (especialmente o formulário e os logs em App.tsx).

ARQUIVOS PROTEGIDOS (NÃO MODIFIQUE):
- server/index.ts
- server/ai-agent.ts
- .env
- package.json
- vite.config.ts
- tsconfig.json`;

  // 3. Chamar a API
  const message = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 8192,
    system: systemPrompt,
    messages: [
      {
        role: "user",
        content: `${projectContext}\n\n=== SOLICITAÇÃO DO USUÁRIO ===\n${userPrompt}`,
      },
    ],
  });

  // 4. Extrair o texto da resposta
  const responseText = message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");

  // 5. Parsear e aplicar operações
  const operations = parseFileOperations(responseText);
  const filesChanged = applyFileOperations(operations);

  // 6. Extrair sumário
  const summary = extractSummary(responseText) || "Mudanças aplicadas com sucesso.";

  return { summary, filesChanged };
}
