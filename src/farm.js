import { createHttpError, getLocalDateString } from './duolingo.js';

const MAX_FARM_LOGS = 25;

export function createFarmManager({
  duolingo,
  store,
  minDelayMs = 500,
  rateLimitCooldownMs = 5000,
}) {
  let state = 'idle'; // 'idle' | 'running' | 'stopping' | 'completed' | 'stopped' | 'error'
  let mode = 'practice';
  let effectiveMode = 'practice';
  let startedAt = null;
  let startedMs = 0;
  let finishedAt = null;
  let sessionsCompleted = 0;
  let maxSessions = 50;
  let xpGained = 0;
  let targetXp = 300;
  let currentTotalXp = null;
  let currentStreak = null;
  let currentHearts = null;
  let course = null;
  let refillsTriggered = 0;
  let lastMessage = 'Sẵn sàng chạy Farm XP.';
  let logs = [];

  let stopRequested = false;
  let activeLoopPromise = null;
  let cancelSleepFn = null;

  function addLog(type, text) {
    const entry = {
      time: new Date().toISOString(),
      type,
      text,
    };
    logs = [entry, ...logs].slice(0, MAX_FARM_LOGS);
    lastMessage = text;
  }

  function cancellableSleep(ms) {
    if (!ms || ms <= 0 || stopRequested) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        cancelSleepFn = null;
        resolve();
      }, ms);
      cancelSleepFn = () => {
        clearTimeout(timer);
        cancelSleepFn = null;
        resolve();
      };
    });
  }

  function computeXpPerMinute() {
    if (!startedMs || xpGained <= 0) return 0;
    const endMs = finishedAt ? new Date(finishedAt).getTime() : Date.now();
    const elapsedMinutes = Math.max((endMs - startedMs) / 60000, 1 / 60);
    return Math.round(xpGained / elapsedMinutes);
  }

  function getStatus() {
    return {
      running: state === 'running' || state === 'stopping',
      state,
      mode,
      effectiveMode,
      startedAt,
      finishedAt,
      sessionsCompleted,
      maxSessions,
      xpGained,
      targetXp,
      xpPerMinute: computeXpPerMinute(),
      currentTotalXp,
      currentStreak,
      currentHearts,
      course,
      refillsTriggered,
      lastMessage,
      logs,
    };
  }

  async function start(rawToken, options = {}) {
    if (state === 'running' || state === 'stopping') {
      throw createHttpError('Đang có tiến trình Farm XP chạy sẵn. Hãy dừng trước khi chạy mới.', 409);
    }

    const reqMode = options.mode === 'story' ? 'story' : 'practice';
    const parsedTargetXp = Number.parseInt(options.targetXp, 10);
    const cleanTargetXp = Number.isFinite(parsedTargetXp)
      ? Math.min(20000, Math.max(10, parsedTargetXp))
      : 300;

    const parsedMaxSessions = Number.parseInt(options.maxSessions, 10);
    const cleanMaxSessions = Number.isFinite(parsedMaxSessions)
      ? Math.min(500, Math.max(1, parsedMaxSessions))
      : 50;

    const parsedDelay = Number.parseInt(options.delayMs, 10);
    const cleanDelayMs = Number.isFinite(parsedDelay)
      ? Math.min(30000, Math.max(minDelayMs, parsedDelay))
      : Math.max(minDelayMs, 1500);

    const enableBonusPoints = Boolean(options.enableBonusPoints);
    const autoRefill = options.autoRefill !== undefined ? Boolean(options.autoRefill) : true;
    const todayDateStr =
      typeof options.todayDateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(options.todayDateStr)
        ? options.todayDateStr
        : getLocalDateString();

    // Validate token & load initial profile synchronously
    const initialProfile = await duolingo.getUserProfile(rawToken, todayDateStr);

    state = 'running';
    mode = reqMode;
    effectiveMode = reqMode;
    startedMs = Date.now();
    startedAt = new Date(startedMs).toISOString();
    finishedAt = null;
    sessionsCompleted = 0;
    maxSessions = cleanMaxSessions;
    xpGained = 0;
    targetXp = cleanTargetXp;
    currentTotalXp = initialProfile.totalXp;
    currentStreak = initialProfile.streak;
    currentHearts = initialProfile.health?.hearts ?? null;
    course = `${initialProfile.fromLanguage} → ${initialProfile.learningLanguage}`;
    refillsTriggered = 0;
    stopRequested = false;
    logs = [];

    addLog(
      'info',
      `Bắt đầu Farm XP (${reqMode === 'story' ? 'Truyện nhanh' : 'Luyện tập'}) • Mục tiêu: +${cleanTargetXp} XP (tối đa ${cleanMaxSessions} phiên).`
    );

    activeLoopPromise = (async () => {
      let activeFromLang = initialProfile.fromLanguage;
      let activeLearningLang = initialProfile.learningLanguage;
      const streakBefore = initialProfile.streak;
      let consecutiveErrors = 0;

      try {
        while (!stopRequested && xpGained < targetXp && sessionsCompleted < maxSessions) {
          // Auto-refill if hearts hit 0
          if (
            autoRefill &&
            !initialProfile.health?.unlimited &&
            currentHearts !== null &&
            currentHearts <= 0
          ) {
            addLog('warn', 'Tim/Năng lượng về 0 — đang tự động hồi năng lượng free...');
            const refillRes = await duolingo.refillFreeEnergy(rawToken, {
              sessions: 5,
              todayDateStr,
              delayMs: Math.min(cleanDelayMs, 500),
            });
            refillsTriggered += 1;
            currentHearts = refillRes.after?.health?.hearts ?? 5;
            currentTotalXp = refillRes.after?.totalXp ?? currentTotalXp;
            addLog('info', `Đã hồi năng lượng free (+${refillRes.sessionsCompleted} phiên hồi phục).`);
            if (stopRequested) break;
          }

          let sessionRes = null;
          try {
            if (effectiveMode === 'story') {
              try {
                sessionRes = await duolingo.completeStorySession(rawToken, {
                  fromLanguage: activeFromLang,
                  learningLanguage: activeLearningLang,
                  enableBonusPoints,
                });
                if (!sessionRes || sessionRes.xpGain <= 0) {
                  effectiveMode = 'practice';
                  addLog(
                    'warn',
                    'Truyện trả về 0 XP cho khóa học này — tự động chuyển sang chế độ Luyện tập chuẩn.'
                  );
                  sessionRes = await duolingo.completePracticeSession(rawToken, {
                    fromLanguage: activeFromLang,
                    learningLanguage: activeLearningLang,
                    enableBonusPoints,
                  });
                }
              } catch (storyErr) {
                if (storyErr?.statusCode === 401 || storyErr?.statusCode === 429) {
                  throw storyErr;
                }
                effectiveMode = 'practice';
                addLog(
                  'warn',
                  'Khóa học hiện tại không hỗ trợ Story nhanh — tự động chuyển sang Luyện tập chuẩn.'
                );
                sessionRes = await duolingo.completePracticeSession(rawToken, {
                  fromLanguage: activeFromLang,
                  learningLanguage: activeLearningLang,
                  enableBonusPoints,
                });
              }
            } else {
              sessionRes = await duolingo.completePracticeSession(rawToken, {
                fromLanguage: activeFromLang,
                learningLanguage: activeLearningLang,
                enableBonusPoints,
              });
            }

            consecutiveErrors = 0;
            sessionsCompleted += 1;

            let gainedThisSession = Number(sessionRes?.xpGain ?? 0);
            if (gainedThisSession <= 0) {
              const refreshed = await duolingo.getUserProfile(rawToken, todayDateStr);
              gainedThisSession = Math.max(0, refreshed.totalXp - (currentTotalXp ?? refreshed.totalXp));
              currentTotalXp = refreshed.totalXp;
              currentStreak = refreshed.streak;
              currentHearts = refreshed.health?.hearts ?? currentHearts;
            } else if (currentTotalXp !== null) {
              currentTotalXp += gainedThisSession;
            }

            xpGained += gainedThisSession;
            addLog(
              'xp',
              `Phiên #${sessionsCompleted}: +${gainedThisSession} XP (Tổng đã cày: +${xpGained}/${targetXp} XP)`
            );
          } catch (err) {
            consecutiveErrors += 1;
            if (err?.statusCode === 401) {
              addLog('error', err.message);
              state = 'error';
              break;
            }

            if (err?.statusCode === 429 && consecutiveErrors <= 3 && !stopRequested) {
              addLog(
                'warn',
                `Gặp giới hạn tần suất (429) — tạm nghỉ ${Math.round(rateLimitCooldownMs / 1000)}s rồi thử lại (${consecutiveErrors}/3)...`
              );
              await cancellableSleep(rateLimitCooldownMs);
              continue;
            }

            if (consecutiveErrors >= 3) {
              addLog('error', `Dừng do lỗi liên tiếp: ${err?.message || 'Lỗi không xác định'}`);
              state = 'error';
              break;
            }

            addLog('warn', `Lỗi tạm thời (${consecutiveErrors}/3): ${err?.message || 'Thử lại...'}`);
          }

          if (stopRequested || xpGained >= targetXp || sessionsCompleted >= maxSessions) {
            break;
          }

          await cancellableSleep(cleanDelayMs);
        }
      } finally {
        let finalProfile = null;
        try {
          finalProfile = await duolingo.getUserProfile(rawToken, todayDateStr);
          currentTotalXp = finalProfile.totalXp;
          currentStreak = finalProfile.streak;
          currentHearts = finalProfile.health?.hearts ?? currentHearts;
          if (xpGained === 0 && finalProfile.totalXp > initialProfile.totalXp) {
            xpGained = finalProfile.totalXp - initialProfile.totalXp;
          }
        } catch {
          // Ignore final sync error
        }

        finishedAt = new Date().toISOString();
        if (state !== 'error') {
          if (stopRequested) {
            state = 'stopped';
            addLog(
              'info',
              `Đã dừng Farm theo yêu cầu • Kết quả: +${xpGained} XP sau ${sessionsCompleted} phiên.`
            );
          } else {
            state = 'completed';
            addLog(
              'info',
              `Hoàn thành mục tiêu Farm! Tổng cộng: +${xpGained} XP sau ${sessionsCompleted} phiên.`
            );
          }
        }

        await store.appendHistory({
          type: 'farm',
          status: state === 'error' ? 'error' : 'success',
          username: finalProfile?.username || initialProfile.username || initialProfile.name || '',
          lessonsCompleted: sessionsCompleted,
          xpGain: xpGained,
          streakBefore,
          streakAfter: currentStreak ?? streakBefore,
          message:
            state === 'error'
              ? `Farm dừng do lỗi sau ${sessionsCompleted} phiên (+${xpGained} XP).`
              : `Farm XP (${state === 'stopped' ? 'Đã dừng' : 'Hoàn tất'}): +${xpGained} XP sau ${sessionsCompleted} phiên.`,
        });

        activeLoopPromise = null;
      }
    })();

    return getStatus();
  }

  async function stop() {
    if (state !== 'running' && state !== 'stopping') {
      return getStatus();
    }
    stopRequested = true;
    state = 'stopping';
    if (cancelSleepFn) {
      cancelSleepFn();
    }
    if (activeLoopPromise) {
      try {
        await activeLoopPromise;
      } catch {
        // Handled inside loop finally
      }
    }
    return getStatus();
  }

  return {
    getStatus,
    start,
    stop,
  };
}
