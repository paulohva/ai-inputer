import { useState, useRef, useEffect } from "react";
import styles from "./App.module.css";

interface LogEntry {
  id: string;
  timestamp: Date;
  prompt: string;
  status: "pending" | "running" | "success" | "error";
  response?: string;
  filesChanged?: string[];
  /** Saída em tempo real do agente (enquanto status === "running") */
  liveOutput?: string;
  /** Último heartbeat recebido (para mostrar "conexão ativa") */
  lastHeartbeat?: number;
}

export default function App() {
  const [prompt, setPrompt] = useState("");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  const submitPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isLoading) return;

    const entryId = crypto.randomUUID();
    const entry: LogEntry = {
      id: entryId,
      timestamp: new Date(),
      prompt: trimmed,
      status: "running",
      liveOutput: "",
    };

    setLogs((prev) => [...prev, entry]);
    setPrompt("");
    setIsLoading(true);

    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    try {
      const res = await fetch("/api/agent?stream=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: trimmed }),
      });

      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Erro na requisição");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const processLine = (line: string) => {
        if (!line.startsWith("data: ")) return;
        try {
          const data = JSON.parse(line.slice(6));
          if (data.type === "stdout" || data.type === "stderr") {
            setLogs((prev) =>
              prev.map((l) =>
                l.id === entryId
                  ? { ...l, liveOutput: (l.liveOutput ?? "") + (data.text ?? "") }
                  : l
              )
            );
          } else if (data.type === "done") {
            setLogs((prev) =>
              prev.map((l) =>
                l.id === entryId
                  ? {
                      ...l,
                      status: "success",
                      response: data.summary,
                      filesChanged: data.filesChanged ?? [],
                      liveOutput: undefined,
                      lastHeartbeat: undefined,
                    }
                  : l
              )
            );
          } else if (data.type === "error") {
            setLogs((prev) =>
              prev.map((l) =>
                l.id === entryId
                  ? {
                      ...l,
                      status: "error",
                      response: data.message,
                      liveOutput: undefined,
                      lastHeartbeat: undefined,
                    }
                  : l
              )
            );
          } else if (data.type === "heartbeat") {
            setLogs((prev) =>
              prev.map((l) =>
                l.id === entryId ? { ...l, lastHeartbeat: data.ts ?? Date.now() } : l
              )
            );
          }
        } catch {
          // ignore parse errors
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer.split("\n").forEach(processLine);
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(processLine);
      }
    } catch (err: any) {
      setLogs((prev) =>
        prev.map((l) =>
          l.id === entryId
            ? { ...l, status: "error", response: err.message, liveOutput: undefined }
            : l
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitPrompt(prompt);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submitPrompt(prompt);
    }
  };

  const handleTextareaInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setPrompt(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  };

  const statusIcon = (status: LogEntry["status"]) => {
    switch (status) {
      case "running":
        return <span className={styles.spinner} />;
      case "success":
        return <span className={styles.statusIcon}>&#10003;</span>;
      case "error":
        return (
          <span className={`${styles.statusIcon} ${styles.errorIcon}`}>
            &#10007;
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.topBar}>
        <button type="button" className={styles.teste1Btn}>
          REGUINHO
        </button>
      </div>
      <main className={styles.main}>
        {logs.length > 0 && (
          <div className={styles.logsSection}>
            <div className={styles.logsList}>
              {logs.map((entry) => (
                <div
                  key={entry.id}
                  className={`${styles.logCard} ${styles[entry.status]}`}
                >
                  <div className={styles.logHeader}>
                    {statusIcon(entry.status)}
                    <span className={styles.logTime}>
                      {entry.timestamp.toLocaleTimeString("pt-BR")}
                    </span>
                    <span
                      className={`${styles.statusBadge} ${styles[`badge_${entry.status}`]}`}
                    >
                      {entry.status === "running"
                        ? "Executando..."
                        : entry.status === "success"
                          ? "Concluído"
                          : entry.status === "error"
                            ? "Erro"
                            : "Pendente"}
                    </span>
                  </div>
                  <div className={styles.logPrompt}>{entry.prompt}</div>
                  {entry.status === "running" && (
                    <div className={styles.logLive}>
                      <pre>
                        {entry.liveOutput
                          ? entry.liveOutput
                          : entry.lastHeartbeat
                            ? "Executando… (conexão ativa — o agente pode levar 1–2 min)"
                            : "Conectando…"}
                      </pre>
                    </div>
                  )}
                  {entry.response && (
                    <div className={styles.logResponse}>
                      <pre>{entry.response}</pre>
                    </div>
                  )}
                  {entry.filesChanged && entry.filesChanged.length > 0 && (
                    <div className={styles.filesChanged}>
                      <span className={styles.filesLabel}>
                        Arquivos alterados:
                      </span>
                      {entry.filesChanged.map((f) => (
                        <code key={f} className={styles.fileTag}>
                          {f}
                        </code>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div ref={logsEndRef} />
            </div>
          </div>
        )}

        <div className={styles.actionBar}>
          <button
            type="button"
            className={styles.teste1Btn}
            disabled={isLoading}
            onClick={() =>
              submitPrompt(
                "Adicione um título 'IA Interface Bot' no topo da página com um subtítulo descritivo."
              )
            }
          >
            Teste rápido
          </button>
          <button
            type="button"
            className={styles.teste1Btn}
            disabled={isLoading}
          >
            TESTE3
          </button>
          <button
            type="button"
            className={styles.teste1Btn}
            disabled={isLoading}
          >
            TESTE4
          </button>
          <button
            type="button"
            className={styles.teste1Btn}
            disabled={isLoading}
          >
            TESTE5
          </button>
          <button
            type="button"
            className={styles.teste1Btn}
            disabled={isLoading}
          >
            TESTE6
          </button>
          <button
            type="button"
            className={styles.teste1Btn}
            disabled={isLoading}
          >
            reguinho 2
          </button>
          <button
            type="button"
            className={styles.teste1Btn}
            disabled={isLoading}
          >
            COXINHA
          </button>
        </div>

        <form className={styles.form} onSubmit={handleSubmit}>
          <div className={styles.inputWrapper}>
            <textarea
              ref={textareaRef}
              className={styles.textarea}
              value={prompt}
              onChange={handleTextareaInput}
              onKeyDown={handleKeyDown}
              placeholder="Descreva a feature que deseja implementar..."
              rows={1}
              disabled={isLoading}
            />
            <button
              type="submit"
              className={styles.submitBtn}
              disabled={!prompt.trim() || isLoading}
            >
              {isLoading ? (
                <span className={styles.spinner} />
              ) : (
                <span>&#9654;</span>
              )}
            </button>
          </div>
          <div className={styles.hint}>
            <kbd>Ctrl</kbd> + <kbd>Enter</kbd>
          </div>
        </form>
      </main>
    </div>
  );
}
