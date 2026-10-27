export type LogLevel = "error" | "warn" | "info" | "debug";

export const LOG_LEVELS: readonly LogLevel[] = [
  "error",
  "warn",
  "info",
  "debug",
];

export interface Logger {
  error(message: string): void;
  warn(message: string): void;
  info(message: string): void;
  debug(message: string): void;
}

/** Anything shaped like an Assymetrix key, even one we were not given. */
const KEY_PATTERN = /asy_[A-Za-z0-9_-]{16,}/g;

/**
 * Removes the configured secrets, and anything that looks like an Assymetrix
 * key, from a line of text before it is logged or returned to the model.
 */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 4) out = out.split(secret).join("[redacted]");
  }
  return out.replace(KEY_PATTERN, "[redacted]");
}

/**
 * stderr-only logger. stdout belongs to the MCP protocol, so nothing here may
 * ever write to it.
 */
export function createLogger(
  level: LogLevel,
  secrets: readonly string[],
  write: (line: string) => void = (line) => {
    process.stderr.write(line);
  },
): Logger {
  const threshold = LOG_LEVELS.indexOf(level);
  const emit = (at: LogLevel, message: string) => {
    if (LOG_LEVELS.indexOf(at) > threshold) return;
    write(`[assymetrix-mcp] ${at}: ${redact(message, secrets)}\n`);
  };
  return {
    error: (m) => emit("error", m),
    warn: (m) => emit("warn", m),
    info: (m) => emit("info", m),
    debug: (m) => emit("debug", m),
  };
}
