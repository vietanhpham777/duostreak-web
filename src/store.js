import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { decodeJwtPayload, sanitizeToken } from './duolingo.js';

const MAX_HISTORY_ITEMS = 30;

export function maskToken(token) {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 16) {
    const head = trimmed.slice(0, 4);
    const tail = trimmed.slice(-2);
    return `${head}***${tail}`;
  }
  return `${trimmed.slice(0, 10)}...${trimmed.slice(-6)}`;
}

function getSafeSub(token) {
  if (!token) return null;
  try {
    return decodeJwtPayload(token).sub;
  } catch {
    const parts = String(token).split('.');
    if (parts.length !== 3) return null;
    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      const parsed = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
      return parsed?.sub !== undefined && parsed?.sub !== null ? String(parsed.sub) : null;
    } catch {
      return null;
    }
  }
}

export function createStore(filePath = path.resolve('data/store.json')) {
  let writeChain = Promise.resolve();

  async function read() {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        savedToken: typeof parsed?.savedToken === 'string' && parsed.savedToken ? parsed.savedToken : null,
        history: Array.isArray(parsed?.history) ? parsed.history : [],
      };
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return { savedToken: null, history: [] };
      }
      return { savedToken: null, history: [] };
    }
  }

  async function writeAtomic(data) {
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tempPath, filePath);
    return data;
  }

  function runSerialized(task) {
    const next = writeChain.then(task, task);
    writeChain = next.catch(() => {});
    return next;
  }

  async function getPublicConfig() {
    const state = await read();
    return {
      hasSavedToken: Boolean(state.savedToken),
      maskedToken: maskToken(state.savedToken),
      tokenSub: getSafeSub(state.savedToken),
      history: state.history,
    };
  }

  async function getSavedToken() {
    const state = await read();
    return state.savedToken;
  }

  async function saveToken(token) {
    const sanitized = sanitizeToken(token);
    return runSerialized(async () => {
      const state = await read();
      const next = {
        ...state,
        savedToken: sanitized || null,
      };
      await writeAtomic(next);
      return getPublicConfig();
    });
  }

  async function clearToken() {
    return runSerialized(async () => {
      const state = await read();
      const next = {
        ...state,
        savedToken: null,
      };
      await writeAtomic(next);
      return getPublicConfig();
    });
  }

  async function appendHistory(entry) {
    return runSerialized(async () => {
      const state = await read();
      const item = {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        ...entry,
      };
      const next = {
        ...state,
        history: [item, ...state.history].slice(0, MAX_HISTORY_ITEMS),
      };
      await writeAtomic(next);
      return item;
    });
  }

  async function clearHistory() {
    return runSerialized(async () => {
      const state = await read();
      const next = {
        ...state,
        history: [],
      };
      await writeAtomic(next);
      return getPublicConfig();
    });
  }

  return {
    read,
    getPublicConfig,
    getSavedToken,
    saveToken,
    clearToken,
    appendHistory,
    clearHistory,
  };
}
