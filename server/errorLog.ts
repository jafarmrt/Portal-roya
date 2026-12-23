import { config } from './config.js';

// The server's errors since it was started, for «خطاها» in the settings. Kept in memory only: PM2's log files
// have the whole story. What is kept here is one line each, without the values of a failed query (they may be
// someone's details) and without any password of .env.

export interface LoggedError {
  message: string;
  /** When it last happened, and how many times. */
  at: string;
  firstAt: string;
  count: number;
}

const KEEP = 50;
const LENGTH = 400;
let entries: LoggedError[] = [];

/** Takes the passwords of .env out of a text, wherever a library put them in its message. */
export function withoutSecrets(text: string) {
  const secrets = [config.sessionSecret, config.ldap?.bindPassword, config.rahkaran?.password, config.smtp?.pass, config.crm?.password];
  try {
    secrets.push(decodeURIComponent(new URL(config.databaseUrl).password), new URL(config.databaseUrl).password);
  } catch {
    // Not an address of that form: nothing to take out.
  }
  let out = text.replace(/(\w+:\/\/[^\s:/@]+:)[^\s@]+@/g, '$1***@');
  for (const secret of secrets) if (secret && secret.length >= 4) out = out.split(secret).join('***');
  return out;
}

/** One line for an error: a failed query is told by its cause, not by its text and values. */
export function errorLine(value: unknown): string {
  if (value instanceof Error) {
    const cause = value.cause;
    if (value.message.startsWith('Failed query:')) return cause instanceof Error ? cause.message : 'Failed query';
    return value.message || value.name;
  }
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function noteServerError(args: unknown[], now = new Date()) {
  const message = withoutSecrets(args.map(errorLine).join(' ').replace(/\s+/g, ' ').trim()).slice(0, LENGTH);
  if (!message) return;
  const at = now.toISOString();
  const same = entries.find((e) => e.message === message);
  if (same) {
    same.at = at;
    same.count += 1;
    entries = [same, ...entries.filter((e) => e !== same)];
  } else entries = [{ message, at, firstAt: at, count: 1 }, ...entries].slice(0, KEEP);
}

export const serverErrors = () => entries;
export const clearServerErrors = () => {
  entries = [];
};

/** From now on whatever the server writes with console.error is kept here too. */
export function keepServerErrors() {
  const write = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    write(...args);
    noteServerError(args);
  };
}
