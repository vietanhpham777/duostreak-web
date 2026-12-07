import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDuolingoClient,
  createHttpError,
  decodeJwtPayload,
  getLocalDateString,
  sanitizeToken,
} from './duolingo.js';
import { createStore } from './store.js';
import { createFarmManager } from './farm.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const MAX_BODY_BYTES = 64 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw createHttpError('Dữ liệu gửi lên vượt quá giới hạn 64KB.', 413);
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw createHttpError('JSON body phải là một object.', 400);
    }
    return parsed;
  } catch (err) {
    if (err.statusCode) throw err;
    throw createHttpError('Dữ liệu JSON không hợp lệ.', 400);
  }
}

async function resolveToken(bodyToken, store) {
  const inline = sanitizeToken(bodyToken);
  if (inline) return inline;
  const saved = await store.getSavedToken();
  if (saved) return saved;
  throw createHttpError('Chưa có jwt_token. Vui lòng nhập và kết nối token trước.', 400);
}

function resolveTodayDate(rawDate) {
  return typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? rawDate
    : getLocalDateString();
}

async function serveStatic(reqPath, publicDir, res) {
  const rootDir = path.resolve(publicDir);
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(reqPath);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  if (!relativePath || relativePath.includes('\0')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const resolved = path.resolve(rootDir, relativePath);
  if (resolved !== rootDir && !resolved.startsWith(rootDir + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = await fs.readFile(resolved);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
}

export function createApp({
  fetchImpl = fetch,
  storePath,
  publicDir = DEFAULT_PUBLIC_DIR,
  delayMs = 1200,
  minFarmDelayMs = 500,
  rateLimitCooldownMs = 5000,
} = {}) {
  const duolingo = createDuolingoClient(fetchImpl);
  const store = createStore(storePath);
  const farmManager = createFarmManager({
    duolingo,
    store,
    minDelayMs: minFarmDelayMs,
    rateLimitCooldownMs,
  });

  const requestListener = async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = urlObj.pathname;

    if (!pathname.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
        return;
      }
      await serveStatic(pathname, publicDir, res);
      return;
    }

    try {
      if (method === 'GET' && pathname === '/api/config') {
        const config = await store.getPublicConfig();
        sendJson(res, 200, { ok: true, config });
        return;
      }

      if (method === 'POST' && pathname === '/api/token') {
        const body = await readJsonBody(req);
        const { token } = decodeJwtPayload(body.token);
        const todayDate = resolveTodayDate(body.todayDate);

        let profile = null;
        if (body.verify !== false) {
          profile = await duolingo.getUserProfile(token, todayDate);
        }

        const config = await store.saveToken(token);
        sendJson(res, 200, { ok: true, config, profile });
        return;
      }

      if (method === 'DELETE' && pathname === '/api/token') {
        const config = await store.clearToken();
        sendJson(res, 200, { ok: true, config });
        return;
      }

      if (method === 'POST' && pathname === '/api/status') {
        const body = await readJsonBody(req);
        const token = await resolveToken(body.token, store);
        const todayDate = resolveTodayDate(body.todayDate);

        const profile = await duolingo.getUserProfile(token, todayDate);
        sendJson(res, 200, { ok: true, profile });
        return;
      }

      if (method === 'POST' && pathname === '/api/complete') {
        const body = await readJsonBody(req);
        const todayDate = resolveTodayDate(body.todayDate);

        try {
          const token = await resolveToken(body.token, store);
          const result = await duolingo.completeStreak(token, {
            lessons: body.lessons ?? 1,
            skipIfDoneToday: Boolean(body.skipIfDoneToday),
            todayDateStr: todayDate,
            delayMs,
          });

          const historyEntry = await store.appendHistory({
            type: 'streak',
            status: result.skipped ? 'skipped' : 'success',
            username: result.after?.username || result.after?.name || '',
            lessonsCompleted: result.lessonsCompleted,
            xpGain: result.xpGain,
            streakBefore: result.before?.streak ?? 0,
            streakAfter: result.after?.streak ?? 0,
            message: result.skipped
              ? result.reason
              : `Hoàn thành ${result.lessonsCompleted} bài học (+${result.xpGain} XP).`,
          });

          sendJson(res, 200, { ok: true, result, historyEntry });
        } catch (err) {
          const message = err?.message || 'Đã xảy ra lỗi khi hoàn thành streak.';
          const historyEntry = await store.appendHistory({
            type: 'streak',
            status: 'error',
            username: '',
            lessonsCompleted: 0,
            xpGain: 0,
            streakBefore: null,
            streakAfter: null,
            message,
          });
          const statusCode = err?.statusCode || 500;
          sendJson(res, statusCode, { ok: false, error: message, historyEntry });
        }
        return;
      }

      if (method === 'POST' && pathname === '/api/refill') {
        const body = await readJsonBody(req);
        const todayDate = resolveTodayDate(body.todayDate);

        try {
          const token = await resolveToken(body.token, store);
          const result = await duolingo.refillFreeEnergy(token, {
            sessions: body.sessions,
            todayDateStr: todayDate,
            delayMs: Math.min(delayMs, 800),
          });

          const historyEntry = await store.appendHistory({
            type: 'refill',
            status: result.skipped ? 'skipped' : 'success',
            username: result.after?.username || result.after?.name || '',
            lessonsCompleted: result.sessionsCompleted,
            xpGain: result.xpGain,
            streakBefore: result.before?.streak ?? null,
            streakAfter: result.after?.streak ?? null,
            message: result.skipped
              ? result.reason
              : `Hồi năng lượng free thành công (${result.sessionsCompleted} phiên, 0 Gems).`,
          });

          sendJson(res, 200, { ok: true, result, historyEntry });
        } catch (err) {
          const message = err?.message || 'Không thể hồi năng lượng free.';
          const historyEntry = await store.appendHistory({
            type: 'refill',
            status: 'error',
            username: '',
            lessonsCompleted: 0,
            xpGain: 0,
            streakBefore: null,
            streakAfter: null,
            message,
          });
          sendJson(res, err?.statusCode || 500, { ok: false, error: message, historyEntry });
        }
        return;
      }

      if (method === 'POST' && pathname === '/api/course/switch') {
        const body = await readJsonBody(req);
        const todayDate = resolveTodayDate(body.todayDate);

        const token = await resolveToken(body.token, store);
        const result = await duolingo.switchCourse(token, {
          courseId: body.courseId,
          fromLanguage: body.fromLanguage,
          learningLanguage: body.learningLanguage,
          todayDateStr: todayDate,
        });

        const prev = `${result.previousCourse.fromLanguage} → ${result.previousCourse.learningLanguage}`;
        const next = `${result.profile.fromLanguage} → ${result.profile.learningLanguage}`;
        const historyEntry = await store.appendHistory({
          type: 'course',
          status: 'success',
          username: result.profile.username || result.profile.name || '',
          lessonsCompleted: 0,
          xpGain: 0,
          streakBefore: result.profile.streak,
          streakAfter: result.profile.streak,
          message: `Đổi khóa học: ${prev} sang ${next}.`,
        });

        sendJson(res, 200, { ok: true, result, historyEntry });
        return;
      }

      if (method === 'GET' && pathname === '/api/farm/status') {
        sendJson(res, 200, { ok: true, farm: farmManager.getStatus() });
        return;
      }

      if (method === 'POST' && pathname === '/api/farm/start') {
        const body = await readJsonBody(req);
        const todayDate = resolveTodayDate(body.todayDate);
        const token = await resolveToken(body.token, store);

        const farm = await farmManager.start(token, {
          mode: body.mode,
          targetXp: body.targetXp,
          maxSessions: body.maxSessions,
          delayMs: body.delayMs,
          enableBonusPoints: body.enableBonusPoints,
          autoRefill: body.autoRefill,
          todayDateStr: todayDate,
        });

        sendJson(res, 200, { ok: true, farm });
        return;
      }

      if (method === 'POST' && pathname === '/api/farm/stop') {
        const farm = await farmManager.stop();
        const config = await store.getPublicConfig();
        sendJson(res, 200, { ok: true, farm, config });
        return;
      }

      if (method === 'DELETE' && pathname === '/api/history') {
        const config = await store.clearHistory();
        sendJson(res, 200, { ok: true, config });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Endpoint không tồn tại' });
    } catch (err) {
      const statusCode = err?.statusCode || 500;
      const message = err?.message || 'Lỗi máy chủ nội bộ.';
      sendJson(res, statusCode, { ok: false, error: message });
    }
  };

  const server = http.createServer(requestListener);
  server.handleRequest = requestListener;
  server.stopAll = () => farmManager.stop();
  server.on('close', () => {
    farmManager.stop().catch(() => {});
  });

  return server;
}
