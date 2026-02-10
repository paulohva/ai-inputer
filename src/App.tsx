import { useState, useRef, useEffect } from "react";
import styles from "./App.module.css";

interface LogEntry {
  id: string;
  timestamp: Date;
  prompt: string;
  status: "pending" | "running" | "success" | "error";
  response?: string;
  filesChanged?: string[];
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isLoading) return;

    const entry: LogEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date(),
      prompt: prompt.trim(),
      status: "running",
    };

    setLogs((prev) => [...prev, entry]);
    setPrompt("");
    setIsLoading(true);

    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: entry.prompt }),
      });

      const data = await res.json();

      if (!res.ok) throw new Error(data.error || "Erro na requisição");

      setLogs((prev) =>
        prev.map((l) =>
          l.id === entry.id
            ? {
                ...l,
                status: "success",
                response: data.summary,
                filesChanged: data.filesChanged,
              }
            : l
        )
      );
    } catch (err: any) {
      setLogs((prev) =>
        prev.map((l) =>
          l.id === entry.id
            ? { ...l, status: "error", response: err.message }
            : l
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSubmit(e);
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
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <div className={styles.logo}>
            <span className={styles.logoIcon}>&#9674;</span>
            <h1>IA Interface Bot</h1>
          </div>
          <p className={styles.subtitle}>
            Descreva uma feature e o agente AI vai implementar neste projeto em
            tempo real
          </p>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.logsSection}>
          {logs.length === 0 ? (
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon}>&#9889;</div>
              <h2>Nenhuma solicitação ainda</h2>
              <p>
                Descreva uma feature, correção ou melhoria no formulário abaixo.
                <br />O agente AI vai modificar os arquivos deste projeto
                automaticamente.
              </p>
              <div className={styles.suggestions}>
                <button
                  className={styles.suggestion}
                  onClick={() =>
                    setPrompt(
                      "Adicionar um botão de tema claro/escuro no header"
                    )
                  }
                >
                  Adicionar toggle de tema
                </button>
                <button
                  className={styles.suggestion}
                  onClick={() =>
                    setPrompt(
                      "Adicionar um footer com links para redes sociais"
                    )
                  }
                >
                  Adicionar footer
                </button>
                <button
                  className={styles.suggestion}
                  onClick={() =>
                    setPrompt(
                      "Mostrar a hora atual no header, atualizando a cada segundo"
                    )
                  }
                >
                  Relógio no header
                </button>
              </div>
            </div>
          ) : (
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
          )}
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
            <kbd>Ctrl</kbd> + <kbd>Enter</kbd> para enviar
          </div>
        </form>
      </main>
    </div>
  );
}
