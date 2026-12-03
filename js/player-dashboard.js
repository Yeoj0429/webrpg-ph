const userId = localStorage.getItem('user_id');
const token = localStorage.getItem('token') || localStorage.getItem('webrpg_token');
const role = localStorage.getItem('role');

if (!userId || !token) {
  window.location.replace('login.html');
} else if (role === 'admin') {
  window.location.replace('admin.html');
} else {
  document.body.style.visibility = 'visible';
}

const playerState = {
  modules: [],
  rewards: [],
  leaderboard: []
};

const paneLabels = {
  overview: 'Overview',
  personal: 'Profile',
  security: 'Security',
  progress: 'Progress',
  rewards: 'Rewards',
  leaderboard: 'Leaderboard'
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

function switchPane(paneName) {
  document.querySelectorAll('.content-pane').forEach(p => p.classList.remove('active'));
  document.getElementById(`pane-${paneName}`)?.classList.add('active');

  document.querySelectorAll('.side-item, .mobile-nav-opt').forEach(b => {
    b.classList.toggle('active', b.dataset.pane === paneName);
  });

  const labelEl = document.getElementById('mobile-nav-label');
  if (labelEl) labelEl.textContent = paneLabels[paneName] || 'Overview';
  document.getElementById('mobile-nav-dropdown')?.classList.remove('open');

  if (paneName === 'rewards') loadPlayerRewards();
  if (paneName === 'leaderboard') loadPlayerLeaderboard();
}

function togglePlayerNavDropdown() {
  document.getElementById('mobile-nav-dropdown')?.classList.toggle('open');
}

function togglePlayerDrawer() {
  const drawer = document.getElementById('player-mobile-drawer');
  drawer?.classList.toggle('open');
  document.body.style.overflow = drawer?.classList.contains('open') ? 'hidden' : '';
}

function copyUserId(btn) {
  navigator.clipboard?.writeText(String(userId));
  btn.textContent = 'COPIED';
  setTimeout(() => (btn.textContent = 'COPY'), 1400);
}

function formatSex(val) {
  const normalized = String(val || '').toLowerCase();
  if (normalized === 'male') return 'Male';
  if (normalized === 'female') return 'Female';
  return 'Prefer not to say';
}

async function loadPlayerDashboard() {
  if (!userId || !token) return;

  try {
    const res = await fetch(`/api/player/dashboard?user_id=${encodeURIComponent(userId)}`, {
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    });

    if (res.status === 401 || res.status === 403) return logoutPlayer();

    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || 'Load failed.');

    const { user, profile, modules, attempts } = data;
    playerState.modules = modules || [];
    const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || '—';

    document.getElementById('top-email').textContent = user.email;
    document.getElementById('drawer-email').textContent = user.email;
    document.getElementById('player-id-label').textContent = `ID: ${user.user_id}`;
    document.getElementById('ov-username').textContent = user.username;
    document.getElementById('ov-email').textContent = user.email;
    document.getElementById('ov-fullname').textContent = fullName;
    document.getElementById('ov-age').textContent = profile?.age ? `${profile.age}` : '—';
    document.getElementById('ov-sex').textContent = formatSex(profile?.sex);

    document.getElementById('set-username').value = user.username || '';
    document.getElementById('set-email').value = user.email || '';
    document.getElementById('set-first').value = profile?.first_name || '';
    document.getElementById('set-last').value = profile?.last_name || '';
    document.getElementById('set-age').value = profile?.age || '';
    const normalizedSex = String(profile?.sex || 'prefer_not_to_say').toLowerCase();
    document.getElementById('set-sex').value =
      ['male', 'female', 'prefer_not_to_say'].includes(normalizedSex) ? normalizedSex : 'prefer_not_to_say';

    const xp = Number(profile?.total_xp ?? 0);
    const levelXp = xp % 500;
    document.getElementById('st-level').textContent = String(profile?.current_level ?? 1).padStart(2, '0');
    document.getElementById('st-xp').textContent = `${xp}`;
    document.getElementById('st-xp-next').textContent = `${levelXp} / 500 XP`;
    document.getElementById('st-xp-bar').style.width = `${Math.min(100, (levelXp / 500) * 100)}%`;

    const avgScore = attempts.length
      ? `${(attempts.reduce((acc, a) => acc + Number(a.score), 0) / attempts.length).toFixed(0)}%`
      : '—';
    document.getElementById('st-avg').textContent = avgScore;

    const seTotal = Number(profile?.social_eng_total || 0);
    const seCorrect = Number(profile?.social_eng_correct || 0);
    document.getElementById('st-scanner').textContent = seTotal > 0 ? `${Math.round((seCorrect / seTotal) * 100)}%` : '—';

    let clearedCount = 0;
    document.getElementById('modules-container').innerHTML = playerState.modules.length
      ? playerState.modules.map(m => {
          const hasScore = m.best_score !== null && m.best_score !== undefined;
          const passed = hasScore && Number(m.best_score) >= 75;
          if (passed) clearedCount++;
          return `
            <div class="module-card ${passed ? 'cleared' : ''}">
              <div class="module-top">
                <span class="module-status">${passed ? 'CLEARED' : hasScore ? 'ACTIVE' : 'LOCKED'}</span>
                <span class="module-score">${hasScore ? `${m.best_score}%` : '—'}</span>
              </div>
              <h4>${escapeHtml(m.title)}</h4>
              ${m.mst4_weeks ? `<div class="module-meta">${escapeHtml(m.mst4_weeks)}</div>` : ''}
            </div>
          `;
        }).join('')
      : `<div class="module-card"><h4>No modules.</h4></div>`;

    document.getElementById('st-cleared').textContent = `${clearedCount}/${playerState.modules.length || 5}`;

    const lbSelect = document.getElementById('player-lb-scope');
    if (lbSelect) {
      const prev = lbSelect.value;
      lbSelect.innerHTML = `<option value="">Global</option>` +
        playerState.modules.map(m => `<option value="${m.lesson_id}">${escapeHtml(m.title)}</option>`).join('');
      if (prev) lbSelect.value = prev;
    }

    document.getElementById('attempts-table-body').innerHTML = attempts.length
      ? attempts.map(a => {
          const passed = Number(a.score) >= 75;
          return `
            <tr>
              <td data-label="ASSESSMENT">${escapeHtml(a.assessment_title)}</td>
              <td data-label="TYPE" style="color:var(--muted); font-size:0.85rem;">${escapeHtml(a.assessment_type.replace('_', ' ').toUpperCase())}</td>
              <td data-label="SCORE"><strong>${a.score}%</strong></td>
              <td data-label="STATUS"><span class="${passed ? 'pill-pass' : 'pill-fail'}">${passed ? 'PASSED' : 'FAILED'}</span></td>
              <td data-label="DATE" style="color:var(--muted);">${new Date(a.attempted_at).toLocaleDateString()}</td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="5" style="text-align:center; color:var(--muted);">No attempts.</td></tr>`;
  } catch (err) {
    showToast('ERROR', err.message || 'Load failed.', true);
  }
}

async function loadPlayerRewards() {
  try {
    const res = await fetch(`/api/player/rewards?user_id=${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    if (res.ok && data.success) playerState.rewards = data.rewards || [];
  } catch {}
  renderPlayerRewards();
}

function renderPlayerRewards() {
  const grid = document.getElementById('player-rewards-grid');
  if (!grid) return;

  const filter = document.getElementById('player-reward-filter')?.value || 'all';
  const list = playerState.rewards.filter(r => filter === 'all' || r.reward_type === filter);

  grid.innerHTML = list.length
    ? list.map(r => {
        const unlocked = Number(r.unlocked) === 1;
        const equipped = Number(r.is_equipped) === 1;
        return `
          <div class="reward-card ${unlocked ? 'unlocked' : ''} ${equipped ? 'equipped' : ''}">
            <div>
              <div class="reward-head">
                <span class="reward-type">${escapeHtml(String(r.reward_type || '').toUpperCase())}</span>
                <span class="reward-state">${equipped ? 'EQUIPPED' : unlocked ? 'UNLOCKED' : 'LOCKED'}</span>
              </div>
              <h4>${escapeHtml(r.reward_name)}</h4>
              <p class="reward-rule">${escapeHtml(r.unlock_rule)}</p>
            </div>
            <button
              type="button"
              class="btn-equip"
              ${!unlocked || equipped ? 'disabled' : ''}
              onclick="equipReward(${r.reward_id})"
            >
              ${equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : 'LOCKED'}
            </button>
          </div>
        `;
      }).join('')
    : `<div class="reward-card"><h4>No rewards.</h4></div>`;
}

async function equipReward(rewardId) {
  try {
    const res = await fetch('/api/player/rewards/equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ user_id: Number(userId), reward_id: rewardId })
    });
    const data = await res.json();
    if (!res.ok || !data.success) return showToast('ERROR', data.message || 'Equip failed.', true);
    showToast('EQUIPPED', 'Reward active.');
    await loadPlayerRewards();
  } catch {
    showToast('ERROR', 'Network error.', true);
  }
}

async function loadPlayerLeaderboard() {
  const tbody = document.getElementById('player-leaderboard-body');
  if (!tbody) return;

  const lessonId = document.getElementById('player-lb-scope')?.value || '';
  const query = lessonId ? `?lesson_id=${encodeURIComponent(lessonId)}&limit=20` : '?limit=20';

  try {
    const res = await fetch(`/api/leaderboard${query}`);
    const data = await res.json();
    if (res.ok && data.success) playerState.leaderboard = data.leaderboard || [];
  } catch {}

  tbody.innerHTML = playerState.leaderboard.length
    ? playerState.leaderboard.map(row => {
        const isMe = String(row.user_id) === String(userId);
        return `
          <tr class="${isMe ? 'lb-me' : ''}">
            <td data-label="RANK" class="rank-top">#${row.rank}</td>
            <td data-label="CODENAME"><strong>${escapeHtml(row.codename)}</strong>${isMe ? ' • YOU' : ''}</td>
            <td data-label="LEVEL">Lv. ${row.level}</td>
            <td data-label="XP">${row.total_xp} XP</td>
            <td data-label="AVG">${row.avg_score}%</td>
            <td data-label="SCANNER">${row.social_eng_accuracy}%</td>
            <td data-label="BADGES">${row.badges_count}</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="7" style="text-align:center; color:var(--muted);">No rankings yet.</td></tr>`;
}

async function saveProfile(e) {
  e.preventDefault();
  try {
    const res = await fetch('/api/player/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        user_id: userId,
        first_name: document.getElementById('set-first').value.trim(),
        last_name: document.getElementById('set-last').value.trim(),
        age: document.getElementById('set-age').value,
        sex: document.getElementById('set-sex').value
      })
    });
    const data = await res.json();
    if (!res.ok || !data.success) return showToast('ERROR', data.message || 'Update failed.', true);
    showToast('SAVED', 'Profile updated.');
    loadPlayerDashboard();
  } catch {
    showToast('ERROR', 'Network error.', true);
  }
}

async function savePassword(e) {
  e.preventDefault();
  const current_password = document.getElementById('set-cur-pass').value;
  const new_password = document.getElementById('set-new-pass').value;
  const confirm = document.getElementById('set-confirm-pass').value;

  if (new_password !== confirm) return showToast('ERROR', 'Passwords do not match.', true);

  try {
    const res = await fetch('/api/player/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ user_id: userId, current_password, new_password })
    });
    const data = await res.json();
    if (!res.ok || !data.success) return showToast('ERROR', data.message || 'Update failed.', true);
    document.getElementById('password-form').reset();
    showToast('UPDATED', 'Password changed.');
  } catch {
    showToast('ERROR', 'Network error.', true);
  }
}

function logoutPlayer() {
  localStorage.removeItem('user_id');
  localStorage.removeItem('token');
  localStorage.removeItem('webrpg_token');
  localStorage.removeItem('role');
  localStorage.removeItem('username');
  window.location.replace('login.html');
}

window.addEventListener('DOMContentLoaded', () => {
  loadPlayerDashboard();
  loadPlayerRewards();
  loadPlayerLeaderboard();
});