import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { runCursorCliAgent, runCursorCliAgentStream } from "./cursor-cli-agent.js";
import { startTelegramBot } from "./telegram-bot.js";

dotenv.config();

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

function sendSSE(res: express.Response, data: object) {
  res.write("data: " + JSON.stringify(data) + "\n\n");
}

app.post("/api/agent", async (req, res) => {
  const { prompt } = req.body;
  const stream = req.query.stream === "1" || req.query.stream === "true";

  if (!prompt || typeof prompt !== "string") {
    return res.status(400).json({ error: "Prompt é obrigatório" });
  }

  console.log(`\n🤖 Nova solicitação: "${prompt.slice(0, 80)}..."`);

  if (stream) {
    console.log("[stream] Iniciando resposta SSE (stream=1)");
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    const socket = res.socket as NodeJS.Socket | undefined;
    if (socket?.setNoDelay) socket.setNoDelay(true);
    res.flushHeaders?.();

    let heartbeatCount = 0;
    const heartbeat = setInterval(() => {
      heartbeatCount++;
      if (heartbeatCount % 5 === 1) console.log("[stream] Heartbeat #" + heartbeatCount);
      try {
        sendSSE(res, { type: "heartbeat", ts: Date.now() });
      } catch {
        clearInterval(heartbeat);
      }
    }, 2000);

    let chunksSent = 0;
    runCursorCliAgentStream(prompt, (chunk) => {
      chunksSent++;
      if (chunksSent === 1) console.log("[stream] Primeiro chunk de saída do agente enviado ao cliente");
      sendSSE(res, chunk);
    })
      .then((result) => {
        clearInterval(heartbeat);
        sendSSE(res, { type: "done", summary: result.summary, filesChanged: result.filesChanged });
        res.end();
        console.log("[stream] Enviado evento done. Total de chunks enviados:", chunksSent, "| Arquivos alterados:", result.filesChanged.length);
      })
      .catch((err: any) => {
        clearInterval(heartbeat);
        sendSSE(res, { type: "error", message: err.message });
        res.end();
        console.error("[stream] Erro:", err.message);
      });
    return;
  }

  try {
    const result = await runCursorCliAgent(prompt);
    console.log(`✅ Concluído: ${result.filesChanged.length} arquivo(s) alterado(s)`);
    res.json(result);
  } catch (err: any) {
    console.error("❌ Erro:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n🚀 Servidor rodando em http://localhost:${PORT}`);
  console.log(
    `   CURSOR_API_KEY: ${process.env.CURSOR_API_KEY ? "✅ configurada" : "⚠️  não configurada (use 'agent login' ou .env)"}`
  );
  startTelegramBot();
  console.log(`   Aguardando solicitações...\n`);
});
