import TelegramBot from "node-telegram-bot-api";
import { runCursorCliAgent } from "./cursor-cli-agent.js";

const MAX_MESSAGE_LENGTH = 4096;

function truncate(str: string, max: number): string {
  if (str.length <= max) return str;
  return str.slice(0, max - 20) + "\n\n...(truncado)";
}

/** Envia a resposta ao chat: tenta editar a mensagem de estado; se o Telegram não permitir, envia nova mensagem. */
async function sendReply(
  bot: TelegramBot,
  chatId: number,
  statusMsg: { message_id: number },
  reply: string,
  mainKeyboard: TelegramBot.SendMessageOptions
): Promise<void> {
  try {
    await bot.editMessageText(reply, {
      chat_id: chatId,
      message_id: statusMsg.message_id,
    });
  } catch {
    await bot.sendMessage(chatId, reply, mainKeyboard);
  }
}

export function startTelegramBot(): void {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.log("   Telegram: TELEGRAM_BOT_TOKEN não configurada — bot desligado");
    return;
  }

  const bot = new TelegramBot(token, { polling: true });

  // Histórico de mensagens por chat
  const chatHistory = new Map<number, { role: string; text: string }[]>();

  const mainKeyboard: TelegramBot.SendMessageOptions = {
    reply_markup: {
      keyboard: [[{ text: "REGUINHO" }, { text: "REGUINHO 2" }]],
      resize_keyboard: true,
    },
  };

  bot.on("polling_error", (err: Error) => {
    console.error("   Telegram polling_error:", err.message);
  });

  bot.on("message", async (msg) => {
    const text = msg.text?.trim();
    const chatId = msg.chat.id;
    console.log("   Telegram: mensagem recebida, text:", text ? `"${text.slice(0, 80)}..."` : "(vazio)");
    if (!text) return;

    // Botão "reguinho" — limpar histórico
    if (text === "REGUINHO") {
      chatHistory.delete(chatId);
      await bot.sendMessage(chatId, "🧹 Histórico limpo!", mainKeyboard);
      console.log(`   Telegram: histórico limpo para chatId ${chatId}`);
      return;
    }

    // Botão "reguinho 2"
    if (text === "REGUINHO 2") {
      await bot.sendMessage(chatId, "🚀 Reguinho 2 ativado!", mainKeyboard);
      console.log(`   Telegram: reguinho 2 clicado por chatId ${chatId}`);
      return;
    }

    // Ignorar comandos (ex.: /start) — não enviar ao agente
    if (text.startsWith("/")) {
      if (text === "/start") {
        await bot.sendMessage(
          chatId,
          "Olá! Envia uma mensagem de texto (sem /) e eu executo essa instrução no agente de código.",
          mainKeyboard
        );
      }
      return;
    }

    // Guardar mensagem do utilizador no histórico
    if (!chatHistory.has(chatId)) chatHistory.set(chatId, []);
    chatHistory.get(chatId)!.push({ role: "user", text });

    console.log(`\n📱 Telegram [${msg.from?.username ?? chatId}]: "${text.slice(0, 60)}..."`);
    console.log("   Telegram: a chamar runCursorCliAgent...");
    let statusMsg;
    try {
      statusMsg = await bot.sendMessage(chatId, "⏳ Processando sua solicitação (pode levar 1–2 min)...\n\n⚠️ Se for uma alteração no servidor, não haverá resposta de confirmação — aguarda um pouco e verifica se a mudança foi aplicada.", mainKeyboard);
    } catch (sendErr: any) {
      console.error("   Telegram: falha ao enviar mensagem de estado:", sendErr.message);
      return;
    }

    try {
      const result = await runCursorCliAgent(text);
      console.log("   Telegram: runCursorCliAgent retornou, summary length:", result.summary?.length ?? 0);
      const filesLine =
        result.filesChanged.length > 0
          ? `\n\n📁 Ficheiros alterados: ${result.filesChanged.join(", ")}`
          : "";
      const reply = truncate(result.summary + filesLine, MAX_MESSAGE_LENGTH);

      // Guardar resposta no histórico
      chatHistory.get(chatId)!.push({ role: "assistant", text: reply });

      await sendReply(bot, chatId, statusMsg, reply, mainKeyboard);
      console.log(`   Telegram: concluído, ${result.filesChanged.length} ficheiro(s)`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const reply = "❌ Erro: " + truncate(msg, MAX_MESSAGE_LENGTH - 20);
      await sendReply(bot, chatId, statusMsg, reply, mainKeyboard);
      console.error("   Telegram: erro —", msg);
    }
  });

  console.log("   Telegram: bot ativo (long polling)");
}
