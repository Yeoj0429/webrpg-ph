if (!sessionStorage.getItem('webrpg_admin_token')) {
  window.location.replace('login.html');
}

function logoutAdmin() {
  sessionStorage.removeItem('webrpg_admin_token');
  sessionStorage.removeItem('webrpg_admin_user');
  localStorage.removeItem('token');
  localStorage.removeItem('webrpg_token');
  localStorage.removeItem('role');
  localStorage.removeItem('user_id');
  localStorage.removeItem('username');
  window.location.replace('login.html');
}

const state = {
  activeView: 'dashboard',
  totalLearners: 0,
  totalAssessments: 0,
  totalQuestions: 0,
  socialEngDecisions: 0,
  socialEngAccuracy: 0,
  lessons: [],
  demographics: [],
  scoreBreakdown: [],
  currentQuestions: [],
  itemAnalysis: [],
  npcs: [],
  rewards: []
};

const VIEW_META = {
  dashboard: { title: 'DASHBOARD OVERVIEW', label: 'Dashboard' },
  analytics: { title: 'ITEM ANALYSIS & TELEMETRY', label: 'Item Analysis & Telemetry' },
  lessons: { title: 'LESSON MODULES', label: 'Lesson Modules' },
  quizzes: { title: 'QUIZ MATRIX', label: 'Quiz Matrix' },
  npcs: { title: 'SOCIAL ENGINEERING NPCS', label: 'NPC Scenarios' },
  rewards: { title: 'REWARDS CATALOG', label: 'Rewards Catalog' },
  users: { title: 'USERS MANAGEMENT', label: 'Users Management' }
};

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(title, message, isError = false) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const toast = document.createElement('div');
  toast.className = `cp-toast${isError ? ' error' : ''}`;
  toast.innerHTML = `<strong>${escapeHtml(title)}</strong><span>${escapeHtml(message)}</span>`;
  stack.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.25s ease';
    setTimeout(() => toast.remove(), 260);
  }, 3200);
}

function closeNotifyModal() {
  document.getElementById('notify-modal')?.classList.add('hidden');
}

function toggleAdminNavDropdown() {
  document.getElementById('admin-nav-dropdown')?.classList.toggle('open');
}

function toggleAdminDrawer() {
  const drawer = document.getElementById('admin-mobile-drawer');
  drawer?.classList.toggle('open');
  document.body.style.overflow = drawer?.classList.contains('open') ? 'hidden' : '';
}

function closeMobileChrome() {
  document.getElementById('admin-nav-dropdown')?.classList.remove('open');
  const drawer = document.getElementById('admin-mobile-drawer');
  if (drawer?.classList.contains('open')) {
    drawer.classList.remove('open');
    document.body.style.overflow = '';
  }
}

function renderTopbarActions(viewName) {
  const container = document.getElementById('topbar-actions');
  if (!container) return;

  if (viewName === 'lessons') {
    container.innerHTML = `
      <button type="button" class="cp-notch-btn cyan-btn" onclick="openAddLessonModal()">+ NEW LESSON</button>
    `;
  } else if (viewName === 'quizzes') {
    container.innerHTML = `
      <button type="button" class="cp-notch-btn magenta-btn" onclick="openAddQuestionModal()">+ ADD QUESTION</button>
    `;
  } else if (viewName === 'npcs') {
    container.innerHTML = `
      <button type="button" class="cp-notch-btn magenta-btn" onclick="openNpcModal()">+ NEW NPC</button>
      <button type="button" class="cp-notch-btn cyan-btn" onclick="loadNpcs()">↻ REFRESH</button>
    `;
  } else if (viewName === 'rewards') {
    container.innerHTML = `
      <button type="button" class="cp-notch-btn magenta-btn" onclick="openRewardModal()">+ NEW REWARD</button>
      <button type="button" class="cp-notch-btn cyan-btn" onclick="loadRewards()">↻ REFRESH</button>
    `;
  } else {
    container.innerHTML = `
      <button type="button" class="cp-notch-btn magenta-btn" onclick="exportAnalyticsToExcel()">⬇ EXPORT EXCEL (.XLSX)</button>
      <button type="button" class="cp-notch-btn cyan-btn" onclick="initDashboard()">↻ SYNC LIVE DB</button>
    `;
  }
}

function navigateAdminView(viewName) {
  state.activeView = viewName;

  document.querySelectorAll('.view-window').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`)?.classList.add('active');

  document.querySelectorAll('.side-link, .mobile-nav-opt').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });

  const meta = VIEW_META[viewName] || VIEW_META.dashboard;
  document.getElementById('workspace-title').textContent = meta.title;
  const mobileLabel = document.getElementById('mobile-admin-nav-label');
  if (mobileLabel) mobileLabel.textContent = meta.label;

  renderTopbarActions(viewName);
  closeMobileChrome();

  if (viewName === 'analytics') loadItemAnalysis();
  if (viewName === 'npcs') loadNpcs();
  if (viewName === 'rewards') loadRewards();
  if (viewName === 'users') window.loadAdminUsers?.();

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function checkDbHealth() {
  const chips = document.querySelectorAll('.admin-chip');
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    const isOnline = res.ok && data.db === 'connected';
    chips.forEach(chip => {
      chip.innerHTML = isOnline
        ? `<span class="pulse-dot"></span> TIDB ONLINE`
        : `<span class="pulse-dot" style="background:#FF2A6D; box-shadow:0 0 8px #FF2A6D;"></span> TIDB OFFLINE`;
      chip.style.borderColor = isOnline ? '' : 'rgba(255, 42, 109, 0.55)';
      chip.style.color = isOnline ? '' : '#ff85a9';
    });
  } catch {
    chips.forEach(chip => {
      chip.innerHTML = `<span class="pulse-dot" style="background:#FF2A6D; box-shadow:0 0 8px #FF2A6D;"></span> TIDB OFFLINE`;
      chip.style.borderColor = 'rgba(255, 42, 109, 0.55)';
      chip.style.color = '#ff85a9';
    });
  }
}

async function initDashboard() {
  renderTopbarActions(state.activeView);
  checkDbHealth();

  try {
    const [lessonsRes, analyticsRes] = await Promise.all([
      fetch('/api/admin/lesson-progress'),
      fetch('/api/admin/analytics')
    ]);

    if (lessonsRes.ok) {
      state.lessons = await lessonsRes.json();
    }

    if (analyticsRes.ok) {
      const data = await analyticsRes.json();
      state.totalLearners = data.totalLearners || 0;
      state.totalAssessments = data.totalAssessments || 0;
      state.totalQuestions = data.totalQuestions || 0;
      state.socialEngDecisions = data.socialEngDecisions || 0;
      state.socialEngAccuracy = data.socialEngAccuracy || 0;

      const totalAgeCount = (data.ageRows || []).reduce((s, r) => s + Number(r.count), 0) || 1;
      state.demographics = (data.ageRows || []).map(r => ({
        group: r.age_group,
        count: Number(r.count || 0),
        percent: Math.round((Number(r.count || 0) / totalAgeCount) * 100),
        avgScore: Number(r.avg_score || 0)
      }));

      state.scoreBreakdown = (data.scoreRows || []).map(r => ({
        label: r.category,
        score: Number(r.avg_score || 0)
      }));
    }
  } catch (e) {
    console.error('Database sync error:', e);
    showToast('SYNC ERROR', 'Could not reach live TiDB API.', true);
  }

  renderAll();
  await Promise.all([
    loadAssessmentQuestions(),
    loadItemAnalysis(),
    loadNpcs(),
    loadRewards()
  ]);
}

function renderAll() {
  renderKpiStrip();
  renderDashboardTables();
  renderLessonSelects();
  renderLessonsView();
  renderAnalyticsTelemetryTable();
}

function renderKpiStrip() {
  const lessons = state.lessons;
  const lessonCount = lessons.length;
  const avgSuccess = lessonCount
    ? (lessons.reduce((s, l) => s + Number(l.success_rate || 0), 0) / lessonCount).toFixed(1)
    : '0.0';
  const totalXp = lessons.reduce((s, l) => s + Number(l.xp_reward || 0), 0);

  const topLesson = lessons.reduce((best, cur) =>
    Number(cur.success_rate || 0) >= Number(best?.success_rate || 0) ? cur : best,
    lessons[0]
  );

  document.getElementById('kpi-learners').textContent = String(state.totalLearners);
  document.getElementById('kpi-pass-rate').textContent = `${avgSuccess}%`;
  document.getElementById('kpi-top-lesson').textContent = topLesson
    ? `Top: ${topLesson.location_name || 'Lesson ' + topLesson.lesson_id} (${topLesson.success_rate}%)`
    : '75% MST 4 Passing Standard';

  document.getElementById('kpi-social-acc').textContent = `${state.socialEngAccuracy}%`;
  document.getElementById('kpi-social-count').textContent = `${state.socialEngDecisions} Logged Decisions`;

  document.getElementById('kpi-assessments').textContent = String(state.totalAssessments);
  const avgAssess = lessonCount ? (state.totalAssessments / lessonCount).toFixed(1).replace(/\.0$/, '') : 0;
  document.getElementById('kpi-assessments-sub').textContent = `${avgAssess} Quizzes / Lesson`;

  document.getElementById('kpi-questions').textContent = String(state.totalQuestions);
  const avgQs = lessonCount ? (state.totalQuestions / lessonCount).toFixed(1).replace(/\.0$/, '') : 0;
  document.getElementById('kpi-questions-sub').textContent = `${avgQs} Prompts / Lesson`;

  document.getElementById('kpi-total-xp').textContent = `${totalXp} XP`;
  document.getElementById('kpi-modules-sub').textContent = `Across ${lessonCount} Active Modules`;
}

function renderDashboardTables() {
  const lessonTbody = document.getElementById('dashboard-lessons-tbody');
  lessonTbody.innerHTML = state.lessons.length
    ? state.lessons.map(l => {
        const rate = Number(l.success_rate || 0);
        const rateClass = rate >= 75 ? 'tag-pass' : rate > 0 ? 'tag-warn' : 'tag-muted';
        return `
          <tr>
            <td><strong>#0${l.lesson_id}</strong></td>
            <td style="color:var(--cyan-light);">${escapeHtml(l.location_name || 'Sector')}</td>
            <td><strong>${escapeHtml(l.title)}</strong></td>
            <td>${escapeHtml(l.mst4_weeks || '—')}</td>
            <td>${Number(l.total_attempts || 0)}</td>
            <td>${Number(l.avg_quiz || 0)}%</td>
            <td><span class="tag-badge ${rateClass}">${rate}%</span></td>
            <td>
              <button type="button" class="cp-notch-btn cyan-btn sm" onclick="openLessonModal(${l.lesson_id})">EDIT</button>
            </td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="8" style="text-align:center; color:var(--muted);">No lessons found.</td></tr>`;

  const scoreTbody = document.getElementById('dashboard-scores-tbody');
  scoreTbody.innerHTML = state.scoreBreakdown.length
    ? state.scoreBreakdown.map(s => {
        const passed = s.score >= 75;
        return `
          <tr>
            <td><strong>${escapeHtml(s.label)}</strong></td>
            <td><strong>${s.score}%</strong></td>
            <td><span class="tag-badge ${passed ? 'tag-pass' : 'tag-warn'}">${passed ? 'MEETS 75%' : 'BELOW 75%'}</span></td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="3" style="text-align:center; color:var(--muted);">No assessment scores yet.</td></tr>`;

  const ageTbody = document.getElementById('dashboard-age-tbody');
  ageTbody.innerHTML = state.demographics.length
    ? state.demographics.map(d => `
        <tr>
          <td><strong>${escapeHtml(d.group)}</strong></td>
          <td>${d.count}</td>
          <td>${d.percent}%</td>
          <td style="color:var(--cyan-light); font-weight:700;">${d.avgScore}%</td>
        </tr>
      `).join('')
    : `<tr><td colspan="4" style="text-align:center; color:var(--muted);">No learner demographics yet.</td></tr>`;
}

function renderLessonSelects() {
  const optionsHtml = state.lessons
    .map(l => `<option value="${l.lesson_id}">${escapeHtml(l.title)}</option>`)
    .join('');

  const quizSelect = document.getElementById('quiz-lesson-select');
  if (quizSelect) {
    const prev = quizSelect.value;
    quizSelect.innerHTML = optionsHtml;
    if (prev && state.lessons.some(l => String(l.lesson_id) === String(prev))) quizSelect.value = prev;
  }

  const npcFilter = document.getElementById('npc-lesson-filter');
  if (npcFilter) {
    const prev = npcFilter.value;
    npcFilter.innerHTML = `<option value="all">All Lessons</option>${optionsHtml}`;
    if (prev) npcFilter.value = prev;
  }

  const npcLessonSelect = document.getElementById('edit-npc-lesson');
  if (npcLessonSelect) npcLessonSelect.innerHTML = optionsHtml;

  const rewardLessonSelect = document.getElementById('new-reward-lesson');
  if (rewardLessonSelect) {
    rewardLessonSelect.innerHTML = `<option value="">Global / Any Lesson</option>${optionsHtml}`;
  }
}

function renderAnalyticsTelemetryTable() {
  const tbody = document.getElementById('analytics-lesson-tbody');
  if (!tbody) return;
  tbody.innerHTML = state.lessons.length
    ? state.lessons.map(l => `
        <tr>
          <td><strong>#0${l.lesson_id}</strong></td>
          <td style="color:var(--cyan-light);">${escapeHtml(l.location_name || 'Sector')}</td>
          <td><strong>${escapeHtml(l.title)}</strong></td>
          <td>${escapeHtml(l.mst4_weeks || '—')}</td>
          <td>${escapeHtml(l.dict_competency || '—')}</td>
          <td>${Number(l.avg_quiz || 0)}%</td>
          <td style="color:var(--green); font-weight:700;">${Number(l.success_rate || 0)}%</td>
          <td style="color:var(--magenta); font-weight:700;">${Number(l.xp_reward || 0)} XP</td>
        </tr>
      `).join('')
    : `<tr><td colspan="8" style="text-align:center; color:var(--muted);">No lesson telemetry yet.</td></tr>`;
}

function renderLessonsView() {
  const grid = document.getElementById('full-lessons-grid');
  if (!grid) return;
  grid.innerHTML = state.lessons.map(l => `
    <div class="cp-panel lesson-full-card">
      <div>
        <div class="lesson-meta-line">
          ${escapeHtml(l.location_name || 'SECTOR')} • ${escapeHtml(l.mst4_weeks || 'MST 4')} • ${Number(l.xp_reward || 0)} XP
        </div>
        <h3>${escapeHtml(l.title)}</h3>
        <p>${escapeHtml(l.content)}</p>
        ${l.dict_competency ? `<div class="lesson-brief"><strong>DICT:</strong> ${escapeHtml(l.dict_competency)}</div>` : ''}
        ${l.mission_3d_brief ? `<div class="lesson-brief"><strong>3D Mission:</strong> ${escapeHtml(l.mission_3d_brief)}</div>` : ''}
      </div>
      <div>
        <div class="lesson-stats-row">
          <span>PASS: ${Number(l.success_rate || 0)}%</span>
          <span>AVG: ${Number(l.avg_quiz || 0)}%</span>
          <span>ATTEMPTS: ${Number(l.total_attempts || 0)}</span>
        </div>
        <button type="button" class="cp-notch-btn cyan-btn full-w" onclick="openLessonModal(${l.lesson_id})">
          EDIT / DELETE LESSON
        </button>
      </div>
    </div>
  `).join('');
}

// ==========================================
// QUIZ ITEM ANALYSIS (NON-GRAPHIC TABLE)
// ==========================================
async function loadItemAnalysis() {
  try {
    const res = await fetch('/api/admin/item-analysis');
    const data = await res.json();
    if (res.ok && data.success) {
      state.itemAnalysis = data.items || [];
    }
  } catch (e) {
    console.error('Item analysis load error:', e);
  }
  renderItemAnalysisTable();
}

function renderItemAnalysisTable() {
  const tbody = document.getElementById('item-analysis-tbody');
  if (!tbody) return;

  const flagFilter = document.getElementById('filter-item-flag')?.value || 'all';
  const query = (document.getElementById('item-analysis-search')?.value || '').trim().toLowerCase();

  const filtered = state.itemAnalysis.filter(item => {
    const matchesFlag = flagFilter === 'all' || item.difficulty_flag === flagFilter;
    const matchesQuery = !query ||
      String(item.question_text || '').toLowerCase().includes(query) ||
      String(item.lesson_title || '').toLowerCase().includes(query);
    return matchesFlag && matchesQuery;
  });

  tbody.innerHTML = filtered.length
    ? filtered.map(item => {
        const badgeClass =
          item.difficulty_flag === 'NEEDS REVIEW' ? 'tag-danger'
          : item.difficulty_flag === 'ON TRACK' ? 'tag-pass'
          : 'tag-muted';
        return `
          <tr>
            <td><strong>#${item.question_id}</strong></td>
            <td>${escapeHtml(item.lesson_title)}</td>
            <td style="color:var(--muted);">${escapeHtml(String(item.assessment_type || '').toUpperCase())}</td>
            <td>${escapeHtml(item.question_text)}</td>
            <td style="color:var(--green); font-weight:700;">${Number(item.correct_count || 0)}</td>
            <td style="color:#ff85a9; font-weight:700;">${Number(item.incorrect_count || 0)}</td>
            <td><strong>${Number(item.miss_rate || 0)}%</strong></td>
            <td><span class="tag-badge ${badgeClass}">${escapeHtml(item.difficulty_flag)}</span></td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="8" style="text-align:center; color:var(--muted);">No matching quiz items.</td></tr>`;
}

// ==========================================
// LESSON CRUD
// ==========================================
function openAddLessonModal() {
  document.getElementById('modal-lesson-tag').textContent = 'NEW MODULE';
  document.getElementById('modal-lesson-heading').textContent = 'ADD LESSON MODULE';
  document.getElementById('edit-lesson-id').value = '';
  document.getElementById('edit-lesson-title').value = '';
  document.getElementById('edit-lesson-weeks').value = '';
  document.getElementById('edit-lesson-dict').value = '';
  document.getElementById('edit-lesson-content').value = '';
  document.getElementById('edit-lesson-brief').value = '';
  document.getElementById('edit-lesson-xp').value = 50;
  document.getElementById('delete-lesson-btn').style.display = 'none';
  document.getElementById('lesson-modal').classList.remove('hidden');
}

function openLessonModal(lessonId) {
  const lesson = state.lessons.find(l => l.lesson_id === lessonId);
  if (!lesson) return;
  document.getElementById('modal-lesson-tag').textContent = `LESSON #0${lesson.lesson_id}`;
  document.getElementById('modal-lesson-heading').textContent = 'EDIT LESSON MODULE';
  document.getElementById('edit-lesson-id').value = lesson.lesson_id;
  document.getElementById('edit-lesson-title').value = lesson.title || '';
  document.getElementById('edit-lesson-weeks').value = lesson.mst4_weeks || '';
  document.getElementById('edit-lesson-dict').value = lesson.dict_competency || '';
  document.getElementById('edit-lesson-content').value = lesson.content || '';
  document.getElementById('edit-lesson-brief').value = lesson.mission_3d_brief || '';
  document.getElementById('edit-lesson-xp').value = lesson.xp_reward || 50;
  document.getElementById('delete-lesson-btn').style.display = 'inline-block';
  document.getElementById('lesson-modal').classList.remove('hidden');
}

function closeLessonModal() {
  document.getElementById('lesson-modal').classList.add('hidden');
}

async function saveLessonEdit() {
  const rawId = document.getElementById('edit-lesson-id').value;
  const payload = {
    location_id: 1,
    title: document.getElementById('edit-lesson-title').value.trim(),
    mst4_weeks: document.getElementById('edit-lesson-weeks').value.trim() || null,
    dict_competency: document.getElementById('edit-lesson-dict').value.trim() || null,
    content: document.getElementById('edit-lesson-content').value.trim(),
    mission_3d_brief: document.getElementById('edit-lesson-brief').value.trim() || null,
    xp_reward: parseInt(document.getElementById('edit-lesson-xp').value, 10) || 50
  };

  if (!payload.title || !payload.content) {
    return showToast('MISSING FIELDS', 'Enter both a title and lesson content.', true);
  }

  try {
    const url = rawId ? `/api/admin/lessons/${rawId}` : '/api/admin/lessons';
    const method = rawId ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Save failed');
    closeLessonModal();
    showToast(rawId ? 'MODULE UPDATED' : 'MODULE CREATED', `${payload.title} saved to TiDB.`);
    await initDashboard();
  } catch {
    showToast('ERROR', 'Could not save lesson module.', true);
  }
}

async function deleteLesson() {
  const id = parseInt(document.getElementById('edit-lesson-id').value, 10);
  if (!id || !confirm('Delete this Lesson Module from the database?')) return;

  try {
    await fetch(`/api/admin/lessons/${id}`, { method: 'DELETE' });
    closeLessonModal();
    showToast('MODULE DELETED', `Lesson #${id} removed from TiDB.`);
    await initDashboard();
  } catch {
    showToast('ERROR', 'Could not delete lesson.', true);
  }
}

// ==========================================
// QUIZ MATRIX CRUD
// ==========================================
async function loadAssessmentQuestions() {
  const lessonId = document.getElementById('quiz-lesson-select')?.value || (state.lessons[0]?.lesson_id || 1);
  const type = document.getElementById('quiz-type-select')?.value || 'pre_test';

  try {
    const res = await fetch(`/api/admin/questions?lessonId=${lessonId}&assessmentType=${type}`);
    if (res.ok) {
      state.currentQuestions = await res.json();
    }
  } catch (e) {
    console.error('Questions load error:', e);
  }
  renderQuestionTable();
}

function renderQuestionTable() {
  const query = (document.getElementById('question-search')?.value || '').toLowerCase();
  const tbody = document.getElementById('questions-table-body');
  const previewBody = document.getElementById('dashboard-questions-preview');

  const filtered = state.currentQuestions
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) => String(q.question_text || '').toLowerCase().includes(query));

  if (tbody) {
    tbody.innerHTML = filtered.length
      ? filtered.map(({ q, idx }) => {
          const correctOpt = (q.options || []).find(o => o.is_correct) || (q.options || [])[0];
          return `
            <tr>
              <td><strong>#0${q.question_order}</strong></td>
              <td>${escapeHtml(q.question_text)}</td>
              <td style="color:var(--cyan-light);">${escapeHtml(correctOpt ? correctOpt.option_text : 'N/A')}</td>
              <td>${q.points || 1} PT</td>
              <td>
                <button type="button" class="cp-notch-btn cyan-btn sm" onclick="openQuestionModal(${idx})">EDIT</button>
              </td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="5" style="text-align:center; color:var(--muted);">No matching questions.</td></tr>`;
  }

  if (previewBody) {
    previewBody.innerHTML = state.currentQuestions.length
      ? state.currentQuestions.slice(0, 5).map((q, idx) => {
          const correctOpt = (q.options || []).find(o => o.is_correct) || (q.options || [])[0];
          return `
            <tr>
              <td><strong>#0${q.question_order}</strong></td>
              <td>${escapeHtml(q.question_text)}</td>
              <td style="color:var(--cyan-light);">${escapeHtml(correctOpt ? correctOpt.option_text : 'N/A')}</td>
              <td>
                <button type="button" class="cp-notch-btn cyan-btn sm" onclick="openQuestionModal(${idx})">EDIT</button>
              </td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="4" style="text-align:center; color:var(--muted);">No questions found for this assessment.</td></tr>`;
  }
}

function openAddQuestionModal() {
  document.getElementById('edit-question-index').value = '';
  document.getElementById('modal-question-tag').textContent = 'NEW QUESTION';
  document.getElementById('modal-question-heading').textContent = 'ADD QUESTION';
  document.getElementById('edit-question-text').value = '';
  document.getElementById('delete-question-btn').style.display = 'none';

  document.getElementById('modal-options-container').innerHTML = [0, 1, 2, 3].map(oIdx => `
    <div class="option-row">
      <input type="radio" name="modal-correct-opt" value="${oIdx}" ${oIdx === 0 ? 'checked' : ''} />
      <input type="text" id="modal-opt-text-${oIdx}" class="cp-input" placeholder="Option ${String.fromCharCode(65 + oIdx)}" />
    </div>
  `).join('');

  document.getElementById('question-modal').classList.remove('hidden');
}

function openQuestionModal(idx) {
  const q = state.currentQuestions[idx];
  if (!q) return;
  document.getElementById('edit-question-index').value = idx;
  document.getElementById('modal-question-tag').textContent = `QUESTION #0${q.question_order}`;
  document.getElementById('modal-question-heading').textContent = 'EDIT QUESTION';
  document.getElementById('edit-question-text').value = q.question_text || '';
  document.getElementById('delete-question-btn').style.display = 'inline-block';

  document.getElementById('modal-options-container').innerHTML = (q.options || []).map((opt, oIdx) => `
    <div class="option-row">
      <input type="radio" name="modal-correct-opt" value="${oIdx}" ${opt.is_correct ? 'checked' : ''} />
      <input type="text" id="modal-opt-text-${oIdx}" class="cp-input" value="${escapeHtml(opt.option_text)}" />
    </div>
  `).join('');

  document.getElementById('question-modal').classList.remove('hidden');
}

function closeQuestionModal() {
  document.getElementById('question-modal').classList.add('hidden');
}

async function saveQuestionModal() {
  const rawIdx = document.getElementById('edit-question-index').value;
  const question_text = document.getElementById('edit-question-text').value.trim();
  const selectedRadio = document.querySelector('input[name="modal-correct-opt"]:checked');
  const correctIdx = selectedRadio ? parseInt(selectedRadio.value, 10) : 0;

  if (!question_text) {
    return showToast('MISSING PROMPT', 'Please enter a question prompt.', true);
  }

  try {
    if (rawIdx === '') {
      const lessonId = document.getElementById('quiz-lesson-select').value || 1;
      const assessmentType = document.getElementById('quiz-type-select').value;
      const options = [0, 1, 2, 3].map(oIdx => ({
        option_text: document.getElementById(`modal-opt-text-${oIdx}`).value.trim() || `Option ${String.fromCharCode(65 + oIdx)}`,
        is_correct: oIdx === correctIdx ? 1 : 0
      }));

      await fetch('/api/admin/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lessonId, assessmentType, question_text, options })
      });

      closeQuestionModal();
      showToast('QUESTION ADDED', 'Saved to TiDB Cloud.');
      await initDashboard();
    } else {
      const idx = parseInt(rawIdx, 10);
      const q = state.currentQuestions[idx];
      q.question_text = question_text;
      q.options.forEach((opt, oIdx) => {
        opt.option_text = document.getElementById(`modal-opt-text-${oIdx}`).value;
        opt.is_correct = oIdx === correctIdx ? 1 : 0;
      });

      await fetch(`/api/admin/questions/${q.question_id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question_text: q.question_text, options: q.options })
      });

      closeQuestionModal();
      showToast('QUESTION SAVED', `Question #${q.question_order} updated.`);
      await loadAssessmentQuestions();
    }
  } catch {
    showToast('ERROR', 'Failed to save question.', true);
  }
}

async function deleteQuestionModal() {
  const idx = parseInt(document.getElementById('edit-question-index').value, 10);
  const q = state.currentQuestions[idx];
  if (!q || !confirm(`Delete Question #${q.question_order} from the database?`)) return;

  try {
    await fetch(`/api/admin/questions/${q.question_id}`, { method: 'DELETE' });
    closeQuestionModal();
    showToast('QUESTION DELETED', `Question #${q.question_order} removed.`);
    await initDashboard();
  } catch {
    showToast('ERROR', 'Could not delete question.', true);
  }
}

// ==========================================
// SOCIAL ENGINEERING NPC SCENARIOS CRUD
// ==========================================
async function loadNpcs() {
  try {
    const res = await fetch('/api/admin/npcs');
    const data = await res.json();
    if (res.ok && data.success) {
      state.npcs = data.npcs || [];
    }
  } catch (e) {
    console.error('NPC load error:', e);
  }
  renderNpcTable();
}

function renderNpcTable() {
  const tbody = document.getElementById('npcs-table-body');
  if (!tbody) return;

  const lessonFilter = document.getElementById('npc-lesson-filter')?.value || 'all';
  const filtered = state.npcs.filter(n => lessonFilter === 'all' || String(n.lesson_id) === String(lessonFilter));

  tbody.innerHTML = filtered.length
    ? filtered.map(n => `
        <tr>
          <td><strong>#${n.scenario_id}</strong></td>
          <td>${escapeHtml(n.lesson_title || `Lesson ${n.lesson_id}`)}</td>
          <td><strong>${escapeHtml(n.npc_name)}</strong></td>
          <td>
            <span class="tag-badge ${n.is_impostor ? 'tag-danger' : 'tag-pass'}">
              ${n.is_impostor ? 'IMPOSTOR' : 'GUIDE'}
            </span>
          </td>
          <td>${escapeHtml(String(n.tactic_type || 'none').replace(/_/g, ' ').toUpperCase())}</td>
          <td><span class="tag-badge tag-cyan">${escapeHtml(String(n.expected_action || '').replace(/_/g, ' ').toUpperCase())}</span></td>
          <td>${Number(n.xp_reward || 0)} XP</td>
          <td>
            <div class="action-group">
              <button type="button" class="cp-notch-btn cyan-btn sm" onclick="openNpcModal(${n.scenario_id})">EDIT</button>
              <button type="button" class="cp-notch-btn danger-btn sm" onclick="quickDeleteNpc(${n.scenario_id})">DEL</button>
            </div>
          </td>
        </tr>
      `).join('')
    : `<tr><td colspan="8" style="text-align:center; color:var(--muted);">No NPC scenarios found.</td></tr>`;
}

function openNpcModal(scenarioId = null) {
  const npc = scenarioId ? state.npcs.find(n => n.scenario_id === scenarioId) : null;
  document.getElementById('modal-npc-tag').textContent = npc ? `SCENARIO #${npc.scenario_id}` : 'NEW SCENARIO';
  document.getElementById('modal-npc-heading').textContent = npc ? 'EDIT NPC SCENARIO' : 'ADD NPC SCENARIO';
  document.getElementById('edit-npc-id').value = npc ? npc.scenario_id : '';
  document.getElementById('edit-npc-lesson').value = npc ? npc.lesson_id : (state.lessons[0]?.lesson_id || 1);
  document.getElementById('edit-npc-name').value = npc ? npc.npc_name : '';
  document.getElementById('edit-npc-impostor').value = npc ? String(npc.is_impostor ? 1 : 0) : '1';
  document.getElementById('edit-npc-tactic').value = npc ? npc.tactic_type : 'pretexting';
  document.getElementById('edit-npc-action').value = npc ? npc.expected_action : 'report_block';
  document.getElementById('edit-npc-xp').value = npc ? npc.xp_reward : 50;
  document.getElementById('edit-npc-dialogue').value = npc ? npc.dialogue_prompt : '';
  document.getElementById('edit-npc-flags').value = npc && Array.isArray(npc.red_flags) ? npc.red_flags.join('\n') : '';
  document.getElementById('edit-npc-debrief').value = npc ? npc.breach_debrief : '';
  document.getElementById('delete-npc-btn').style.display = npc ? 'inline-block' : 'none';
  document.getElementById('npc-modal').classList.remove('hidden');
}

function closeNpcModal() {
  document.getElementById('npc-modal').classList.add('hidden');
}

async function saveNpcScenario() {
  const id = document.getElementById('edit-npc-id').value;
  const flagsRaw = document.getElementById('edit-npc-flags').value;
  const payload = {
    lesson_id: Number(document.getElementById('edit-npc-lesson').value || 1),
    npc_name: document.getElementById('edit-npc-name').value.trim(),
    is_impostor: document.getElementById('edit-npc-impostor').value === '1',
    tactic_type: document.getElementById('edit-npc-tactic').value,
    expected_action: document.getElementById('edit-npc-action').value,
    xp_reward: Number(document.getElementById('edit-npc-xp').value || 50),
    dialogue_prompt: document.getElementById('edit-npc-dialogue').value.trim(),
    red_flags: flagsRaw.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
    breach_debrief: document.getElementById('edit-npc-debrief').value.trim()
  };

  if (!payload.npc_name || !payload.dialogue_prompt) {
    return showToast('MISSING FIELDS', 'NPC name and dialogue prompt are required.', true);
  }

  try {
    const res = await fetch(id ? `/api/admin/npcs/${id}` : '/api/admin/npcs', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Save failed');
    closeNpcModal();
    showToast(id ? 'NPC UPDATED' : 'NPC CREATED', `${payload.npc_name} saved to TiDB.`);
    await loadNpcs();
  } catch (err) {
    showToast('ERROR', err.message || 'Could not save NPC scenario.', true);
  }
}

async function deleteNpcScenario() {
  const id = document.getElementById('edit-npc-id').value;
  if (!id) return;
  await quickDeleteNpc(id, true);
}

async function quickDeleteNpc(id, closeAfter = false) {
  if (!confirm(`Delete NPC Scenario #${id}?`)) return;
  try {
    await fetch(`/api/admin/npcs/${id}`, { method: 'DELETE' });
    if (closeAfter) closeNpcModal();
    showToast('NPC DELETED', `Scenario #${id} removed.`);
    await loadNpcs();
  } catch {
    showToast('ERROR', 'Could not delete NPC scenario.', true);
  }
}

// ==========================================
// REWARDS CATALOG CRUD
// ==========================================
async function loadRewards() {
  try {
    const res = await fetch('/api/admin/rewards');
    const data = await res.json();
    if (res.ok && data.success) {
      state.rewards = data.rewards || [];
    }
  } catch (e) {
    console.error('Rewards load error:', e);
  }
  renderRewardsTable();
}

function renderRewardsTable() {
  const tbody = document.getElementById('rewards-table-body');
  if (!tbody) return;

  const typeFilter = document.getElementById('reward-type-filter')?.value || 'all';
  const filtered = state.rewards.filter(r => typeFilter === 'all' || r.reward_type === typeFilter);

  tbody.innerHTML = filtered.length
    ? filtered.map(r => `
        <tr>
          <td><strong style="color:var(--cyan-light);">${escapeHtml(r.reward_code)}</strong></td>
          <td><strong>${escapeHtml(r.reward_name)}</strong></td>
          <td><span class="tag-badge tag-magenta">${escapeHtml(String(r.reward_type || '').toUpperCase())}</span></td>
          <td>${escapeHtml(r.lesson_title || 'Global')}</td>
          <td>${escapeHtml(r.unlock_rule)}</td>
          <td><strong>${Number(r.unlocked_by_count || 0)}</strong></td>
          <td>
            <button type="button" class="cp-notch-btn danger-btn sm" onclick="deleteReward(${r.reward_id})">DEL</button>
          </td>
        </tr>
      `).join('')
    : `<tr><td colspan="7" style="text-align:center; color:var(--muted);">No rewards found.</td></tr>`;
}

function openRewardModal() {
  document.getElementById('new-reward-code').value = '';
  document.getElementById('new-reward-name').value = '';
  document.getElementById('new-reward-type').value = 'badge';
  document.getElementById('new-reward-lesson').value = '';
  document.getElementById('new-reward-rule').value = '';
  document.getElementById('reward-modal').classList.remove('hidden');
}

function closeRewardModal() {
  document.getElementById('reward-modal').classList.add('hidden');
}

async function saveNewReward() {
  const payload = {
    reward_code: document.getElementById('new-reward-code').value.trim().toUpperCase(),
    reward_name: document.getElementById('new-reward-name').value.trim(),
    reward_type: document.getElementById('new-reward-type').value,
    lesson_id: document.getElementById('new-reward-lesson').value ? Number(document.getElementById('new-reward-lesson').value) : null,
    unlock_rule: document.getElementById('new-reward-rule').value.trim()
  };

  if (!payload.reward_code || !payload.reward_name || !payload.unlock_rule) {
    return showToast('MISSING FIELDS', 'Code, name, and unlock rule are required.', true);
  }

  try {
    const res = await fetch('/api/admin/rewards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Create failed');
    closeRewardModal();
    showToast('REWARD CREATED', `${payload.reward_name} added to catalog.`);
    await loadRewards();
  } catch (err) {
    showToast('ERROR', err.message || 'Could not create reward.', true);
  }
}

async function deleteReward(rewardId) {
  if (!confirm('Delete this reward from the catalog?')) return;
  try {
    await fetch(`/api/admin/rewards/${rewardId}`, { method: 'DELETE' });
    showToast('REWARD DELETED', `Reward #${rewardId} removed.`);
    await loadRewards();
  } catch {
    showToast('ERROR', 'Could not delete reward.', true);
  }
}

// ==========================================
// EXCEL (.XLSX) REPORT EXPORT
// ==========================================
async function exportAnalyticsToExcel() {
  if (typeof XLSX === 'undefined') {
    return showToast('EXPORT ERROR', 'SheetJS library is still loading. Try again.', true);
  }

  let learners = [];
  let lessonStats = [];
  let questionBank = [];

  try {
    const res = await fetch('/api/admin/export-data');
    if (res.ok) {
      const data = await res.json();
      learners = data.learners || [];
      lessonStats = data.lessonStats || [];
      questionBank = data.questionBank || [];
    }
  } catch (e) {
    console.error('Export fetch error:', e);
  }

  const wb = XLSX.utils.book_new();

  const sheet1Data = (lessonStats.length ? lessonStats : state.lessons).map(l => ({
    'Lesson ID': `L0${l.lesson_id}`,
    'Game Sector': l.location_name || 'Sector',
    'Lesson Title': l.title,
    'XP Reward': Number(l.xp_reward || 0),
    'Pre-Test Avg (%)': Number(l.pre_avg || 0),
    'Missions 1-5 Avg (%)': Number(l.mission_avg ?? l.avg_quiz ?? 0),
    'Post-Test Avg (%)': Number(l.post_avg || 0),
    'Score Gain (%)': Number(((l.post_avg || 0) - (l.pre_avg || 0)).toFixed(1)),
    'Pass Rate (%)': Number(l.pass_rate ?? l.success_rate ?? 0)
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet1Data), 'Lesson Telemetry');

  const sheet2Headers = [
    'User ID', 'Username', 'Email', 'Respondent Category', 'Age',
    'Age Bracket', 'Pre-Test Avg (%)', 'Missions Avg (%)',
    'Post-Test Avg (%)', 'Overall Score Avg (%)', 'Total Quiz Attempts'
  ];
  const sheet2Data = learners.map(u => {
    const age = u.age ? Number(u.age) : null;
    const bracket = !age ? 'N/A' : age < 13 ? 'Under 13' : age <= 15 ? '13-15 YRS' : age <= 18 ? '16-18 YRS' : age <= 21 ? '19-21 YRS' : '22+ YRS';
    return {
      'User ID': u.user_id,
      'Username': u.username,
      'Email': u.email || 'N/A',
      'Respondent Category': 'Learner',
      'Age': age ?? 'N/A',
      'Age Bracket': bracket,
      'Pre-Test Avg (%)': Number(u.pre_test_avg || 0),
      'Missions Avg (%)': Number(u.mission_avg || 0),
      'Post-Test Avg (%)': Number(u.post_test_avg || 0),
      'Overall Score Avg (%)': Number(u.overall_avg || 0),
      'Total Quiz Attempts': Number(u.total_attempts || 0)
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet2Data, { header: sheet2Headers }), 'Learner Profiles & Scores');

  const sheet3Data = state.demographics.map(d => ({
    'Age Group': d.group,
    'Learners': d.count,
    'Distribution (%)': d.percent,
    'Average Quiz Score (%)': Number(d.avgScore || 0)
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet3Data), 'Age Demographics');

  const sheet4Data = state.itemAnalysis.map(item => ({
    'Question ID': item.question_id,
    'Lesson': item.lesson_title,
    'Assessment Type': String(item.assessment_type || '').toUpperCase(),
    'Question Prompt': item.question_text,
    'Correct': Number(item.correct_count || 0),
    'Incorrect': Number(item.incorrect_count || 0),
    'Miss Rate (%)': Number(item.miss_rate || 0),
    'Flag': item.difficulty_flag
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet4Data), 'Quiz Item Analysis');

  const sheet5Headers = ['Lesson ID', 'Lesson Title', 'Assessment Type', 'Question #', 'Question Prompt', 'Correct Answer', 'Points'];
  const sheet5Data = questionBank.map(q => ({
    'Lesson ID': `L0${q.lesson_id}`,
    'Lesson Title': q.lesson_title,
    'Assessment Type': String(q.assessment_type || '').toUpperCase(),
    'Question #': q.question_order,
    'Question Prompt': q.question_text,
    'Correct Answer': q.correct_answer || 'N/A',
    'Points': q.points || 1
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet5Data, { header: sheet5Headers }), 'Live Question Bank');

  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `WebRPG_Data_Gathering_Report_${dateStamp}.xlsx`);
  showToast('EXCEL EXPORTED', 'Live TiDB report workbook downloaded.');
}

initDashboard();