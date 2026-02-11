import { spawn, execSync } from "child_process";
import fs from "fs";
import path from "path";

const PROJECT_ROOT = process.cwd();

export interface AgentResult {
  summary: string;
  filesChanged: string[];
}

/**
 * On Windows, the Cursor CLI is often not in PATH when Node is launched (e.g. from IDE).
 * Find agent.cmd in %LOCALAPPDATA%\cursor-agent\ and return its full path.
 */
function getAgentPathForWindows(): string | null {
  if (process.platform !== "win32") return null;
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return null;
  const agentCmd = path.join(localAppData, "cursor-agent", "agent.cmd");
  if (fs.existsSync(agentCmd)) return agentCmd;
  return null;
}

/**
 * On Windows, winget often installs ripgrep without adding it to the user's
 * PATH. Find rg.exe in WinGet Packages and return its directory for PATH.
 */
function getRipgrepPathForWindows(): string | null {
  if (process.platform !== "win32") return null;
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return null;
  const winGetPkgs = path.join(localAppData, "Microsoft", "WinGet", "Packages");
  if (!fs.existsSync(winGetPkgs)) return null;
  try {
    const dirs = fs.readdirSync(winGetPkgs);
    const ripgrepDir = dirs.find((d) => d.toLowerCase().startsWith("burntsushi.ripgrep"));
    if (!ripgrepDir) return null;
    const pkgPath = path.join(winGetPkgs, ripgrepDir);
    const subdirs = fs.readdirSync(pkgPath);
    const withRg = subdirs.find((d) => d.toLowerCase().startsWith("ripgrep"));
    if (!withRg) return null;
    const rgDir = path.join(pkgPath, withRg);
    const rgExe = path.join(rgDir, "rg.exe");
    if (fs.existsSync(rgExe)) return rgDir;
  } catch {
    // ignore
  }
  return null;
}

/**
 * Get list of changed files (if in a git repo) by comparing before/after.
 * Not used for listing; we run git diff after the agent to see what changed.
 */
function getGitChangedFiles(): string[] {
  try {
    const out = execSync("git diff --name-only", {
      cwd: PROJECT_ROOT,
      encoding: "utf-8",
    });
    return out
      .trim()
      .split("\n")
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Run Cursor CLI agent in headless mode: agent -p --force "prompt"
 * The agent runs in PROJECT_ROOT and can read/modify any project files.
 * Requires: Cursor CLI installed and CURSOR_API_KEY set (or `agent login`).
 */
export function runCursorCliAgent(userPrompt: string): Promise<AgentResult> {
  return new Promise((resolve, reject) => {
    const prompt = [
      "TAREFA (faz só isto):",
      userPrompt,
      "",
      "REGRAS OBRIGATÓRIAS:",
      "1. Só podes criar ou editar ficheiros em src/, server/ e index.html. Proibido tocar em package.json, package-lock.json, vite.config.ts, tsconfig.json, .env, .env.example, README.md.",
      "2. Não faças refactors nem alteres código que o utilizador não pediu. Ex.: se pediu 'adicionar botão X', adiciona só esse botão.",
      "3. No fim responde APENAS com uma frase em português a resumir o que fizeste. Não escrevas 'Ready', 'What would you like', nem perguntas.",
      "",
      "Executa a TAREFA agora.",
    ].join("\n");

    const isWindows = process.platform === "win32";
    let env: NodeJS.ProcessEnv = { ...process.env };
    if (process.env.CURSOR_API_KEY) env.CURSOR_API_KEY = process.env.CURSOR_API_KEY;
    // Windows: winget installs ripgrep but may not add it to PATH; inject it so the agent finds rg
    const rgDir = getRipgrepPathForWindows();
    if (rgDir && env.Path) {
      env.Path = `${rgDir};${env.Path}`;
    } else if (rgDir && env.PATH) {
      env.PATH = `${rgDir};${env.PATH}`;
    }

    // Windows: Node often runs without Cursor CLI in PATH; use full path to agent.cmd if present
    const agentPath = isWindows ? getAgentPathForWindows() : null;
    const executable = agentPath || "agent";

    // No Windows: passar o prompt na linha de comando pode falhar (limite de tamanho, parsing).
    // Usar ficheiro temporário + .bat com stdin, como em runCursorCliAgentStream.
    let promptFile: string | null = null;
    let batFile: string | null = null;

    let child: ReturnType<typeof spawn>;
    if (isWindows && agentPath) {
      promptFile = path.join(process.env.TEMP || PROJECT_ROOT, "cursor-agent-prompt-" + Date.now() + ".txt");
      fs.writeFileSync(promptFile, prompt, "utf8");
      batFile = path.join(process.env.TEMP || PROJECT_ROOT, "cursor-agent-run-" + Date.now() + ".bat");
      const batLines = [
        "@echo off",
        rgDir ? `set "PATH=${rgDir};%PATH%"` : "",
        `cd /d "${PROJECT_ROOT.replace(/"/g, '""')}"`,
        `"${agentPath.replace(/"/g, '""')}" -p --force < "${promptFile.replace(/"/g, '""')}"`,
      ].filter(Boolean);
      fs.writeFileSync(batFile, batLines.join("\r\n"), "utf8");
      child = spawn("cmd.exe", ["/c", batFile], {
        cwd: PROJECT_ROOT,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } else {
      child = spawn(executable, ["-p", "--force", prompt], {
        cwd: PROJECT_ROOT,
        shell: isWindows,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    }

    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf-8");
    child.stderr.setEncoding("utf-8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") {
        reject(
          new Error(
            "Cursor CLI não encontrado. Instale com: irm 'https://cursor.com/install?win32=true' | iex (PowerShell) ou curl https://cursor.com/install -fsSL | bash (macOS/Linux)"
          )
        );
      } else {
        reject(err);
      }
    });

    const AGENT_TIMEOUT_MS = 3 * 60 * 1000; // 3 min
    let settled = false;
    const timeoutHandle = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGTERM");
      for (const f of [promptFile, batFile]) {
        if (f) try { fs.unlinkSync(f); } catch { /* ignore */ }
      }
      reject(new Error("O agente excedeu o tempo limite (3 min). Tente um pedido mais curto ou simples."));
    }, AGENT_TIMEOUT_MS);

    child.on("close", (code, signal) => {
      clearTimeout(timeoutHandle);
      if (settled) return;
      settled = true;
      for (const f of [promptFile, batFile]) {
        if (f) try { fs.unlinkSync(f); } catch { /* ignore */ }
      }
      const summary = [stdout.trim(), stderr.trim()].filter(Boolean).join("\n\n");
      const filesChanged = getGitChangedFiles();

      if (code !== 0) {
        let errMessage = summary || `Cursor CLI saiu com código ${code}${signal ? ` (signal ${signal})` : ""}`;
        if (/ripgrep|rg.*not found|rg is not installe/i.test(errMessage)) {
          errMessage =
            "O Cursor CLI precisa do ripgrep (rg). Instale e reinicie o terminal: winget install BurntSushi.ripgrep.GNU";
        }
        reject(new Error(errMessage));
        return;
      }

      resolve({
        summary: summary || "Alterações aplicadas pelo Cursor CLI.",
        filesChanged,
      });
    });
  });
}

export type StreamChunk = { type: "stdout"; text: string } | { type: "stderr"; text: string };

/**
 * Parse stream-json NDJSON from Cursor CLI and push human-readable lines to onChunk.
 * Returns the final result text when type "result" is seen, or null.
 */
function parseStreamJsonLine(
  line: string,
  onChunk: (chunk: StreamChunk) => void
): string | null {
  line = line.trim();
  if (!line) return null;
  try {
    const ev = JSON.parse(line) as Record<string, unknown>;
    const type = ev.type as string;
    const subtype = ev.subtype as string | undefined;

    if (type === "system" && subtype === "init") {
      const model = (ev.model as string) || "agent";
      onChunk({ type: "stdout", text: `Iniciando agente (${model})…\n` });
      return null;
    }

    if (type === "tool_call" && subtype === "started") {
      const tc = ev.tool_call as Record<string, { args?: { path?: string } }> | undefined;
      const readArgs = tc?.readToolCall?.args;
      const writeArgs = tc?.writeToolCall?.args;
      if (readArgs?.path) onChunk({ type: "stdout", text: `Lendo: ${readArgs.path}\n` });
      else if (writeArgs?.path) onChunk({ type: "stdout", text: `Escrevendo: ${writeArgs.path}\n` });
      return null;
    }

    if (type === "tool_call" && subtype === "completed") {
      const tc = ev.tool_call as Record<string, { result?: { success?: { path?: string; totalLines?: number; linesCreated?: number } }; args?: { path?: string } }> | undefined;
      const readR = tc?.readToolCall?.result?.success;
      const writeR = tc?.writeToolCall?.result?.success;
      const path = readR?.path ?? tc?.readToolCall?.args?.path ?? writeR?.path ?? tc?.writeToolCall?.args?.path ?? "";
      let detail = "";
      if (readR?.totalLines != null) detail = ` (${readR.totalLines} linhas)`;
      else if (writeR?.linesCreated != null) detail = ` (${writeR.linesCreated} linhas)`;
      if (path) onChunk({ type: "stdout", text: `  ✓ ${path}${detail}\n` });
      return null;
    }

    if (type === "assistant") {
      const msg = ev.message as { content?: Array<{ type?: string; text?: string }> } | undefined;
      const text = msg?.content?.find((c) => c.type === "text")?.text;
      if (text) onChunk({ type: "stdout", text: text + "\n" });
      return null;
    }

    if (type === "result" && subtype === "success") {
      const resultText = (ev.result as string) ?? "";
      return resultText;
    }
  } catch {
    // linha não é JSON (ex.: log do CLI) — repassa como texto
    onChunk({ type: "stdout", text: line + "\n" });
  }
  return null;
}

/**
 * Same as runCursorCliAgent but uses --output-format stream-json so we get
 * real-time events (read/write files, assistant text) and forward them to onChunk.
 */
export function runCursorCliAgentStream(
  userPrompt: string,
  onChunk: (chunk: StreamChunk) => void
): Promise<AgentResult> {
  return new Promise((resolve, reject) => {
    const prompt = [
      "TAREFA (faz só isto):",
      userPrompt,
      "",
      "REGRAS OBRIGATÓRIAS:",
      "1. Só podes criar ou editar ficheiros em src/, server/ e index.html. Proibido tocar em package.json, package-lock.json, vite.config.ts, tsconfig.json, .env, .env.example, README.md.",
      "2. Não faças refactors nem alteres código que o utilizador não pediu. Ex.: se pediu 'adicionar botão X', adiciona só esse botão.",
      "3. No fim responde APENAS com uma frase em português a resumir o que fizeste. Não escrevas 'Ready', 'What would you like', nem perguntas.",
      "",
      "Executa a TAREFA agora.",
    ].join("\n");

    console.log("[agent] ---------- PROMPT ENVIADO AO AGENTE ----------");
    console.log(prompt);
    console.log("[agent] ---------- FIM DO PROMPT ----------");

    const isWindows = process.platform === "win32";
    let env: NodeJS.ProcessEnv = { ...process.env };
    if (process.env.CURSOR_API_KEY) env.CURSOR_API_KEY = process.env.CURSOR_API_KEY;
    const rgDir = getRipgrepPathForWindows();
    if (rgDir && env.Path) env.Path = `${rgDir};${env.Path}`;
    else if (rgDir && env.PATH) env.PATH = `${rgDir};${env.PATH}`;

    const agentPath = isWindows ? getAgentPathForWindows() : null;
    const executable = agentPath || "agent";

    // No Windows, stream-json costuma não libertar stdout até ao fim (ou nunca). Usar modo texto.
    const useStreamJson = !isWindows;

    let promptFile: string | null = null;
    let batFile: string | null = null;
    if (isWindows && agentPath) {
      promptFile = path.join(process.env.TEMP || PROJECT_ROOT, "cursor-agent-prompt-" + Date.now() + ".txt");
      fs.writeFileSync(promptFile, prompt, "utf8");
    }

    const args: string[] = useStreamJson
      ? ["-p", "--force", "--output-format", "stream-json", "--stream-partial-output", prompt]
      : ["-p", "--force", prompt];

    let child: ReturnType<typeof spawn>;
    if (promptFile && agentPath) {
      batFile = path.join(process.env.TEMP || PROJECT_ROOT, "cursor-agent-run-" + Date.now() + ".bat");
      const batLines = [
        "@echo off",
        rgDir ? `set "PATH=${rgDir};%PATH%"` : "",
        `cd /d "${PROJECT_ROOT.replace(/"/g, '""')}"`,
        `"${agentPath.replace(/"/g, '""')}" -p --force < "${promptFile.replace(/"/g, '""')}"`,
      ].filter(Boolean);
      fs.writeFileSync(batFile, batLines.join("\r\n"), "utf8");
      console.log("[agent] Spawn (Windows via .bat + stdin):", agentPath);
      console.log("[agent] Ficheiro prompt:", promptFile, "(" + prompt.length, "chars)");
      child = spawn("cmd.exe", ["/c", batFile], {
        cwd: PROJECT_ROOT,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } else {
      console.log("[agent] Spawn:", executable, useStreamJson ? "stream-json" : "texto", "args:", args.slice(0, 3).join(" "), "...");
      const fullCmd = args.map((a) => (a.includes(" ") || a.includes("\n") ? JSON.stringify(a) : a)).join(" ");
      console.log("[agent] Comando completo (para testar no terminal):");
      console.log("  cd", PROJECT_ROOT);
      if (rgDir) {
        console.log("  # Primeiro coloque ripgrep no PATH (o agente precisa de rg):");
        console.log("  # PowerShell: $env:Path =", JSON.stringify(rgDir + ";"), "+ $env:Path");
        console.log("  # CMD: set PATH=" + rgDir + ";%PATH%");
      }
      console.log("  ", executable, fullCmd);
      child = spawn(executable, args, {
        cwd: PROJECT_ROOT,
        shell: isWindows,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    }

    let stdoutBuffer = "";
    let stderr = "";
    let finalResult: string | null = null;
    let lineCount = 0;
    let settled = false;

    const AGENT_TIMEOUT_MS = 3 * 60 * 1000; // 3 min
    const timeoutHandle = setTimeout(() => {
      if (settled) return;
      settled = true;
      console.log("[agent] Timeout de 3 min. A encerrar processo.");
      child.kill("SIGTERM");
      reject(new Error("O agente excedeu o tempo limite (3 min). Tente um pedido mais curto ou simples."));
    }, AGENT_TIMEOUT_MS);

    const slowLog = setTimeout(() => {
      if (lineCount === 0 && !settled) {
        console.log("[agent] 45s sem stdout — aguarde. (Timeout às 3 min.)");
      }
    }, 45000);

    child.stdout.setEncoding("utf-8");
    child.stderr.setEncoding("utf-8");

    child.stdout.on("data", (chunk: string) => {
      if (lineCount === 0) console.log("[agent] Primeira saída (stdout),", chunk.length, "bytes");
      stdoutBuffer += chunk;
      if (useStreamJson) {
        const lines = stdoutBuffer.split("\n");
        stdoutBuffer = lines.pop() ?? "";
        for (const line of lines) {
          lineCount++;
          const result = parseStreamJsonLine(line, onChunk);
          if (result !== null) {
            finalResult = result;
            console.log("[agent] Evento result recebido");
          }
        }
      } else {
        onChunk({ type: "stdout", text: chunk });
      }
    });

    child.stderr.on("data", (chunk: string) => {
      console.log("[agent] stderr:", chunk.slice(0, 200).replace(/\n/g, " "));
      stderr += chunk;
      onChunk({ type: "stderr", text: chunk });
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") {
        reject(
          new Error(
            "Cursor CLI não encontrado. Instale com: irm 'https://cursor.com/install?win32=true' | iex (PowerShell) ou curl https://cursor.com/install -fsSL | bash (macOS/Linux)"
          )
        );
      } else {
        reject(err);
      }
    });

    child.on("close", (code, signal) => {
      clearTimeout(slowLog);
      clearTimeout(timeoutHandle);
      for (const f of [promptFile, batFile]) {
        if (f) try { fs.unlinkSync(f); } catch { /* ignore */ }
      }
      if (settled) return;
      settled = true;

      console.log("[agent] Processo encerrou. code=" + code + (signal ? " signal=" + signal : "") + " linhas_stdout=" + lineCount);
      if (stdoutBuffer.trim()) {
        if (useStreamJson) {
          const lines = stdoutBuffer.split("\n");
          for (const line of lines) {
            const result = parseStreamJsonLine(line, onChunk);
            if (result !== null) finalResult = result;
          }
        }
        if (!finalResult && stdoutBuffer.trim()) {
          finalResult = stdoutBuffer.trim();
        }
      }

      const filesChanged = getGitChangedFiles();

      if (code !== 0) {
        const summary = [stdoutBuffer.trim(), stderr.trim()].filter(Boolean).join("\n\n");
        let errMessage = summary || `Cursor CLI saiu com código ${code}${signal ? ` (signal ${signal})` : ""}`;
        if (/ripgrep|rg.*not found|rg is not installe/i.test(errMessage)) {
          errMessage =
            "O Cursor CLI precisa do ripgrep (rg). Instale e reinicie o terminal: winget install BurntSushi.ripgrep.GNU";
        }
        reject(new Error(errMessage));
        return;
      }

      resolve({
        summary: finalResult?.trim() || "Alterações aplicadas pelo Cursor CLI.",
        filesChanged,
      });
    });
  });
}
