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
  dashboard: { title: 'DASHBOARD', label: 'Dashboard' },
  analytics: { title: 'ITEM ANALYSIS', label: 'Item Analysis' },
  lessons: { title: 'LESSONS', label: 'Lessons' },
  quizzes: { title: 'QUIZZES', label: 'Quizzes' },
  npcs: { title: 'NPCS', label: 'NPCs' },
  rewards: { title: 'REWARDS', label: 'Rewards' },
  users: { title: 'USERS', label: 'Users' }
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
  }, 3000);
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
    container.innerHTML = `<button type="button" class="cp-notch-btn cyan-btn" onclick="openAddLessonModal()">+ NEW</button>`;
  } else if (viewName === 'quizzes') {
    container.innerHTML = `<button type="button" class="cp-notch-btn magenta-btn" onclick="openAddQuestionModal()">+ NEW</button>`;
  } else if (viewName === 'npcs') {
    container.innerHTML = `
      <button type="button" class="cp-notch-btn magenta-btn" onclick="openNpcModal()">+ NEW</button>
      <button type="button" class="cp-notch-btn cyan-btn" onclick="loadNpcs()">↻ REFRESH</button>
    `;
  } else if (viewName === 'rewards') {
    container.innerHTML = `
      <button type="button" class="cp-notch-btn magenta-btn" onclick="openRewardModal()">+ NEW</button>
      <button type="button" class="cp-notch-btn cyan-btn" onclick="loadRewards()">↻ REFRESH</button>
    `;
  } else {
    container.innerHTML = `
      <button type="button" class="cp-notch-btn magenta-btn" onclick="exportAnalyticsToExcel()">⬇ EXPORT .XLSX</button>
      <button type="button" class="cp-notch-btn cyan-btn" onclick="initDashboard()">↻ SYNC</button>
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
  } catch {
    showToast('ERROR', 'Database sync failed.', true);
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
  const avgSuccess = lessons.length
    ? (lessons.reduce((s, l) => s + Number(l.success_rate || 0), 0) / lessons.length).toFixed(1)
    : '0.0';
  const totalXp = lessons.reduce((s, l) => s + Number(l.xp_reward || 0), 0);

  document.getElementById('kpi-learners').textContent = String(state.totalLearners);
  document.getElementById('kpi-pass-rate').textContent = `${avgSuccess}%`;
  document.getElementById('kpi-social-acc').textContent = `${state.socialEngAccuracy}%`;
  document.getElementById('kpi-assessments').textContent = String(state.totalAssessments);
  document.getElementById('kpi-questions').textContent = String(state.totalQuestions);
  document.getElementById('kpi-total-xp').textContent = `${totalXp} XP`;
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
            <td style="color:var(--cyan-light);">${escapeHtml(l.location_name || '—')}</td>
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
    : `<tr><td colspan="8" style="text-align:center; color:var(--muted);">No data.</td></tr>`;

  const scoreTbody = document.getElementById('dashboard-scores-tbody');
  scoreTbody.innerHTML = state.scoreBreakdown.length
    ? state.scoreBreakdown.map(s => {
        const passed = s.score >= 75;
        return `
          <tr>
            <td><strong>${escapeHtml(s.label)}</strong></td>
            <td><strong>${s.score}%</strong></td>
            <td><span class="tag-badge ${passed ? 'tag-pass' : 'tag-warn'}">${passed ? 'PASS' : 'LOW'}</span></td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="3" style="text-align:center; color:var(--muted);">No data.</td></tr>`;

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
    : `<tr><td colspan="4" style="text-align:center; color:var(--muted);">No data.</td></tr>`;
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
    rewardLessonSelect.innerHTML = `<option value="">Global</option>${optionsHtml}`;
  }
}

function renderAnalyticsTelemetryTable() {
  const tbody = document.getElementById('analytics-lesson-tbody');
  if (!tbody) return;
  tbody.innerHTML = state.lessons.length
    ? state.lessons.map(l => `
        <tr>
          <td><strong>#0${l.lesson_id}</strong></td>
          <td style="color:var(--cyan-light);">${escapeHtml(l.location_name || '—')}</td>
          <td><strong>${escapeHtml(l.title)}</strong></td>
          <td>${escapeHtml(l.mst4_weeks || '—')}</td>
          <td>${escapeHtml(l.dict_competency || '—')}</td>
          <td>${Number(l.avg_quiz || 0)}%</td>
          <td style="color:var(--green); font-weight:700;">${Number(l.success_rate || 0)}%</td>
          <td style="color:var(--magenta); font-weight:700;">${Number(l.xp_reward || 0)} XP</td>
        </tr>
      `).join('')
    : `<tr><td colspan="8" style="text-align:center; color:var(--muted);">No data.</td></tr>`;
}

function renderLessonsView() {
  const grid = document.getElementById('full-lessons-grid');
  if (!grid) return;
  grid.innerHTML = state.lessons.map(l => `
    <div class="cp-panel lesson-full-card">
      <div>
        <div class="lesson-meta-line">
          ${escapeHtml(l.location_name || 'SECTOR')} • ${escapeHtml(l.mst4_weeks || '—')} • ${Number(l.xp_reward || 0)} XP
        </div>
        <h3>${escapeHtml(l.title)}</h3>
        <p>${escapeHtml(l.content)}</p>
        ${l.dict_competency ? `<div class="lesson-brief"><strong>DICT:</strong> ${escapeHtml(l.dict_competency)}</div>` : ''}
        ${l.mission_3d_brief ? `<div class="lesson-brief"><strong>3D:</strong> ${escapeHtml(l.mission_3d_brief)}</div>` : ''}
      </div>
      <div>
        <div class="lesson-stats-row">
          <span>PASS ${Number(l.success_rate || 0)}%</span>
          <span>AVG ${Number(l.avg_quiz || 0)}%</span>
          <span>${Number(l.total_attempts || 0)} ATTEMPTS</span>
        </div>
        <button type="button" class="cp-notch-btn cyan-btn full-w" onclick="openLessonModal(${l.lesson_id})">EDIT</button>
      </div>
    </div>
  `).join('');
}

async function loadItemAnalysis() {
  try {
    const res = await fetch('/api/admin/item-analysis');
    const data = await res.json();
    if (res.ok && data.success) state.itemAnalysis = data.items || [];
  } catch {}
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
    : `<tr><td colspan="8" style="text-align:center; color:var(--muted);">No data.</td></tr>`;
}

// LESSONS CRUD
function openAddLessonModal() {
  document.getElementById('modal-lesson-tag').textContent = 'NEW';
  document.getElementById('modal-lesson-heading').textContent = 'ADD LESSON';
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
  document.getElementById('modal-lesson-tag').textContent = `#0${lesson.lesson_id}`;
  document.getElementById('modal-lesson-heading').textContent = 'EDIT LESSON';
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
    return showToast('ERROR', 'Title and content required.', true);
  }

  try {
    const res = await fetch(rawId ? `/api/admin/lessons/${rawId}` : '/api/admin/lessons', {
      method: rawId ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error();
    closeLessonModal();
    showToast('SAVED', payload.title);
    await initDashboard();
  } catch {
    showToast('ERROR', 'Save failed.', true);
  }
}

async function deleteLesson() {
  const id = parseInt(document.getElementById('edit-lesson-id').value, 10);
  if (!id || !confirm('Delete this lesson?')) return;

  try {
    await fetch(`/api/admin/lessons/${id}`, { method: 'DELETE' });
    closeLessonModal();
    showToast('DELETED', `Lesson #${id}`);
    await initDashboard();
  } catch {
    showToast('ERROR', 'Delete failed.', true);
  }
}

// QUIZZES CRUD
async function loadAssessmentQuestions() {
  const lessonId = document.getElementById('quiz-lesson-select')?.value || (state.lessons[0]?.lesson_id || 1);
  const type = document.getElementById('quiz-type-select')?.value || 'pre_test';

  try {
    const res = await fetch(`/api/admin/questions?lessonId=${lessonId}&assessmentType=${type}`);
    if (res.ok) state.currentQuestions = await res.json();
  } catch {}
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
              <td style="color:var(--cyan-light);">${escapeHtml(correctOpt ? correctOpt.option_text : '—')}</td>
              <td>${q.points || 1}</td>
              <td>
                <button type="button" class="cp-notch-btn cyan-btn sm" onclick="openQuestionModal(${idx})">EDIT</button>
              </td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="5" style="text-align:center; color:var(--muted);">No data.</td></tr>`;
  }

  if (previewBody) {
    previewBody.innerHTML = state.currentQuestions.length
      ? state.currentQuestions.slice(0, 5).map((q, idx) => {
          const correctOpt = (q.options || []).find(o => o.is_correct) || (q.options || [])[0];
          return `
            <tr>
              <td><strong>#0${q.question_order}</strong></td>
              <td>${escapeHtml(q.question_text)}</td>
              <td style="color:var(--cyan-light);">${escapeHtml(correctOpt ? correctOpt.option_text : '—')}</td>
              <td>
                <button type="button" class="cp-notch-btn cyan-btn sm" onclick="openQuestionModal(${idx})">EDIT</button>
              </td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="4" style="text-align:center; color:var(--muted);">No data.</td></tr>`;
  }
}

function openAddQuestionModal() {
  document.getElementById('edit-question-index').value = '';
  document.getElementById('modal-question-tag').textContent = 'NEW';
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
  document.getElementById('modal-question-tag').textContent = `#0${q.question_order}`;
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

  if (!question_text) return showToast('ERROR', 'Question required.', true);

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
      showToast('SAVED', 'Question added.');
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
      showToast('SAVED', `Question #${q.question_order}`);
      await loadAssessmentQuestions();
    }
  } catch {
    showToast('ERROR', 'Save failed.', true);
  }
}

async function deleteQuestionModal() {
  const idx = parseInt(document.getElementById('edit-question-index').value, 10);
  const q = state.currentQuestions[idx];
  if (!q || !confirm(`Delete Question #${q.question_order}?`)) return;

  try {
    await fetch(`/api/admin/questions/${q.question_id}`, { method: 'DELETE' });
    closeQuestionModal();
    showToast('DELETED', `Question #${q.question_order}`);
    await initDashboard();
  } catch {
    showToast('ERROR', 'Delete failed.', true);
  }
}

// NPCS CRUD
async function loadNpcs() {
  try {
    const res = await fetch('/api/admin/npcs');
    const data = await res.json();
    if (res.ok && data.success) state.npcs = data.npcs || [];
  } catch {}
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
    : `<tr><td colspan="8" style="text-align:center; color:var(--muted);">No data.</td></tr>`;
}

function openNpcModal(scenarioId = null) {
  const npc = scenarioId ? state.npcs.find(n => n.scenario_id === scenarioId) : null;
  document.getElementById('modal-npc-tag').textContent = npc ? `#${npc.scenario_id}` : 'NEW';
  document.getElementById('modal-npc-heading').textContent = npc ? 'EDIT NPC' : 'ADD NPC';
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
  const payload = {
    lesson_id: Number(document.getElementById('edit-npc-lesson').value || 1),
    npc_name: document.getElementById('edit-npc-name').value.trim(),
    is_impostor: document.getElementById('edit-npc-impostor').value === '1',
    tactic_type: document.getElementById('edit-npc-tactic').value,
    expected_action: document.getElementById('edit-npc-action').value,
    xp_reward: Number(document.getElementById('edit-npc-xp').value || 50),
    dialogue_prompt: document.getElementById('edit-npc-dialogue').value.trim(),
    red_flags: document.getElementById('edit-npc-flags').value.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
    breach_debrief: document.getElementById('edit-npc-debrief').value.trim()
  };

  if (!payload.npc_name || !payload.dialogue_prompt) {
    return showToast('ERROR', 'Name and dialogue required.', true);
  }

  try {
    const res = await fetch(id ? `/api/admin/npcs/${id}` : '/api/admin/npcs', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message);
    closeNpcModal();
    showToast('SAVED', payload.npc_name);
    await loadNpcs();
  } catch (err) {
    showToast('ERROR', err.message || 'Save failed.', true);
  }
}

async function deleteNpcScenario() {
  const id = document.getElementById('edit-npc-id').value;
  if (id) await quickDeleteNpc(id, true);
}

async function quickDeleteNpc(id, closeAfter = false) {
  if (!confirm(`Delete NPC #${id}?`)) return;
  try {
    await fetch(`/api/admin/npcs/${id}`, { method: 'DELETE' });
    if (closeAfter) closeNpcModal();
    showToast('DELETED', `NPC #${id}`);
    await loadNpcs();
  } catch {
    showToast('ERROR', 'Delete failed.', true);
  }
}

// REWARDS CRUD
async function loadRewards() {
  try {
    const res = await fetch('/api/admin/rewards');
    const data = await res.json();
    if (res.ok && data.success) state.rewards = data.rewards || [];
  } catch {}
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
    : `<tr><td colspan="7" style="text-align:center; color:var(--muted);">No data.</td></tr>`;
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
    return showToast('ERROR', 'Code, name, and rule required.', true);
  }

  try {
    const res = await fetch('/api/admin/rewards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message);
    closeRewardModal();
    showToast('SAVED', payload.reward_name);
    await loadRewards();
  } catch (err) {
    showToast('ERROR', err.message || 'Save failed.', true);
  }
}

async function deleteReward(rewardId) {
  if (!confirm('Delete this reward?')) return;
  try {
    await fetch(`/api/admin/rewards/${rewardId}`, { method: 'DELETE' });
    showToast('DELETED', `Reward #${rewardId}`);
    await loadRewards();
  } catch {
    showToast('ERROR', 'Delete failed.', true);
  }
}

// EXCEL EXPORT
async function exportAnalyticsToExcel() {
  if (typeof XLSX === 'undefined') return showToast('ERROR', 'Exporter unavailable.', true);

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
  } catch {}

  const wb = XLSX.utils.book_new();

  const sheet1Data = (lessonStats.length ? lessonStats : state.lessons).map(l => ({
    'Lesson ID': `L0${l.lesson_id}`,
    'Sector': l.location_name || '—',
    'Title': l.title,
    'XP': Number(l.xp_reward || 0),
    'Pre-Test (%)': Number(l.pre_avg || 0),
    'Missions (%)': Number(l.mission_avg ?? l.avg_quiz ?? 0),
    'Post-Test (%)': Number(l.post_avg || 0),
    'Gain (%)': Number(((l.post_avg || 0) - (l.pre_avg || 0)).toFixed(1)),
    'Pass Rate (%)': Number(l.pass_rate ?? l.success_rate ?? 0)
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet1Data), 'Lesson Telemetry');

  const sheet2Headers = [
    'User ID', 'Username', 'Email', 'Age', 'Age Bracket',
    'Pre-Test (%)', 'Missions (%)', 'Post-Test (%)', 'Overall (%)', 'Attempts'
  ];
  const sheet2Data = learners.map(u => {
    const age = u.age ? Number(u.age) : null;
    const bracket = !age ? 'N/A' : age < 13 ? 'Under 13' : age <= 15 ? '13-15' : age <= 18 ? '16-18' : age <= 21 ? '19-21' : '22+';
    return {
      'User ID': u.user_id,
      'Username': u.username,
      'Email': u.email || '—',
      'Age': age ?? '—',
      'Age Bracket': bracket,
      'Pre-Test (%)': Number(u.pre_test_avg || 0),
      'Missions (%)': Number(u.mission_avg || 0),
      'Post-Test (%)': Number(u.post_test_avg || 0),
      'Overall (%)': Number(u.overall_avg || 0),
      'Attempts': Number(u.total_attempts || 0)
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet2Data, { header: sheet2Headers }), 'Learners');

  const sheet3Data = state.demographics.map(d => ({
    'Age Group': d.group,
    'Count': d.count,
    'Share (%)': d.percent,
    'Avg Score (%)': Number(d.avgScore || 0)
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet3Data), 'Age Groups');

  const sheet4Data = state.itemAnalysis.map(item => ({
    'ID': item.question_id,
    'Lesson': item.lesson_title,
    'Type': String(item.assessment_type || '').toUpperCase(),
    'Question': item.question_text,
    'Right': Number(item.correct_count || 0),
    'Wrong': Number(item.incorrect_count || 0),
    'Miss (%)': Number(item.miss_rate || 0),
    'Status': item.difficulty_flag
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet4Data), 'Item Analysis');

  const sheet5Headers = ['Lesson ID', 'Lesson', 'Type', '#', 'Question', 'Answer', 'Points'];
  const sheet5Data = questionBank.map(q => ({
    'Lesson ID': `L0${q.lesson_id}`,
    'Lesson': q.lesson_title,
    'Type': String(q.assessment_type || '').toUpperCase(),
    '#': q.question_order,
    'Question': q.question_text,
    'Answer': q.correct_answer || '—',
    'Points': q.points || 1
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet5Data, { header: sheet5Headers }), 'Questions');

  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `WebRPG_Report_${dateStamp}.xlsx`);
  showToast('EXPORTED', `WebRPG_Report_${dateStamp}.xlsx`);
}

// AUTO-HYDRATE RESPONSIVE TABLE CARDS (MOBILE & TABLET)
function hydrateResponsiveTable(table) {
  const headers = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
  if (!headers.length) return;

  table.querySelectorAll('tbody tr').forEach(tr => {
    const cells = tr.querySelectorAll('td');
    cells.forEach((td, idx) => {
      if (td.hasAttribute('colspan')) return;

      const label = headers[idx] || '';
      if (td.dataset.label !== label) td.dataset.label = label;

      if (!td.querySelector(':scope > .cell-val')) {
        const wrap = document.createElement('span');
        wrap.className = 'cell-val';
        while (td.firstChild) wrap.appendChild(td.firstChild);
        td.appendChild(wrap);
      }

      const hasActionBtn = Boolean(td.querySelector('button'));
      td.classList.toggle('cell-actions', hasActionBtn);

      const textLen = (td.querySelector(':scope > .cell-val')?.textContent || '').trim().length;
      td.classList.toggle('cell-block', !hasActionBtn && textLen > 38);
    });
  });
}

function initResponsiveTables() {
  const tables = document.querySelectorAll('.cp-data-table');
  const observer = new MutationObserver(mutations => {
    const dirty = new Set();
    mutations.forEach(m => {
      const table = m.target.closest?.('.cp-data-table');
      if (table) dirty.add(table);
    });
    dirty.forEach(hydrateResponsiveTable);
  });

  tables.forEach(table => {
    hydrateResponsiveTable(table);
    const tbody = table.querySelector('tbody');
    if (tbody) observer.observe(tbody, { childList: true });
  });
}

initResponsiveTables();
initDashboard();