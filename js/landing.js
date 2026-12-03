const defaultLessons = [
  { lesson_id: 1, location_name: "Sector 01", title: "Lesson 1: Cyber Fundamentals", content: "Initialize your HUD and verify safe terminal connections.", xp_reward: 50, success_rate: 90 },
  { lesson_id: 2, location_name: "Sector 02", title: "Lesson 2: Malicious Websites", content: "Inspect suspicious URLs to avoid phishing traps.", xp_reward: 75, success_rate: 86 },
  { lesson_id: 3, location_name: "Sector 03", title: "Lesson 3: Ad Scams", content: "Spot clickbait, fake alerts, and pop-up traps.", xp_reward: 100, success_rate: 84 },
  { lesson_id: 4, location_name: "Sector 04", title: "Lesson 4: Web Privacy", content: "Use VPNs and ad blockers to protect your data.", xp_reward: 125, success_rate: 81 }
];

const pillarDetails = [
  {
    tag: "TOPIC 01",
    title: "BASIC CYBERSECURITY & URLs",
    body: "Learn how HTTPS encryption works, how to inspect suspicious URLs, and how to stay safe in online communities."
  },
  {
    tag: "TOPIC 02",
    title: "PHISHING & ONLINE THREATS",
    body: "Identify phishing links, fake login pages, pop-up malware, and social engineering tactics before they compromise your account."
  },
  {
    tag: "TOPIC 03",
    title: "SOCIAL MEDIA SAFETY & DIGITAL ETHICS",
    body: "Manage oversharing risks, respond responsibly to cyberbullying, and verify shocking headlines before sharing."
  },
  {
    tag: "TOPIC 04",
    title: "DATA PRIVACY & R.A. 10173",
    body: "Understand your digital footprint, restrict unnecessary app permissions, and know your rights under the Philippine Data Privacy Act of 2012."
  },
  {
    tag: "TOPIC 05",
    title: "ONLINE GAMING SAFETY",
    body: "Spot fake top-up sites, account-stealing cheat downloads, and predatory online gambling traps targeting teenagers."
  }
];

// REQUIRED MOBILE NAV TOGGLE FUNCTIONS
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

  const sections = ['hero', 'features', 'pillars', 'specs'];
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

async function initLandingPage() {
  let lessons = defaultLessons;
  try {
    const res = await fetch('/api/admin/lesson-progress');
    if (res.ok) {
      const dbLessons = await res.json();
      if (dbLessons.length > 0) lessons = dbLessons;
    }
  } catch (e) {}

  const avgPass = Math.round(
    lessons.reduce((s, l) => s + Number(l.success_rate || 84), 0) / lessons.length
  );
  document.getElementById('live-lesson-count').innerText = String(lessons.length).padStart(2, '0');
  document.getElementById('live-quiz-count').innerText = String(lessons.length * 7).padStart(2, '0');
  document.getElementById('live-pass-rate').innerText = `${avgPass}%`;

  const previewContainer = document.getElementById('live-lessons-preview');
  previewContainer.innerHTML = lessons.slice(0, 4).map(l => `
    <div class="matrix-card">
      <div>
        <div style="display:flex; justify-content:space-between; font-size:0.74rem; color:#F288E8; font-weight:700;">
          <span>${(l.location_name || 'SECTOR').toUpperCase()}</span>
          <span>${l.xp_reward} XP</span>
        </div>
        <h4 style="font-family:'Orbitron',sans-serif; font-size:1.02rem; color:#8CEEF6; margin:8px 0;">
          ${l.title}
        </h4>
        <p style="font-size:0.9rem; color:#EDE9F7; line-height:1.4;">
          ${l.content}
        </p>
      </div>
      <div style="margin-top:12px; font-size:0.8rem; font-weight:700; color:#4AD8F0;">
        PASS RATE: ${l.success_rate}%
      </div>
    </div>
  `).join('');
}

function openDownloadModal() {
  document.getElementById('download-modal').classList.remove('hidden');
}

function closeDownloadModal() {
  document.getElementById('download-modal').classList.add('hidden');
}

function openPillarModal(index) {
  const item = pillarDetails[index];
  document.getElementById('info-modal-tag').innerText = item.tag;
  document.getElementById('info-modal-title').innerText = item.title;
  document.getElementById('info-modal-body').innerText = item.body;
  document.getElementById('info-modal').classList.remove('hidden');
}

function openTrailerModal() {
  document.getElementById('info-modal-tag').innerText = "GAME OVERVIEW";
  document.getElementById('info-modal-title').innerText = "ABOUT WEBRPG!";
  document.getElementById('info-modal-body').innerText =
    "WebRPG! is a 3D Unity desktop game where you explore 5 sectors, talk to NPCs, and complete quizzes to master web browsing safety.";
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
  document.getElementById('info-modal-body').innerText =
    "WebRPG_Installer_x64.zip is starting.";
  document.getElementById('info-modal').classList.remove('hidden');
}

initLandingPage();