export const DUOLINGO_BASE_URL = 'https://www.duolingo.com';
export const STORIES_BASE_URL = 'https://stories.duolingo.com';

export const STORY_SLUGS = {
  'en->fr': { slug: 'fr-en-le-passeport', fromLanguage: 'en', learningLanguage: 'fr' },
  'en->es': { slug: 'es-en-buenos-dias', fromLanguage: 'en', learningLanguage: 'es' },
  'en->de': { slug: 'de-en-guten-morgen', fromLanguage: 'en', learningLanguage: 'de' },
  'en->pt': { slug: 'pt-en-bom-dia', fromLanguage: 'en', learningLanguage: 'pt' },
  'en->it': { slug: 'it-en-buongiorno', fromLanguage: 'en', learningLanguage: 'it' },
  'en->ja': { slug: 'ja-en-okaikei', fromLanguage: 'en', learningLanguage: 'ja' },
};

export const CHALLENGE_TYPES = [
  'assist',
  'characterIntro',
  'characterMatch',
  'characterPuzzle',
  'characterSelect',
  'characterTrace',
  'characterWrite',
  'completeReverseTranslation',
  'definition',
  'dialogue',
  'extendedMatch',
  'extendedListenMatch',
  'form',
  'freeResponse',
  'gapFill',
  'judge',
  'listen',
  'listenComplete',
  'listenMatch',
  'match',
  'name',
  'listenComprehension',
  'listenIsolation',
  'listenSpeak',
  'listenTap',
  'orderTapComplete',
  'partialListen',
  'partialReverseTranslate',
  'patternTapComplete',
  'radioBinary',
  'radioImageSelect',
  'radioListenMatch',
  'radioListenRecognize',
  'radioSelect',
  'readComprehension',
  'reverseAssist',
  'sameDifferent',
  'select',
  'selectPronunciation',
  'selectTranscription',
  'svgPuzzle',
  'syllableTap',
  'syllableListenTap',
  'speak',
  'tapCloze',
  'tapClozeTable',
  'tapComplete',
  'tapCompleteTable',
  'tapDescribe',
  'translate',
  'transliterate',
  'transliterationAssist',
  'typeCloze',
  'typeClozeTable',
  'typeComplete',
  'typeCompleteTable',
  'writeComprehension',
];

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function createHttpError(message, statusCode = 500) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function sanitizeToken(raw) {
  if (typeof raw !== 'string') return '';
  let token = raw.trim();
  if (
    (token.startsWith('"') && token.endsWith('"')) ||
    (token.startsWith("'") && token.endsWith("'"))
  ) {
    token = token.slice(1, -1).trim();
  }
  token = token.replace(/^jwt_token\s*=\s*/i, '').trim();
  token = token.replace(/^Bearer\s+/i, '').trim();
  return token;
}

export function decodeJwtPayload(rawToken) {
  const token = sanitizeToken(rawToken);
  if (!token) {
    throw createHttpError('Vui lòng nhập jwt_token.', 400);
  }

  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => !part)) {
    throw createHttpError(
      'Định dạng jwt_token không hợp lệ (JWT phải gồm 3 phần cách nhau bởi dấu chấm).',
      400
    );
  }

  let payload;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded = Buffer.from(padded, 'base64').toString('utf8');
    payload = JSON.parse(decoded);
  } catch {
    throw createHttpError('Không thể giải mã payload của jwt_token.', 400);
  }

  if (
    !payload ||
    typeof payload !== 'object' ||
    payload.sub === undefined ||
    payload.sub === null ||
    payload.sub === ''
  ) {
    throw createHttpError('jwt_token không chứa thông tin người dùng (sub).', 400);
  }

  const exp = typeof payload.exp === 'number' ? payload.exp : null;
  const isExpired = Boolean(exp !== null && exp * 1000 < Date.now());
  if (isExpired) {
    throw createHttpError(
      'jwt_token đã hết hạn. Vui lòng đăng nhập lại Duolingo Web và lấy token mới.',
      400
    );
  }

  return {
    token,
    sub: String(payload.sub),
    exp,
    isExpired,
  };
}

export function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizePicture(picture) {
  if (!picture || typeof picture !== 'string') return null;
  const url = picture.startsWith('//') ? `https:${picture}` : picture;
  return url.endsWith('/large') || url.endsWith('/xlarge') ? url : `${url}/large`;
}

function buildHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
    Origin: DUOLINGO_BASE_URL,
    Referer: `${DUOLINGO_BASE_URL}/`,
  };
}

function sleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeHealth(data) {
  const healthObj = data?.health && typeof data.health === 'object' ? data.health : null;
  const energyObj = data?.energyConfig && typeof data.energyConfig === 'object' ? data.energyConfig : null;

  const hearts = typeof healthObj?.hearts === 'number' ? healthObj.hearts : null;
  const maxHearts = typeof healthObj?.maxHearts === 'number' && healthObj.maxHearts > 0 ? healthObj.maxHearts : 5;
  const unlimited = Boolean(healthObj?.unlimitedHeartsAvailable);
  const useHealth = Boolean(healthObj?.useHealth ?? hearts !== null);

  let energy = null;
  if (typeof data?.energy === 'number') energy = data.energy;
  else if (typeof energyObj?.energy === 'number') energy = energyObj.energy;
  else if (typeof healthObj?.energy === 'number') energy = healthObj.energy;

  let maxEnergy = 25;
  if (typeof data?.maxEnergy === 'number' && data.maxEnergy > 0) maxEnergy = data.maxEnergy;
  else if (typeof energyObj?.maxEnergy === 'number' && energyObj.maxEnergy > 0) maxEnergy = energyObj.maxEnergy;

  return {
    hearts,
    maxHearts,
    unlimited,
    useHealth,
    energy,
    maxEnergy,
  };
}

function normalizeCourses(data) {
  if (!Array.isArray(data?.courses)) return [];
  const currentCourseId = data.currentCourseId || null;
  const activeFrom = data.fromLanguage || '';
  const activeLearning = data.learningLanguage || '';

  return data.courses
    .filter((c) => c && typeof c === 'object' && c.fromLanguage && c.learningLanguage)
    .map((c) => {
      const id =
        c.id ||
        `DUOLINGO_${String(c.learningLanguage).toUpperCase()}_${String(c.fromLanguage).toUpperCase()}`;
      const isCurrent = currentCourseId
        ? c.id === currentCourseId
        : c.fromLanguage === activeFrom && c.learningLanguage === activeLearning;

      return {
        id,
        title: c.title || `${c.fromLanguage} → ${c.learningLanguage}`,
        fromLanguage: String(c.fromLanguage),
        learningLanguage: String(c.learningLanguage),
        xp: Number(c.xp || 0),
        crowns: Number(c.crowns || 0),
        isCurrent: Boolean(isCurrent),
      };
    });
}

function validateLangCode(code, label) {
  if (typeof code !== 'string' || !/^[a-zA-Z-]{2,8}$/.test(code.trim())) {
    throw createHttpError(`Mã ngôn ngữ ${label} không hợp lệ.`, 400);
  }
  return code.trim();
}

export function createDuolingoClient(fetchImpl = fetch) {
  async function requestJson(url, options) {
    let res;
    try {
      res = await fetchImpl(url, options);
    } catch {
      throw createHttpError('Không thể kết nối tới Duolingo API.', 502);
    }

    if (res.status === 401 || res.status === 403) {
      throw createHttpError(
        'Token đã hết hạn hoặc không hợp lệ. Vui lòng lấy lại jwt_token mới từ Duolingo.',
        401
      );
    }

    if (res.status === 429) {
      throw createHttpError(
        'Duolingo đang giới hạn tần suất (Rate Limit). Vui lòng thử lại sau ít phút.',
        429
      );
    }

    const rawText = await res.text();
    let data = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }
    }

    if (!res.ok) {
      const detail = rawText ? rawText.slice(0, 180) : res.statusText || 'Lỗi không xác định';
      throw createHttpError(`Duolingo API trả về lỗi (${res.status}): ${detail}`, res.status);
    }

    return data ?? {};
  }

  async function getUserProfile(rawToken, todayDateStr = getLocalDateString()) {
    const { token, sub } = decodeJwtPayload(rawToken);
    const fields = [
      'username',
      'name',
      'fromLanguage',
      'learningLanguage',
      'currentCourseId',
      'courses',
      'streak',
      'streakData',
      'totalXp',
      'gems',
      'health',
      'energyConfig',
      'picture',
    ].join(',');

    const url = `${DUOLINGO_BASE_URL}/2017-06-30/users/${encodeURIComponent(sub)}?fields=${fields}`;
    const data = await requestJson(url, {
      method: 'GET',
      headers: buildHeaders(token),
    });

    const currentStreak = data.streakData?.currentStreak ?? null;
    const streakStartDate = currentStreak?.startDate ?? null;
    const streakEndDate = currentStreak?.endDate ?? null;
    const streak = Number(data.streak ?? currentStreak?.length ?? 0);

    return {
      sub,
      username: data.username || '',
      name: data.name || data.username || 'Duolingo User',
      fromLanguage: data.fromLanguage || 'en',
      learningLanguage: data.learningLanguage || 'en',
      currentCourseId: data.currentCourseId || null,
      courses: normalizeCourses(data),
      totalXp: Number(data.totalXp || 0),
      gems: Number(data.gems || 0),
      health: normalizeHealth(data),
      streak,
      streakStartDate,
      streakEndDate,
      streakExtendedToday: Boolean(streakEndDate && streakEndDate >= todayDateStr),
      todayDate: todayDateStr,
      picture: normalizePicture(data.picture),
    };
  }

  async function completePracticeSession(
    rawToken,
    {
      fromLanguage,
      learningLanguage,
      enableBonusPoints = false,
      shouldLearnThings = true,
      maxInLessonStreak = 9,
    }
  ) {
    const { token } = decodeJwtPayload(rawToken);
    const headers = buildHeaders(token);

    const session = await requestJson(`${DUOLINGO_BASE_URL}/2017-06-30/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        challengeTypes: CHALLENGE_TYPES,
        fromLanguage,
        learningLanguage,
        isFinalLevel: false,
        isV2: true,
        juicy: true,
        smartTipsVersion: 2,
        type: 'GLOBAL_PRACTICE',
      }),
    });

    if (!session || !session.id) {
      throw createHttpError('Duolingo không trả về session ID hợp lệ.', 502);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const result = await requestJson(
      `${DUOLINGO_BASE_URL}/2017-06-30/sessions/${encodeURIComponent(session.id)}`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          ...session,
          heartsLeft: 5,
          startTime: Math.max(0, nowSec - 60),
          enableBonusPoints: Boolean(enableBonusPoints),
          endTime: nowSec,
          failed: false,
          maxInLessonStreak,
          shouldLearnThings: Boolean(shouldLearnThings),
        }),
      }
    );

    return {
      mode: 'practice',
      sessionId: session.id,
      xpGain: Number(result?.xpGain ?? 0),
    };
  }

  async function completeStorySession(
    rawToken,
    { fromLanguage, learningLanguage, enableBonusPoints = false } = {}
  ) {
    const { token } = decodeJwtPayload(rawToken);
    const headers = buildHeaders(token);

    const pairKey = `${fromLanguage}->${learningLanguage}`;
    const story = STORY_SLUGS[pairKey] || STORY_SLUGS['en->fr'];
    const nowSec = Math.floor(Date.now() / 1000);

    const result = await requestJson(
      `${STORIES_BASE_URL}/api2/stories/${encodeURIComponent(story.slug)}/complete`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          awardXp: true,
          completedBonusChallenge: true,
          fromLanguage: story.fromLanguage,
          learningLanguage: story.learningLanguage,
          hasXpBoost: Boolean(enableBonusPoints),
          illustrationFormat: 'svg',
          isFeaturedStoryInPracticeHub: true,
          isLegendaryMode: false,
          isV2Redo: false,
          isV2Story: false,
          masterVersion: true,
          maxScore: 5,
          score: 5,
          happyHourBonusXp: enableBonusPoints ? 15 : 0,
          startTime: Math.max(0, nowSec - 65),
          endTime: nowSec,
        }),
      }
    );

    return {
      mode: 'story',
      slug: story.slug,
      xpGain: Number(result?.xpGain ?? result?.awardedXp ?? 0),
    };
  }

  async function completeStreak(
    rawToken,
    {
      lessons = 1,
      skipIfDoneToday = false,
      todayDateStr = getLocalDateString(),
      delayMs = 1200,
    } = {}
  ) {
    const parsedLessons = Number.parseInt(lessons, 10);
    const lessonCount = Number.isFinite(parsedLessons)
      ? Math.min(5, Math.max(1, parsedLessons))
      : 1;

    const before = await getUserProfile(rawToken, todayDateStr);
    if (skipIfDoneToday && before.streakExtendedToday) {
      return {
        skipped: true,
        reason: 'Hôm nay bạn đã hoàn thành streak rồi.',
        lessonsCompleted: 0,
        xpGain: 0,
        before,
        after: before,
      };
    }

    let accumulatedXpGain = 0;
    for (let i = 0; i < lessonCount; i += 1) {
      const sessionResult = await completePracticeSession(rawToken, {
        fromLanguage: before.fromLanguage,
        learningLanguage: before.learningLanguage,
      });
      accumulatedXpGain += sessionResult.xpGain;
      if (i < lessonCount - 1) {
        await sleep(delayMs);
      }
    }

    const after = await getUserProfile(rawToken, todayDateStr);
    const totalXpGain = accumulatedXpGain || Math.max(0, after.totalXp - before.totalXp);

    return {
      skipped: false,
      lessonsCompleted: lessonCount,
      xpGain: totalXpGain,
      before,
      after,
    };
  }

  async function refillFreeEnergy(
    rawToken,
    { sessions, todayDateStr = getLocalDateString(), delayMs = 800 } = {}
  ) {
    const before = await getUserProfile(rawToken, todayDateStr);
    const hasExplicitSessions =
      sessions !== undefined && sessions !== null && sessions !== '' && sessions !== 'auto';

    let count;
    if (hasExplicitSessions) {
      const parsed = Number.parseInt(sessions, 10);
      count = Number.isFinite(parsed) ? Math.min(10, Math.max(1, parsed)) : 1;
    } else {
      if (before.health.unlimited) {
        return {
          skipped: true,
          reason: 'Tài khoản đang có Năng lượng / Tim vô hạn.',
          sessionsCompleted: 0,
          xpGain: 0,
          before,
          after: before,
        };
      }
      if (before.health.hearts !== null) {
        const missing = Math.max(0, before.health.maxHearts - before.health.hearts);
        if (missing === 0) {
          return {
            skipped: true,
            reason: 'Tim / Năng lượng đã đầy sẵn!',
            sessionsCompleted: 0,
            xpGain: 0,
            before,
            after: before,
          };
        }
        count = Math.min(10, missing);
      } else if (
        before.health.energy !== null &&
        before.health.energy >= before.health.maxEnergy
      ) {
        return {
          skipped: true,
          reason: 'Năng lượng đã đầy sẵn!',
          sessionsCompleted: 0,
          xpGain: 0,
          before,
          after: before,
        };
      } else {
        count = 5;
      }
    }

    let accumulatedXp = 0;
    for (let i = 0; i < count; i += 1) {
      const res = await completePracticeSession(rawToken, {
        fromLanguage: before.fromLanguage,
        learningLanguage: before.learningLanguage,
        enableBonusPoints: false,
        shouldLearnThings: false,
        maxInLessonStreak: 15,
      });
      accumulatedXp += res.xpGain;
      if (i < count - 1) {
        await sleep(delayMs);
      }
    }

    const after = await getUserProfile(rawToken, todayDateStr);
    const totalXpGain = accumulatedXp || Math.max(0, after.totalXp - before.totalXp);

    return {
      skipped: false,
      sessionsCompleted: count,
      xpGain: totalXpGain,
      heartsBefore: before.health.hearts,
      heartsAfter: after.health.hearts,
      energyBefore: before.health.energy,
      energyAfter: after.health.energy,
      before,
      after,
    };
  }

  async function switchCourse(
    rawToken,
    { courseId, fromLanguage, learningLanguage, todayDateStr = getLocalDateString() } = {}
  ) {
    const cleanFrom = validateLangCode(fromLanguage, 'gốc (fromLanguage)');
    const cleanLearning = validateLangCode(learningLanguage, 'đang học (learningLanguage)');
    if (cleanFrom.toLowerCase() === cleanLearning.toLowerCase()) {
      throw createHttpError('Ngôn ngữ gốc và ngôn ngữ học không được trùng nhau.', 400);
    }

    const { token } = decodeJwtPayload(rawToken);
    const before = await getUserProfile(rawToken, todayDateStr);

    let resolvedCourseId = typeof courseId === 'string' && courseId.trim() ? courseId.trim() : null;
    if (!resolvedCourseId) {
      const match = before.courses.find(
        (c) =>
          c.fromLanguage.toLowerCase() === cleanFrom.toLowerCase() &&
          c.learningLanguage.toLowerCase() === cleanLearning.toLowerCase()
      );
      if (match?.id) {
        resolvedCourseId = match.id;
      }
    }

    const patchBody = {
      fromLanguage: cleanFrom,
      learningLanguage: cleanLearning,
    };
    if (resolvedCourseId) {
      patchBody.currentCourseId = resolvedCourseId;
    }

    await requestJson(`${DUOLINGO_BASE_URL}/2017-06-30/users/${encodeURIComponent(before.sub)}`, {
      method: 'PATCH',
      headers: buildHeaders(token),
      body: JSON.stringify(patchBody),
    });

    const after = await getUserProfile(rawToken, todayDateStr);

    return {
      previousCourse: {
        fromLanguage: before.fromLanguage,
        learningLanguage: before.learningLanguage,
        courseId: before.currentCourseId,
      },
      profile: after,
    };
  }

  return {
    getUserProfile,
    completePracticeSession,
    completeStorySession,
    completeStreak,
    refillFreeEnergy,
    switchCourse,
  };
}
