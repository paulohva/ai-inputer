import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { runAgent } from "./ai-agent.js";

dotenv.config();

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.post("/api/agent", async (req, res) => {
  const { prompt } = req.body;

  if (!prompt || typeof prompt !== "string") {
    return res.status(400).json({ error: "Prompt é obrigatório" });
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({
      error:
        "ANTHROPIC_API_KEY não configurada. Crie um arquivo .env com sua chave.",
    });
  }

  console.log(`\n🤖 Nova solicitação: "${prompt.slice(0, 80)}..."`);

  try {
    const result = await runAgent(prompt);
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
    `   API Key: ${process.env.ANTHROPIC_API_KEY ? "✅ configurada" : "❌ NÃO configurada"}`
  );
  console.log(`   Aguardando solicitações...\n`);
});
