const state = {
  config: {
    hasSavedToken: false,
    maskedToken: null,
    tokenSub: null,
    history: [],
  },
  sessionToken: '',
  profile: null,
  lessons: 1,
  refillCount: 'auto',
  farmMode: 'practice',
  farm: null,
  editingToken: false,
  busy: false,
};

let farmPollTimer = null;

const el = {
  connectionPill: document.getElementById('connection-pill'),
  connectionPillText: document.getElementById('connection-pill-text'),
  streakFlame: document.getElementById('streak-flame'),
  streakCount: document.getElementById('streak-count'),
  todayBadge: document.getElementById('today-badge'),
  refreshBtn: document.getElementById('refresh-btn'),
  profileBar: document.getElementById('profile-bar'),
  profileAvatar: document.getElementById('profile-avatar'),
  profileName: document.getElementById('profile-name'),
  profileUsername: document.getElementById('profile-username'),
  profileCourse: document.getElementById('profile-course'),
  profileXp: document.getElementById('profile-xp'),
  profileHealth: document.getElementById('profile-health'),
  profileGems: document.getElementById('profile-gems'),
  profileEndDate: document.getElementById('profile-end-date'),

  lessonSelector: document.getElementById('lesson-selector'),
  skipIfDone: document.getElementById('skip-if-done'),
  completeBtn: document.getElementById('complete-btn'),
  completeBtnSpinner: document.getElementById('complete-btn-spinner'),
  completeBtnText: document.getElementById('complete-btn-text'),
  actionFeedback: document.getElementById('action-feedback'),

  refillSelector: document.getElementById('refill-selector'),
  refillBtn: document.getElementById('refill-btn'),
  refillBtnSpinner: document.getElementById('refill-btn-spinner'),
  refillBtnText: document.getElementById('refill-btn-text'),
  refillFeedback: document.getElementById('refill-feedback'),

  enrolledCoursesEmpty: document.getElementById('enrolled-courses-empty'),
  enrolledCourses: document.getElementById('enrolled-courses'),
  presetCourses: document.getElementById('preset-courses'),
  customCourseForm: document.getElementById('custom-course-form'),
  courseFromInput: document.getElementById('course-from-input'),
  courseLearningInput: document.getElementById('course-learning-input'),
  switchCourseBtn: document.getElementById('switch-course-btn'),
  courseFeedback: document.getElementById('course-feedback'),

  farmStatusBadge: document.getElementById('farm-status-badge'),
  farmModeSelector: document.getElementById('farm-mode-selector'),
  farmXpPresets: document.getElementById('farm-xp-presets'),
  farmTargetXp: document.getElementById('farm-target-xp'),
  farmMaxSessions: document.getElementById('farm-max-sessions'),
  farmDelaySelect: document.getElementById('farm-delay-select'),
  farmBonus: document.getElementById('farm-bonus'),
  farmAutoRefill: document.getElementById('farm-auto-refill'),
  farmStartBtn: document.getElementById('farm-start-btn'),
  farmStopBtn: document.getElementById('farm-stop-btn'),
  farmFeedback: document.getElementById('farm-feedback'),
  farmProgressPct: document.getElementById('farm-progress-pct'),
  farmProgressFill: document.getElementById('farm-progress-fill'),
  farmStatXp: document.getElementById('farm-stat-xp'),
  farmStatSessions: document.getElementById('farm-stat-sessions'),
  farmStatRate: document.getElementById('farm-stat-rate'),
  farmStatTotalXp: document.getElementById('farm-stat-total-xp'),
  farmLogs: document.getElementById('farm-logs'),

  savedTokenBox: document.getElementById('saved-token-box'),
  maskedToken: document.getElementById('masked-token'),
  savedTokenSub: document.getElementById('saved-token-sub'),
  changeTokenBtn: document.getElementById('change-token-btn'),
  deleteTokenBtn: document.getElementById('delete-token-btn'),
  tokenForm: document.getElementById('token-form'),
  tokenInput: document.getElementById('token-input'),
  toggleTokenVis: document.getElementById('toggle-token-vis'),
  saveTokenLocal: document.getElementById('save-token-local'),
  connectBtn: document.getElementById('connect-btn'),
  cancelChangeBtn: document.getElementById('cancel-change-btn'),
  tokenFeedback: document.getElementById('token-feedback'),
  consoleSnippet: document.getElementById('console-snippet'),
  copySnippetBtn: document.getElementById('copy-snippet-btn'),

  clearHistoryBtn: document.getElementById('clear-history-btn'),
  historyEmpty: document.getElementById('history-empty'),
  historyList: document.getElementById('history-list'),
};

function getLocalTodayDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function apiRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok) {
    const err = new Error(data?.error || `Yêu cầu thất bại (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
}

function showBanner(node, type, message) {
  if (!message) {
    node.className = 'feedback-banner hidden';
    node.textContent = '';
    return;
  }
  node.className = `feedback-banner feedback-banner--${type}`;
  node.textContent = message;
}

function formatDateTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function formatTimeShort(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatHealthLabel(health) {
  if (!health) return '❤️ Sẵn sàng';
  if (health.unlimited) return '♾️ Vô hạn';
  if (typeof health.energy === 'number') {
    return `⚡ ${health.energy}/${health.maxEnergy}`;
  }
  if (typeof health.hearts === 'number') {
    return `❤️ ${health.hearts}/${health.maxHearts}`;
  }
  return '❤️ Sẵn sàng';
}

function hasActiveToken() {
  return Boolean(state.config.hasSavedToken || state.sessionToken || el.tokenInput.value.trim());
}

function getInlineTokenOverride() {
  const typed = el.tokenInput.value.trim();
  if (typed) return typed;
  if (state.sessionToken) return state.sessionToken;
  return undefined;
}

function renderConnectionPill() {
  if (state.profile) {
    el.connectionPill.className = 'status-pill status-pill--connected';
    el.connectionPillText.textContent = `Đã kết nối: ${state.profile.username || state.profile.name}`;
    return;
  }
  if (state.config.hasSavedToken || state.sessionToken) {
    el.connectionPill.className = 'status-pill status-pill--neutral';
    el.connectionPillText.textContent = 'Đã có token (chờ kiểm tra)';
    return;
  }
  el.connectionPill.className = 'status-pill status-pill--neutral';
  el.connectionPillText.textContent = 'Chưa kết nối';
}

function renderProfile() {
  const p = state.profile;
  const farmRunning = Boolean(state.farm?.running);

  if (!p) {
    el.streakCount.textContent = '--';
    el.streakFlame.className = 'streak-flame streak-flame--idle';
    el.todayBadge.className = 'today-badge today-badge--neutral';
    el.todayBadge.textContent = 'Chưa có dữ liệu';
    el.profileBar.classList.add('hidden');
    el.refreshBtn.disabled = !hasActiveToken() || state.busy || farmRunning;
    return;
  }

  el.streakCount.textContent = String(p.streak ?? 0);
  if (p.streakExtendedToday) {
    el.streakFlame.className = 'streak-flame streak-flame--done';
    el.todayBadge.className = 'today-badge today-badge--done';
    el.todayBadge.textContent = '✓ Đã giữ streak hôm nay';
  } else {
    el.streakFlame.className = 'streak-flame streak-flame--pending';
    el.todayBadge.className = 'today-badge today-badge--pending';
    el.todayBadge.textContent = '⏳ Chưa hoàn thành hôm nay';
  }

  el.profileBar.classList.remove('hidden');
  el.profileName.textContent = p.name || p.username || 'Duolingo User';
  el.profileUsername.textContent = p.username ? `@${p.username}` : `ID: ${p.sub}`;
  el.profileCourse.textContent = `${p.fromLanguage} → ${p.learningLanguage}`;
  el.profileXp.textContent = `${Number(p.totalXp || 0).toLocaleString('vi-VN')} XP`;
  el.profileHealth.textContent = formatHealthLabel(p.health);
  el.profileGems.textContent = `💎 ${Number(p.gems || 0).toLocaleString('vi-VN')}`;
  el.profileEndDate.textContent = p.streakEndDate || 'Chưa có';

  el.profileAvatar.replaceChildren();
  if (p.picture) {
    const img = document.createElement('img');
    img.src = p.picture;
    img.alt = p.name || 'Avatar';
    el.profileAvatar.appendChild(img);
  } else {
    el.profileAvatar.textContent = (p.name || p.username || 'D').charAt(0).toUpperCase();
  }

  el.refreshBtn.disabled = state.busy || farmRunning;
}

function renderCourses() {
  const courses = state.profile?.courses || [];
  const disabled = state.busy || Boolean(state.farm?.running);

  for (const chip of el.presetCourses.querySelectorAll('.chip-btn')) {
    chip.disabled = disabled;
  }
  el.switchCourseBtn.disabled = disabled;

  if (!courses.length) {
    el.enrolledCoursesEmpty.classList.remove('hidden');
    el.enrolledCourses.classList.add('hidden');
    el.enrolledCourses.replaceChildren();
    return;
  }

  el.enrolledCoursesEmpty.classList.add('hidden');
  el.enrolledCourses.classList.remove('hidden');
  el.enrolledCourses.replaceChildren();

  for (const c of courses) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `course-pill-btn${c.isCurrent ? ' active' : ''}`;
    btn.disabled = disabled || c.isCurrent;
    btn.dataset.courseId = c.id || '';
    btn.dataset.from = c.fromLanguage;
    btn.dataset.learning = c.learningLanguage;

    const top = document.createElement('div');
    top.className = 'course-pill-top';

    const title = document.createElement('span');
    title.textContent = c.title || `${c.fromLanguage} → ${c.learningLanguage}`;
    top.appendChild(title);

    if (c.isCurrent) {
      const tag = document.createElement('span');
      tag.className = 'course-active-tag';
      tag.textContent = 'Đang học';
      top.appendChild(tag);
    }

    const sub = document.createElement('div');
    sub.className = 'course-pill-sub';
    sub.textContent = `${c.fromLanguage} → ${c.learningLanguage} • ${Number(c.xp || 0).toLocaleString('vi-VN')} XP`;

    btn.appendChild(top);
    btn.appendChild(sub);
    el.enrolledCourses.appendChild(btn);
  }
}

function renderFarm() {
  const f = state.farm;
  const running = Boolean(f?.running);

  el.farmStartBtn.classList.toggle('hidden', running);
  el.farmStopBtn.classList.toggle('hidden', !running);
  el.farmStartBtn.disabled = state.busy || running;
  el.farmTargetXp.disabled = running;
  el.farmMaxSessions.disabled = running;
  el.farmDelaySelect.disabled = running;
  el.farmBonus.disabled = running;
  el.farmAutoRefill.disabled = running;

  if (!f || f.state === 'idle') {
    el.farmStatusBadge.className = 'today-badge today-badge--neutral';
    el.farmStatusBadge.textContent = 'Đang nghỉ';
    el.farmProgressPct.textContent = '0%';
    el.farmProgressFill.style.width = '0%';
    el.farmStatXp.textContent = '+0 XP';
    el.farmStatSessions.textContent = `0 / ${el.farmMaxSessions.value || 50}`;
    el.farmStatRate.textContent = '0 XP/phút';
    el.farmStatTotalXp.textContent = state.profile
      ? `${Number(state.profile.totalXp || 0).toLocaleString('vi-VN')} XP`
      : '--';
    return;
  }

  const statusMap = {
    running: { cls: 'today-badge--pending', text: '🚀 Đang chạy Farm...' },
    stopping: { cls: 'today-badge--pending', text: '⏳ Đang dừng...' },
    completed: { cls: 'today-badge--done', text: '✓ Hoàn thành mục tiêu' },
    stopped: { cls: 'today-badge--neutral', text: '⏹ Đã dừng' },
    error: { cls: 'today-badge--pending', text: '⚠️ Dừng do lỗi' },
  };
  const badgeInfo = statusMap[f.state] || statusMap.stopped;
  el.farmStatusBadge.className = `today-badge ${badgeInfo.cls}`;
  el.farmStatusBadge.textContent = badgeInfo.text;

  const xpRatio = f.targetXp > 0 ? f.xpGained / f.targetXp : 0;
  const sessRatio = f.maxSessions > 0 ? f.sessionsCompleted / f.maxSessions : 0;
  const pct = Math.min(100, Math.round(Math.max(xpRatio, sessRatio) * 100));

  el.farmProgressPct.textContent = `${pct}%`;
  el.farmProgressFill.style.width = `${pct}%`;
  el.farmStatXp.textContent = `+${Number(f.xpGained || 0).toLocaleString('vi-VN')} XP`;
  el.farmStatSessions.textContent = `${f.sessionsCompleted} / ${f.maxSessions}`;
  el.farmStatRate.textContent = `${Number(f.xpPerMinute || 0).toLocaleString('vi-VN')} XP/phút`;
  el.farmStatTotalXp.textContent =
    f.currentTotalXp !== null && f.currentTotalXp !== undefined
      ? `${Number(f.currentTotalXp).toLocaleString('vi-VN')} XP`
      : '--';

  el.farmLogs.replaceChildren();
  if (!f.logs || f.logs.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'farm-log-empty';
    empty.textContent = 'Chưa có nhật ký.';
    el.farmLogs.appendChild(empty);
  } else {
    for (const log of f.logs) {
      const li = document.createElement('li');
      li.className = `farm-log-item--${log.type || 'info'}`;
      li.textContent = `[${formatTimeShort(log.time)}] ${log.text}`;
      el.farmLogs.appendChild(li);
    }
  }
}

function renderTokenSection() {
  const hasSaved = state.config.hasSavedToken;
  if (hasSaved && !state.editingToken) {
    el.savedTokenBox.classList.remove('hidden');
    el.tokenForm.classList.add('hidden');
    el.maskedToken.textContent = state.config.maskedToken || 'Đã lưu';
    el.savedTokenSub.textContent = state.config.tokenSub || '--';
  } else {
    el.savedTokenBox.classList.add('hidden');
    el.tokenForm.classList.remove('hidden');
    el.cancelChangeBtn.classList.toggle('hidden', !hasSaved);
  }
}

function renderHistory() {
  const items = state.config.history || [];
  el.clearHistoryBtn.disabled = items.length === 0 || state.busy;
  if (items.length === 0) {
    el.historyEmpty.classList.remove('hidden');
    el.historyList.classList.add('hidden');
    el.historyList.replaceChildren();
    return;
  }

  el.historyEmpty.classList.add('hidden');
  el.historyList.classList.remove('hidden');
  el.historyList.replaceChildren();

  const badgeLabels = {
    success: 'Thành công',
    skipped: 'Đã bỏ qua',
    error: 'Lỗi',
  };

  const typeLabels = {
    streak: 'Streak',
    refill: 'Hồi NL',
    course: 'Đổi khóa',
    farm: 'Farm XP',
  };

  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'history-item';

    const left = document.createElement('div');
    left.className = 'history-left';

    const badge = document.createElement('span');
    const st = item.status === 'success' || item.status === 'skipped' ? item.status : 'error';
    badge.className = `history-badge history-badge--${st}`;
    badge.textContent = badgeLabels[st];
    left.appendChild(badge);

    if (item.type && typeLabels[item.type]) {
      const typeTag = document.createElement('span');
      typeTag.className = 'history-type-tag';
      typeTag.textContent = typeLabels[item.type];
      left.appendChild(typeTag);
    }

    const msg = document.createElement('span');
    msg.className = 'history-msg';
    msg.textContent = item.message || '';
    left.appendChild(msg);

    const right = document.createElement('div');
    right.className = 'history-right';

    if (item.xpGain > 0) {
      const xp = document.createElement('span');
      xp.className = 'history-xp';
      xp.textContent = `+${item.xpGain} XP`;
      right.appendChild(xp);
    }

    if (item.streakAfter !== null && item.streakAfter !== undefined) {
      const streakSpan = document.createElement('span');
      streakSpan.textContent = `🔥 ${item.streakAfter} ngày`;
      right.appendChild(streakSpan);
    }

    const timeSpan = document.createElement('span');
    timeSpan.textContent = formatDateTime(item.timestamp);
    right.appendChild(timeSpan);

    li.appendChild(left);
    li.appendChild(right);
    el.historyList.appendChild(li);
  }
}

function setBusy(
  busy,
  {
    streakLabel = 'Hoàn thành Streak ngay',
    refillLabel = '⚡ Hồi Năng Lượng Free ngay',
    spinnerTarget = null,
  } = {}
) {
  state.busy = busy;
  const farmRunning = Boolean(state.farm?.running);

  el.completeBtn.disabled = busy || farmRunning;
  el.completeBtnSpinner.classList.toggle('hidden', !(busy && spinnerTarget === 'streak'));
  el.completeBtnText.textContent = streakLabel;

  el.refillBtn.disabled = busy || farmRunning;
  el.refillBtnSpinner.classList.toggle('hidden', !(busy && spinnerTarget === 'refill'));
  el.refillBtnText.textContent = refillLabel;

  el.connectBtn.disabled = busy || farmRunning;
  el.refreshBtn.disabled = busy || farmRunning || !hasActiveToken();
  el.deleteTokenBtn.disabled = busy || farmRunning;
  el.clearHistoryBtn.disabled = busy || !(state.config.history?.length);
  renderCourses();
  renderFarm();
}

function renderAll() {
  renderConnectionPill();
  renderProfile();
  renderCourses();
  renderFarm();
  renderTokenSection();
  renderHistory();
}

async function refreshConfig() {
  const data = await apiRequest('/api/config');
  state.config = data.config;
}

async function refreshStatus({ silent = false } = {}) {
  try {
    if (!silent) showBanner(el.actionFeedback, '', '');
    const data = await apiRequest('/api/status', {
      method: 'POST',
      body: JSON.stringify({
        token: getInlineTokenOverride(),
        todayDate: getLocalTodayDate(),
      }),
    });
    state.profile = data.profile;
    renderAll();
  } catch (err) {
    state.profile = null;
    renderAll();
    el.connectionPill.className = 'status-pill status-pill--error';
    el.connectionPillText.textContent = 'Lỗi kết nối';
    if (!silent) {
      showBanner(el.tokenFeedback, 'error', err.message);
    }
  }
}

function startFarmPolling() {
  if (farmPollTimer) return;
  farmPollTimer = setInterval(async () => {
    try {
      const data = await apiRequest('/api/farm/status');
      const wasRunning = Boolean(state.farm?.running);
      state.farm = data.farm;
      renderFarm();

      if (wasRunning && !data.farm.running) {
        stopFarmPolling();
        await Promise.allSettled([refreshConfig(), refreshStatus({ silent: true })]);
        renderAll();
      }
    } catch {
      stopFarmPolling();
    }
  }, 1000);
}

function stopFarmPolling() {
  if (farmPollTimer) {
    clearInterval(farmPollTimer);
    farmPollTimer = null;
  }
}

async function init() {
  try {
    const [cfgData, farmData] = await Promise.all([
      apiRequest('/api/config'),
      apiRequest('/api/farm/status'),
    ]);
    state.config = cfgData.config;
    state.farm = farmData.farm;
    renderAll();

    if (state.config.hasSavedToken) {
      await refreshStatus({ silent: false });
    }
    if (state.farm?.running) {
      startFarmPolling();
    }
  } catch (err) {
    showBanner(el.actionFeedback, 'error', err.message);
  }
}

// Lesson selector (Streak)
el.lessonSelector.addEventListener('click', (event) => {
  const btn = event.target.closest('.lesson-btn');
  if (!btn || state.busy) return;
  const count = Number(btn.dataset.lessons || 1);
  state.lessons = count;
  for (const node of el.lessonSelector.querySelectorAll('.lesson-btn')) {
    node.classList.toggle('active', Number(node.dataset.lessons) === count);
  }
});

// Refill selector
el.refillSelector.addEventListener('click', (event) => {
  const btn = event.target.closest('.lesson-btn');
  if (!btn || state.busy) return;
  const val = btn.dataset.refill || 'auto';
  state.refillCount = val;
  for (const node of el.refillSelector.querySelectorAll('.lesson-btn')) {
    node.classList.toggle('active', node.dataset.refill === val);
  }
});

// Refresh status
el.refreshBtn.addEventListener('click', async () => {
  if (state.busy) return;
  setBusy(true, { streakLabel: 'Đang làm mới...' });
  await refreshStatus({ silent: false });
  setBusy(false);
});

// Complete streak
el.completeBtn.addEventListener('click', async () => {
  if (state.busy) return;
  if (!hasActiveToken()) {
    showBanner(el.actionFeedback, 'error', 'Vui lòng nhập và kết nối jwt_token trước khi chạy.');
    el.tokenInput.focus();
    return;
  }

  showBanner(el.actionFeedback, '', '');
  showBanner(el.tokenFeedback, '', '');
  setBusy(true, {
    streakLabel: `Đang chạy ${state.lessons} bài luyện tập...`,
    spinnerTarget: 'streak',
  });

  try {
    const data = await apiRequest('/api/complete', {
      method: 'POST',
      body: JSON.stringify({
        token: getInlineTokenOverride(),
        lessons: state.lessons,
        skipIfDoneToday: el.skipIfDone.checked,
        todayDate: getLocalTodayDate(),
      }),
    });

    const { result, historyEntry } = data;
    state.profile = result.after;
    if (historyEntry) {
      state.config.history = [historyEntry, ...(state.config.history || [])].slice(0, 30);
    }

    if (result.skipped) {
      showBanner(
        el.actionFeedback,
        'info',
        `${result.reason} Streak hiện tại: ${result.after.streak} ngày.`
      );
    } else {
      showBanner(
        el.actionFeedback,
        'success',
        `Hoàn thành ${result.lessonsCompleted} bài học! +${result.xpGain} XP • Streak: ${result.before.streak} → ${result.after.streak} ngày.`
      );
    }
  } catch (err) {
    if (err.data?.historyEntry) {
      state.config.history = [err.data.historyEntry, ...(state.config.history || [])].slice(0, 30);
    }
    showBanner(el.actionFeedback, 'error', err.message);
  } finally {
    setBusy(false);
    renderAll();
  }
});

// Free Energy / Hearts Refill
el.refillBtn.addEventListener('click', async () => {
  if (state.busy) return;
  if (!hasActiveToken()) {
    showBanner(el.refillFeedback, 'error', 'Vui lòng nhập và kết nối jwt_token trước.');
    el.tokenInput.focus();
    return;
  }

  showBanner(el.refillFeedback, '', '');
  setBusy(true, {
    refillLabel: 'Đang hồi năng lượng free...',
    spinnerTarget: 'refill',
  });

  try {
    const data = await apiRequest('/api/refill', {
      method: 'POST',
      body: JSON.stringify({
        token: getInlineTokenOverride(),
        sessions: state.refillCount,
        todayDate: getLocalTodayDate(),
      }),
    });

    const { result, historyEntry } = data;
    state.profile = result.after;
    if (historyEntry) {
      state.config.history = [historyEntry, ...(state.config.history || [])].slice(0, 30);
    }

    if (result.skipped) {
      showBanner(el.refillFeedback, 'info', result.reason);
    } else {
      const healthText = formatHealthLabel(result.after?.health);
      showBanner(
        el.refillFeedback,
        'success',
        `Đã hồi phục miễn phí qua ${result.sessionsCompleted} phiên (0 Gems)! Trạng thái: ${healthText} (+${result.xpGain} XP).`
      );
    }
  } catch (err) {
    if (err.data?.historyEntry) {
      state.config.history = [err.data.historyEntry, ...(state.config.history || [])].slice(0, 30);
    }
    showBanner(el.refillFeedback, 'error', err.message);
  } finally {
    setBusy(false);
    renderAll();
  }
});

// Course switcher helper
async function performSwitchCourse({ courseId, fromLanguage, learningLanguage }) {
  if (state.busy) return;
  if (!hasActiveToken()) {
    showBanner(el.courseFeedback, 'error', 'Vui lòng nhập và kết nối jwt_token trước.');
    el.tokenInput.focus();
    return;
  }

  showBanner(el.courseFeedback, '', '');
  setBusy(true);

  try {
    const data = await apiRequest('/api/course/switch', {
      method: 'POST',
      body: JSON.stringify({
        token: getInlineTokenOverride(),
        courseId,
        fromLanguage,
        learningLanguage,
        todayDate: getLocalTodayDate(),
      }),
    });

    state.profile = data.result.profile;
    if (data.historyEntry) {
      state.config.history = [data.historyEntry, ...(state.config.history || [])].slice(0, 30);
    }
    showBanner(
      el.courseFeedback,
      'success',
      `Đã chuyển sang khóa học ${data.result.profile.fromLanguage} → ${data.result.profile.learningLanguage}!`
    );
  } catch (err) {
    showBanner(el.courseFeedback, 'error', err.message);
  } finally {
    setBusy(false);
    renderAll();
  }
}

el.enrolledCourses.addEventListener('click', (event) => {
  const btn = event.target.closest('.course-pill-btn');
  if (!btn || btn.disabled) return;
  performSwitchCourse({
    courseId: btn.dataset.courseId || undefined,
    fromLanguage: btn.dataset.from,
    learningLanguage: btn.dataset.learning,
  });
});

el.presetCourses.addEventListener('click', (event) => {
  const btn = event.target.closest('.chip-btn');
  if (!btn || btn.disabled) return;
  performSwitchCourse({
    fromLanguage: btn.dataset.from,
    learningLanguage: btn.dataset.learning,
  });
});

el.customCourseForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const fromLanguage = el.courseFromInput.value.trim();
  const learningLanguage = el.courseLearningInput.value.trim();
  if (!fromLanguage || !learningLanguage) {
    showBanner(el.courseFeedback, 'error', 'Vui lòng nhập đủ mã ngôn ngữ gốc và ngôn ngữ cần học.');
    return;
  }
  performSwitchCourse({ fromLanguage, learningLanguage });
});

// Farm controls
el.farmModeSelector.addEventListener('click', (event) => {
  const btn = event.target.closest('.mode-btn');
  if (!btn || state.farm?.running) return;
  state.farmMode = btn.dataset.mode || 'practice';
  for (const node of el.farmModeSelector.querySelectorAll('.mode-btn')) {
    node.classList.toggle('active', node.dataset.mode === state.farmMode);
  }
});

el.farmXpPresets.addEventListener('click', (event) => {
  const btn = event.target.closest('.mini-chip');
  if (!btn || state.farm?.running) return;
  const xp = Number(btn.dataset.xp || 300);
  el.farmTargetXp.value = String(xp);
  for (const node of el.farmXpPresets.querySelectorAll('.mini-chip')) {
    node.classList.toggle('active', Number(node.dataset.xp) === xp);
  }
});

el.farmStartBtn.addEventListener('click', async () => {
  if (state.busy || state.farm?.running) return;
  if (!hasActiveToken()) {
    showBanner(el.farmFeedback, 'error', 'Vui lòng nhập và kết nối jwt_token trước khi chạy Farm.');
    el.tokenInput.focus();
    return;
  }

  showBanner(el.farmFeedback, '', '');
  setBusy(true);

  try {
    const data = await apiRequest('/api/farm/start', {
      method: 'POST',
      body: JSON.stringify({
        token: getInlineTokenOverride(),
        mode: state.farmMode,
        targetXp: Number(el.farmTargetXp.value || 300),
        maxSessions: Number(el.farmMaxSessions.value || 50),
        delayMs: Number(el.farmDelaySelect.value || 1500),
        enableBonusPoints: el.farmBonus.checked,
        autoRefill: el.farmAutoRefill.checked,
        todayDate: getLocalTodayDate(),
      }),
    });
    state.farm = data.farm;
    startFarmPolling();
  } catch (err) {
    showBanner(el.farmFeedback, 'error', err.message);
  } finally {
    setBusy(false);
    renderAll();
  }
});

el.farmStopBtn.addEventListener('click', async () => {
  el.farmStopBtn.disabled = true;
  try {
    const data = await apiRequest('/api/farm/stop', { method: 'POST' });
    state.farm = data.farm;
    if (data.config) {
      state.config = data.config;
    }
    stopFarmPolling();
    await refreshStatus({ silent: true });
    showBanner(
      el.farmFeedback,
      'info',
      `Đã dừng Farm XP (+${data.farm.xpGained} XP sau ${data.farm.sessionsCompleted} phiên).`
    );
  } catch (err) {
    showBanner(el.farmFeedback, 'error', err.message);
  } finally {
    el.farmStopBtn.disabled = false;
    renderAll();
  }
});

// Token form
el.tokenForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (state.busy) return;

  const rawToken = el.tokenInput.value.trim();
  if (!rawToken) {
    showBanner(el.tokenFeedback, 'error', 'Vui lòng dán jwt_token trước.');
    return;
  }

  showBanner(el.tokenFeedback, '', '');
  setBusy(true, { streakLabel: 'Đang kiểm tra token...' });

  try {
    if (el.saveTokenLocal.checked) {
      const data = await apiRequest('/api/token', {
        method: 'POST',
        body: JSON.stringify({
          token: rawToken,
          verify: true,
          todayDate: getLocalTodayDate(),
        }),
      });
      state.config = data.config;
      state.profile = data.profile;
      state.sessionToken = '';
      state.editingToken = false;
      el.tokenInput.value = '';
      showBanner(el.tokenFeedback, 'success', 'Kết nối thành công và đã lưu token trên máy.');
    } else {
      const data = await apiRequest('/api/status', {
        method: 'POST',
        body: JSON.stringify({
          token: rawToken,
          todayDate: getLocalTodayDate(),
        }),
      });
      state.sessionToken = rawToken;
      state.profile = data.profile;
      state.editingToken = false;
      showBanner(
        el.tokenFeedback,
        'info',
        'Kết nối thành công (chỉ dùng cho phiên hiện tại, không lưu ổ đĩa).'
      );
    }
  } catch (err) {
    showBanner(el.tokenFeedback, 'error', err.message);
  } finally {
    setBusy(false);
    renderAll();
  }
});

el.toggleTokenVis.addEventListener('click', () => {
  const isPassword = el.tokenInput.type === 'password';
  el.tokenInput.type = isPassword ? 'text' : 'password';
  el.toggleTokenVis.textContent = isPassword ? 'Ẩn' : 'Hiện';
});

el.changeTokenBtn.addEventListener('click', () => {
  state.editingToken = true;
  showBanner(el.tokenFeedback, '', '');
  renderTokenSection();
  el.tokenInput.focus();
});

el.cancelChangeBtn.addEventListener('click', () => {
  state.editingToken = false;
  el.tokenInput.value = '';
  renderTokenSection();
});

el.deleteTokenBtn.addEventListener('click', async () => {
  if (state.busy) return;
  setBusy(true);
  try {
    const data = await apiRequest('/api/token', { method: 'DELETE' });
    state.config = data.config;
    state.profile = null;
    state.sessionToken = '';
    state.editingToken = false;
    showBanner(el.tokenFeedback, 'info', 'Đã xóa token đã lưu khỏi máy.');
  } catch (err) {
    showBanner(el.tokenFeedback, 'error', err.message);
  } finally {
    setBusy(false);
    renderAll();
  }
});

el.clearHistoryBtn.addEventListener('click', async () => {
  if (state.busy) return;
  setBusy(true);
  try {
    const data = await apiRequest('/api/history', { method: 'DELETE' });
    state.config = data.config;
  } catch (err) {
    showBanner(el.actionFeedback, 'error', err.message);
  } finally {
    setBusy(false);
    renderAll();
  }
});

el.copySnippetBtn.addEventListener('click', async () => {
  const text = el.consoleSnippet.textContent.trim();
  try {
    await navigator.clipboard.writeText(text);
    el.copySnippetBtn.textContent = 'Đã copy';
    setTimeout(() => {
      el.copySnippetBtn.textContent = 'Copy';
    }, 1800);
  } catch {
    el.copySnippetBtn.textContent = 'Lỗi copy';
  }
});

init();
