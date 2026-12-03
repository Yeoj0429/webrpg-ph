const defaultLessons = [
  { lesson_id: 1, location_name: "Sector 01", title: "Basic Cybersecurity & URLs", content: "Inspect URLs, verify HTTPS, and practice safe community habits.", xp_reward: 50, success_rate: 90 },
  { lesson_id: 2, location_name: "Sector 02", title: "Phishing & Online Threats", content: "Spot phishing links, fake logins, pop-up malware, and scams.", xp_reward: 75, success_rate: 86 },
  { lesson_id: 3, location_name: "Sector 03", title: "Social Media & Digital Ethics", content: "Manage oversharing, cyberbullying, and digital citizenship.", xp_reward: 100, success_rate: 84 },
  { lesson_id: 4, location_name: "Sector 04", title: "Data Privacy & R.A. 10173", content: "Protect your digital footprint under the Data Privacy Act.", xp_reward: 125, success_rate: 81 },
  { lesson_id: 5, location_name: "Sector 05", title: "Online Gaming Safety", content: "Avoid fake top-ups, malicious cheats, and gambling traps.", xp_reward: 150, success_rate: 80 }
];

const pillarDetails = [
  {
    tag: "TOPIC 01",
    title: "BASIC CYBERSECURITY & URLs",
    body: "Verify HTTPS encryption, inspect suspicious domains, and protect your accounts."
  },
  {
    tag: "TOPIC 02",
    title: "PHISHING & ONLINE THREATS",
    body: "Spot phishing links, fake login portals, malware pop-ups, and social engineering."
  },
  {
    tag: "TOPIC 03",
    title: "SOCIAL MEDIA SAFETY & DIGITAL ETHICS",
    body: "Prevent oversharing, handle cyberbullying, and verify online claims before sharing."
  },
  {
    tag: "TOPIC 04",
    title: "DATA PRIVACY & R.A. 10173",
    body: "Control app permissions, minimize your digital footprint, and know your rights under R.A. 10173."
  },
  {
    tag: "TOPIC 05",
    title: "ONLINE GAMING SAFETY",
    body: "Detect fake top-up sites, account-stealing cheat files, and online gambling traps."
  }
];

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toggleMobileNav() {
  document.getElementById('cp-nav').classList.toggle('open');
  document.getElementById('landing-backdrop').classList.toggle('open');
}

function closeMobileNav() {
  document.getElementById('cp-nav')?.classList.remove('open');
  document.getElementById('landing-backdrop')?.classList.remove('open');
}

let isClickScrolling = false;
let clickScrollTimer = null;

function setActiveLink(el) {
  isClickScrolling = true;
  clearTimeout(clickScrollTimer);

  document.querySelectorAll('.cp-nav-link').forEach(link => link.classList.remove('active'));
  el.classList.add('active');
  closeMobileNav();

  clickScrollTimer = setTimeout(() => {
    isClickScrolling = false;
  }, 800);
}

window.addEventListener('scroll', () => {
  if (isClickScrolling) return;

  const sections = ['hero', 'features', 'pillars', 'leaderboard', 'specs'];
  let current = 'hero';

  const reachedBottom = (window.innerHeight + Math.round(window.scrollY)) >= (document.documentElement.scrollHeight - 80);

  if (reachedBottom) {
    current = 'specs';
  } else {
    for (const id of sections) {
      const sec = document.getElementById(id);
      if (sec) {
        const rect = sec.getBoundingClientRect();
        if (rect.top <= window.innerHeight * 0.4) {
          current = id;
        }
      }
    }
  }

  document.querySelectorAll('.cp-nav-link').forEach(link => {
    link.classList.toggle('active', link.getAttribute('data-section') === current);
  });
});

async function loadLandingLeaderboard() {
  const tbody = document.getElementById('landing-leaderboard-body');
  if (!tbody) return;

  try {
    const res = await fetch('/api/leaderboard?limit=10');
    const data = await res.json();
    const rows = res.ok && data.success ? (data.leaderboard || []) : [];

    tbody.innerHTML = rows.length
      ? rows.map(r => `
          <tr>
            <td data-label="RANK" class="lb-rank">#${r.rank}</td>
            <td data-label="CODENAME"><strong>${escapeHtml(r.codename)}</strong></td>
            <td data-label="LEVEL">Lv. ${r.level}</td>
            <td data-label="XP">${r.total_xp} XP</td>
            <td data-label="AVG">${r.avg_score}%</td>
            <td data-label="SCANNER">${r.social_eng_accuracy}%</td>
            <td data-label="BADGES">${r.badges_count}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="7" style="text-align:center; color:#8E9CC4;">No rankings yet.</td></tr>`;
  } catch {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#8E9CC4;">Leaderboard offline.</td></tr>`;
  }
}

async function initLandingPage() {
  let lessons = defaultLessons;
  try {
    const res = await fetch('/api/admin/lesson-progress');
    if (res.ok) {
      const dbLessons = await res.json();
      if (dbLessons.length > 0) lessons = dbLessons;
    }
  } catch {}

  const avgPass = Math.round(
    lessons.reduce((s, l) => s + Number(l.success_rate || 84), 0) / lessons.length
  );
  document.getElementById('live-lesson-count').innerText = String(lessons.length).padStart(2, '0');
  document.getElementById('live-quiz-count').innerText = String(lessons.length * 7).padStart(2, '0');
  document.getElementById('live-pass-rate').innerText = `${avgPass}%`;

  const previewContainer = document.getElementById('live-lessons-preview');
  previewContainer.innerHTML = lessons.slice(0, 5).map(l => `
    <div class="matrix-card">
      <div>
        <div style="display:flex; justify-content:space-between; font-size:0.74rem; color:#F288E8; font-weight:700;">
          <span>${escapeHtml((l.location_name || 'SECTOR').toUpperCase())}</span>
          <span>${Number(l.xp_reward || 0)} XP</span>
        </div>
        <h4 style="font-family:'Orbitron',sans-serif; font-size:1.02rem; color:#8CEEF6; margin:8px 0;">
          ${escapeHtml(l.title)}
        </h4>
        <p style="font-size:0.9rem; color:#EDE9F7; line-height:1.4;">
          ${escapeHtml(l.content)}
        </p>
      </div>
      <div style="margin-top:12px; font-size:0.8rem; font-weight:700; color:#4AD8F0;">
        PASS: ${Number(l.success_rate || 0)}%
      </div>
    </div>
  `).join('');

  loadLandingLeaderboard();
}

function openDownloadModal() {
  document.getElementById('download-modal').classList.remove('hidden');
}

function closeDownloadModal() {
  document.getElementById('download-modal').classList.add('hidden');
}

function openPillarModal(index) {
  const item = pillarDetails[index];
  if (!item) return;
  document.getElementById('info-modal-tag').innerText = item.tag;
  document.getElementById('info-modal-title').innerText = item.title;
  document.getElementById('info-modal-body').innerText = item.body;
  document.getElementById('info-modal').classList.remove('hidden');
}

function openTrailerModal() {
  document.getElementById('info-modal-tag').innerText = "OVERVIEW";
  document.getElementById('info-modal-title').innerText = "WEBRPG!";
  document.getElementById('info-modal-body').innerText =
    "3D Unity desktop RPG across 5 sectors with NPC scenarios and web safety assessments.";
  document.getElementById('info-modal').classList.remove('hidden');
}

function closeInfoModal() {
  document.getElementById('info-modal').classList.add('hidden');
}

function triggerDownloadNotice(e) {
  e.preventDefault();
  closeDownloadModal();
  document.getElementById('info-modal-tag').innerText = "DOWNLOAD";
  document.getElementById('info-modal-title').innerText = "INSTALLER QUEUED";
  document.getElementById('info-modal-body').innerText = "WebRPG_Installer_x64.zip";
  document.getElementById('info-modal').classList.remove('hidden');
}

initLandingPage();