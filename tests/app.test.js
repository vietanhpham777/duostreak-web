import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import {
  sanitizeToken,
  decodeJwtPayload,
  createDuolingoClient,
} from '../src/duolingo.js';
import { createStore, maskToken } from '../src/store.js';
import { createFarmManager } from '../src/farm.js';
import { createApp } from '../src/app.js';

function makeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature_part_123456`;
}

function jsonResponse(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(text, {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function invokeApp(server, { method = 'GET', url = '/', body } = {}) {
  const payloadChunks =
    body === undefined
      ? []
      : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8')];

  const req = Readable.from(payloadChunks);
  req.method = method;
  req.url = url;
  req.headers = { 'content-type': 'application/json' };

  return new Promise((resolve, reject) => {
    let statusCode = 200;
    let resHeaders = {};
    const outChunks = [];

    const res = {
      writeHead(code, headers = {}) {
        statusCode = code;
        resHeaders = { ...headers };
      },
      end(chunk) {
        if (chunk !== undefined && chunk !== null) {
          outChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
        }
        const text = Buffer.concat(outChunks).toString('utf8');
        resolve({
          status: statusCode,
          headers: resHeaders,
          text: async () => text,
          json: async () => JSON.parse(text),
        });
      },
    };

    server.handleRequest(req, res).catch(reject);
  });
}

test('sanitizeToken and decodeJwtPayload handle valid, prefixed, invalid, and expired tokens', () => {
  const validJwt = makeJwt({
    sub: 123456789,
    exp: Math.floor(Date.now() / 1000) + 3600,
  });

  assert.equal(sanitizeToken(`  "jwt_token=${validJwt}"  `), validJwt);
  assert.equal(sanitizeToken(`Bearer ${validJwt}`), validJwt);

  const decoded = decodeJwtPayload(`jwt_token=${validJwt}`);
  assert.equal(decoded.token, validJwt);
  assert.equal(decoded.sub, '123456789');
  assert.equal(decoded.isExpired, false);

  assert.throws(() => decodeJwtPayload('not-a-jwt'), { statusCode: 400 });
  assert.throws(() => decodeJwtPayload('a.!!!.c'), { statusCode: 400 });

  const noSubJwt = makeJwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
  assert.throws(() => decodeJwtPayload(noSubJwt), { statusCode: 400 });

  const expiredJwt = makeJwt({
    sub: '999',
    exp: Math.floor(Date.now() / 1000) - 60,
  });
  assert.throws(() => decodeJwtPayload(expiredJwt), /hết hạn/i);
});

test('createDuolingoClient.getUserProfile parses streak, courses, gems, and health/energy', async () => {
  const token = makeJwt({ sub: '42', exp: Math.floor(Date.now() / 1000) + 3600 });

  const clientDone = createDuolingoClient(async () =>
    jsonResponse(200, {
      username: 'minh_duo',
      name: 'Minh',
      fromLanguage: 'vi',
      learningLanguage: 'en',
      currentCourseId: 'DUOLINGO_EN_VI',
      courses: [
        { id: 'DUOLINGO_EN_VI', title: 'Tiếng Anh', fromLanguage: 'vi', learningLanguage: 'en', xp: 1200 },
        { id: 'DUOLINGO_FR_EN', title: 'French', fromLanguage: 'en', learningLanguage: 'fr', xp: 300 },
      ],
      totalXp: 1500,
      gems: 840,
      health: {
        hearts: 3,
        maxHearts: 5,
        unlimitedHeartsAvailable: false,
      },
      streak: 12,
      streakData: {
        currentStreak: {
          startDate: '2026-11-25',
          endDate: '2026-12-06',
          length: 12,
        },
      },
      picture: '//simg-ssl.duolingo.com/avatars/123',
    })
  );

  const doneProfile = await clientDone.getUserProfile(token, '2026-12-06');
  assert.equal(doneProfile.sub, '42');
  assert.equal(doneProfile.username, 'minh_duo');
  assert.equal(doneProfile.gems, 840);
  assert.equal(doneProfile.health.hearts, 3);
  assert.equal(doneProfile.health.maxHearts, 5);
  assert.equal(doneProfile.courses.length, 2);
  assert.equal(doneProfile.courses[0].isCurrent, true);
  assert.equal(doneProfile.courses[1].isCurrent, false);
  assert.equal(doneProfile.streakExtendedToday, true);
  assert.equal(doneProfile.picture, 'https://simg-ssl.duolingo.com/avatars/123/large');

  const clientEnergy = createDuolingoClient(async () =>
    jsonResponse(200, {
      username: 'energy_user',
      fromLanguage: 'en',
      learningLanguage: 'es',
      totalXp: 50,
      energyConfig: { energy: 18, maxEnergy: 25 },
      streak: 0,
      streakData: { currentStreak: null },
    })
  );

  const energyProfile = await clientEnergy.getUserProfile(token, '2026-12-06');
  assert.equal(energyProfile.health.energy, 18);
  assert.equal(energyProfile.health.maxEnergy, 25);
  assert.equal(energyProfile.streakExtendedToday, false);
});

test('createDuolingoClient.completeStreak runs GET -> POST -> PUT -> GET and supports clamping & skip', async () => {
  const token = makeJwt({ sub: '42', exp: Math.floor(Date.now() / 1000) + 3600 });
  const calls = [];
  let userFetchCount = 0;

  const client = createDuolingoClient(async (url, opts) => {
    calls.push({ method: opts.method, url });
    if (opts.method === 'GET') {
      userFetchCount += 1;
      const done = userFetchCount > 1;
      return jsonResponse(200, {
        username: 'learner',
        fromLanguage: 'vi',
        learningLanguage: 'en',
        totalXp: done ? 130 : 100,
        streak: done ? 8 : 7,
        streakData: {
          currentStreak: {
            startDate: '2026-11-29',
            endDate: done ? '2026-12-06' : '2026-12-05',
          },
        },
      });
    }
    if (opts.method === 'POST' && url.endsWith('/sessions')) {
      return jsonResponse(200, { id: 'sess-abc', challenges: [] });
    }
    if (opts.method === 'PUT' && url.includes('/sessions/sess-abc')) {
      return jsonResponse(200, { id: 'sess-abc', xpGain: 15 });
    }
    throw new Error(`Unexpected call ${opts.method} ${url}`);
  });

  const result = await client.completeStreak(token, {
    lessons: 2,
    skipIfDoneToday: true,
    todayDateStr: '2026-12-06',
    delayMs: 0,
  });

  assert.equal(result.skipped, false);
  assert.equal(result.lessonsCompleted, 2);
  assert.equal(result.xpGain, 30);
  assert.equal(result.after.streak, 8);
  assert.deepEqual(
    calls.map((c) => c.method),
    ['GET', 'POST', 'PUT', 'POST', 'PUT', 'GET']
  );

  // Skip if already done today
  const skipped = await client.completeStreak(token, {
    lessons: 1,
    skipIfDoneToday: true,
    todayDateStr: '2026-12-06',
    delayMs: 0,
  });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.lessonsCompleted, 0);
});

test('createDuolingoClient.refillFreeEnergy refills missing hearts for free and skips when full/unlimited', async () => {
  const token = makeJwt({ sub: '42', exp: Math.floor(Date.now() / 1000) + 3600 });
  let hearts = 2;
  const putPayloads = [];

  const client = createDuolingoClient(async (url, opts) => {
    if (opts.method === 'GET') {
      return jsonResponse(200, {
        username: 'heart_user',
        fromLanguage: 'vi',
        learningLanguage: 'en',
        totalXp: 400,
        health: { hearts, maxHearts: 5, unlimitedHeartsAvailable: false },
        streak: 5,
      });
    }
    if (opts.method === 'POST' && url.endsWith('/sessions')) {
      return jsonResponse(200, { id: 'refill-sess' });
    }
    if (opts.method === 'PUT') {
      const body = JSON.parse(opts.body);
      putPayloads.push(body);
      hearts = Math.min(5, hearts + 1);
      return jsonResponse(200, { id: 'refill-sess', xpGain: 10 });
    }
    throw new Error(`Unexpected ${opts.method}`);
  });

  const refillRes = await client.refillFreeEnergy(token, {
    todayDateStr: '2026-12-07',
    delayMs: 0,
  });

  assert.equal(refillRes.skipped, false);
  assert.equal(refillRes.sessionsCompleted, 3);
  assert.equal(refillRes.heartsBefore, 2);
  assert.equal(refillRes.heartsAfter, 5);
  assert.equal(putPayloads.length, 3);
  assert.equal(putPayloads[0].shouldLearnThings, false);
  assert.equal(putPayloads[0].maxInLessonStreak, 15);

  // Already full -> skipped
  const fullRes = await client.refillFreeEnergy(token, {
    todayDateStr: '2026-12-07',
    delayMs: 0,
  });
  assert.equal(fullRes.skipped, true);
  assert.equal(fullRes.sessionsCompleted, 0);
});

test('createDuolingoClient.switchCourse sends PATCH with resolved courseId and validates codes', async () => {
  const token = makeJwt({ sub: '42', exp: Math.floor(Date.now() / 1000) + 3600 });
  let activeFrom = 'vi';
  let activeLearning = 'en';
  let activeCourseId = 'DUOLINGO_EN_VI';
  let patchedBody = null;

  const client = createDuolingoClient(async (url, opts) => {
    if (opts.method === 'GET') {
      return jsonResponse(200, {
        username: 'polyglot',
        fromLanguage: activeFrom,
        learningLanguage: activeLearning,
        currentCourseId: activeCourseId,
        courses: [
          { id: 'DUOLINGO_EN_VI', fromLanguage: 'vi', learningLanguage: 'en', xp: 900 },
          { id: 'DUOLINGO_FR_EN', fromLanguage: 'en', learningLanguage: 'fr', xp: 200 },
        ],
        totalXp: 1100,
        streak: 20,
      });
    }
    if (opts.method === 'PATCH') {
      patchedBody = JSON.parse(opts.body);
      activeFrom = patchedBody.fromLanguage;
      activeLearning = patchedBody.learningLanguage;
      activeCourseId = patchedBody.currentCourseId || null;
      return jsonResponse(200, {});
    }
    throw new Error(`Unexpected ${opts.method}`);
  });

  const switched = await client.switchCourse(token, {
    fromLanguage: 'en',
    learningLanguage: 'fr',
    todayDateStr: '2026-12-07',
  });

  assert.deepEqual(patchedBody, {
    fromLanguage: 'en',
    learningLanguage: 'fr',
    currentCourseId: 'DUOLINGO_FR_EN',
  });
  assert.equal(switched.previousCourse.fromLanguage, 'vi');
  assert.equal(switched.profile.fromLanguage, 'en');
  assert.equal(switched.profile.learningLanguage, 'fr');

  await assert.rejects(
    () => client.switchCourse(token, { fromLanguage: 'en', learningLanguage: 'en' }),
    { statusCode: 400 }
  );
  await assert.rejects(
    () => client.switchCourse(token, { fromLanguage: 'bad!code', learningLanguage: 'en' }),
    { statusCode: 400 }
  );
});

test('createFarmManager handles Story fallback, auto-refill, targetXp completion, and instant stop', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'duo-farm-'));
  const token = makeJwt({ sub: '88', exp: Math.floor(Date.now() / 1000) + 3600 });

  try {
    const store = createStore(path.join(tempDir, 'store.json'));
    let hearts = 0;
    let totalXp = 500;

    const duolingo = createDuolingoClient(async (url, opts) => {
      if (opts.method === 'GET') {
        return jsonResponse(200, {
          username: 'farmer',
          fromLanguage: 'vi',
          learningLanguage: 'en',
          totalXp,
          streak: 10,
          health: { hearts, maxHearts: 5, unlimitedHeartsAvailable: false },
        });
      }
      if (url.includes('stories.duolingo.com')) {
        // Simulate course without story support -> triggers automatic fallback to practice
        return jsonResponse(404, { error: 'Story not found' });
      }
      if (opts.method === 'POST' && url.endsWith('/sessions')) {
        return jsonResponse(200, { id: 'farm-sess' });
      }
      if (opts.method === 'PUT') {
        const body = JSON.parse(opts.body);
        if (body.shouldLearnThings === false) {
          hearts = Math.min(5, hearts + 1);
          totalXp += 5;
          return jsonResponse(200, { id: 'farm-sess', xpGain: 5 });
        }
        totalXp += 25;
        return jsonResponse(200, { id: 'farm-sess', xpGain: 25 });
      }
      throw new Error(`Unexpected ${opts.method} ${url}`);
    });

    const farmManager = createFarmManager({
      duolingo,
      store,
      minDelayMs: 0,
      rateLimitCooldownMs: 5,
    });

    await farmManager.start(token, {
      mode: 'story',
      targetXp: 50,
      maxSessions: 10,
      delayMs: 0,
      enableBonusPoints: true,
      autoRefill: true,
      todayDateStr: '2026-12-07',
    });

    // Wait briefly for background loop to finish
    for (let i = 0; i < 40 && farmManager.getStatus().running; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }

    const finalStatus = farmManager.getStatus();
    assert.equal(finalStatus.running, false);
    assert.equal(finalStatus.state, 'completed');
    assert.equal(finalStatus.effectiveMode, 'practice');
    assert.equal(finalStatus.refillsTriggered, 1);
    assert.equal(finalStatus.xpGained, 50);
    assert.equal(finalStatus.sessionsCompleted, 2);

    const cfg = await store.getPublicConfig();
    assert.equal(cfg.history[0].type, 'farm');

    // Test instant stop on long-delay job
    await farmManager.start(token, {
      mode: 'practice',
      targetXp: 5000,
      maxSessions: 100,
      delayMs: 10000,
      autoRefill: false,
      todayDateStr: '2026-12-07',
    });
    const stoppedStatus = await farmManager.stop();
    assert.equal(stoppedStatus.running, false);
    assert.equal(stoppedStatus.state, 'stopped');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('createDuolingoClient maps 401 and 429 responses clearly', async () => {
  const token = makeJwt({ sub: '42', exp: Math.floor(Date.now() / 1000) + 3600 });

  const client401 = createDuolingoClient(async () => jsonResponse(401, { error: 'Unauthorized' }));
  await assert.rejects(() => client401.getUserProfile(token), { statusCode: 401 });

  const client429 = createDuolingoClient(async () => jsonResponse(429, { error: 'Too many requests' }));
  await assert.rejects(() => client429.getUserProfile(token), { statusCode: 429 });
});

test('createStore saves/masks/clears token and appends/caps/clears history', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'duo-store-'));
  try {
    const store = createStore(path.join(tempDir, 'nested', 'store.json'));
    const token = makeJwt({ sub: '777', exp: Math.floor(Date.now() / 1000) + 3600 });

    const masked = maskToken(token);
    assert.ok(masked.includes('...'));
    assert.notEqual(masked, token);

    const cfg1 = await store.saveToken(token);
    assert.equal(cfg1.hasSavedToken, true);
    assert.equal(cfg1.tokenSub, '777');
    assert.equal(cfg1.maskedToken, masked);
    assert.equal(await store.getSavedToken(), token);

    for (let i = 0; i < 35; i += 1) {
      await store.appendHistory({ status: 'success', message: `Run ${i}` });
    }
    const cfg2 = await store.getPublicConfig();
    assert.equal(cfg2.history.length, 30);
    assert.equal(cfg2.history[0].message, 'Run 34');

    const cfg3 = await store.clearHistory();
    assert.equal(cfg3.history.length, 0);

    const cfg4 = await store.clearToken();
    assert.equal(cfg4.hasSavedToken, false);
    assert.equal(await store.getSavedToken(), null);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('HTTP server routes: static, path traversal, streak, refill, course switch, and farm endpoints', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'duo-app-'));
  const token = makeJwt({ sub: '555', exp: Math.floor(Date.now() / 1000) + 3600 });
  let completed = false;
  let hearts = 3;
  let fromLang = 'vi';
  let learningLang = 'en';
  let totalXp = 200;

  const mockFetch = async (url, opts) => {
    if (opts.method === 'GET') {
      return jsonResponse(200, {
        username: 'viet_learner',
        name: 'Viet Anh',
        fromLanguage: fromLang,
        learningLanguage: learningLang,
        courses: [
          { id: 'DUOLINGO_EN_VI', title: 'Tiếng Anh', fromLanguage: 'vi', learningLanguage: 'en', xp: 200 },
          { id: 'DUOLINGO_FR_EN', title: 'French', fromLanguage: 'en', learningLanguage: 'fr', xp: 50 },
        ],
        totalXp,
        gems: 500,
        health: { hearts, maxHearts: 5, unlimitedHeartsAvailable: false },
        streak: completed ? 15 : 14,
        streakData: {
          currentStreak: {
            startDate: '2026-11-22',
            endDate: completed ? '2026-12-07' : '2026-12-06',
          },
        },
      });
    }
    if (opts.method === 'PATCH') {
      const body = JSON.parse(opts.body);
      fromLang = body.fromLanguage;
      learningLang = body.learningLanguage;
      return jsonResponse(200, {});
    }
    if (url.includes('stories.duolingo.com')) {
      totalXp += 35;
      return jsonResponse(200, { xpGain: 35 });
    }
    if (opts.method === 'POST') {
      return jsonResponse(200, { id: 'session-99' });
    }
    if (opts.method === 'PUT') {
      const body = JSON.parse(opts.body);
      if (body.shouldLearnThings === false) {
        hearts = Math.min(5, hearts + 1);
        totalXp += 10;
        return jsonResponse(200, { id: 'session-99', xpGain: 10 });
      }
      completed = true;
      totalXp += 20;
      return jsonResponse(200, { id: 'session-99', xpGain: 20 });
    }
    return jsonResponse(404, {});
  };

  const server = createApp({
    fetchImpl: mockFetch,
    storePath: path.join(tempDir, 'store.json'),
    delayMs: 0,
    minFarmDelayMs: 0,
  });

  try {
    // 1. Static HTML & traversal protection
    const homeRes = await invokeApp(server, { method: 'GET', url: '/' });
    assert.equal(homeRes.status, 200);
    const html = await homeRes.text();
    assert.ok(html.includes('Chạy Farm XP'));

    const traversalRes = await invokeApp(server, { method: 'GET', url: '/%2e%2e/package.json' });
    assert.ok(traversalRes.status === 403 || traversalRes.status === 404);

    // 2. Save token & ensure token is never leaked in /api/config
    const saveRes = await invokeApp(server, {
      method: 'POST',
      url: '/api/token',
      body: { token, todayDate: '2026-12-07' },
    });
    assert.equal(saveRes.status, 200);

    const cfgRes = await invokeApp(server, { method: 'GET', url: '/api/config' });
    const cfgRaw = await cfgRes.text();
    assert.ok(!cfgRaw.includes(token));

    // 3. Free energy / hearts refill route
    const refillRes = await invokeApp(server, {
      method: 'POST',
      url: '/api/refill',
      body: { sessions: 'auto', todayDate: '2026-12-07' },
    });
    assert.equal(refillRes.status, 200);
    const refillData = await refillRes.json();
    assert.equal(refillData.result.sessionsCompleted, 2);
    assert.equal(refillData.result.after.health.hearts, 5);

    // 4. Quick course switch route
    const switchRes = await invokeApp(server, {
      method: 'POST',
      url: '/api/course/switch',
      body: { fromLanguage: 'en', learningLanguage: 'fr', todayDate: '2026-12-07' },
    });
    assert.equal(switchRes.status, 200);
    const switchData = await switchRes.json();
    assert.equal(switchData.result.profile.fromLanguage, 'en');
    assert.equal(switchData.result.profile.learningLanguage, 'fr');

    // 5. Story Farm route
    const farmStartRes = await invokeApp(server, {
      method: 'POST',
      url: '/api/farm/start',
      body: {
        mode: 'story',
        targetXp: 70,
        maxSessions: 5,
        delayMs: 0,
        todayDate: '2026-12-07',
      },
    });
    assert.equal(farmStartRes.status, 200);

    for (let i = 0; i < 40; i += 1) {
      const stRes = await invokeApp(server, { method: 'GET', url: '/api/farm/status' });
      const stData = await stRes.json();
      if (!stData.farm.running) {
        assert.equal(stData.farm.state, 'completed');
        assert.equal(stData.farm.xpGained, 70);
        break;
      }
      await new Promise((r) => setTimeout(r, 10));
    }

    // 6. Complete streak route
    const completeRes = await invokeApp(server, {
      method: 'POST',
      url: '/api/complete',
      body: { lessons: 1, skipIfDoneToday: true, todayDate: '2026-12-07' },
    });
    assert.equal(completeRes.status, 200);
    const completeData = await completeRes.json();
    assert.equal(completeData.result.after.streak, 15);

    // 7. Cleanup routes
    const stopRes = await invokeApp(server, { method: 'POST', url: '/api/farm/stop' });
    assert.equal(stopRes.status, 200);

    const delHistRes = await invokeApp(server, { method: 'DELETE', url: '/api/history' });
    assert.equal(delHistRes.status, 200);

    const delTokRes = await invokeApp(server, { method: 'DELETE', url: '/api/token' });
    assert.equal(delTokRes.status, 200);
  } finally {
    await server.stopAll();
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
