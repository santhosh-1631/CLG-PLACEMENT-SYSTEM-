function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function animateNumber(el, target, decimals = 1, duration = 1200) {
  if (!el) return;
  const start = performance.now();
  const numTarget = Number(target) || 0;
  function tick(now) {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = (numTarget * eased).toFixed(decimals);
    if (progress < 1) {
      requestAnimationFrame(tick);
    } else {
      el.textContent = numTarget.toFixed(decimals);
    }
  }
  requestAnimationFrame(tick);
}

function startLiveTicker(stats, jobs) {
  const el = document.getElementById('liveTickerText');
  if (!el) return;
  const messages = [
    `RIT AY ${stats.academicYear}: ${stats.placementPercentage}% Placement Rate (${stats.totalStudentsPlaced}/${stats.totalEligibleStudents} placed) with ${stats.totalOffers} total offers.`,
    `Highest Campus Package: ${stats.highestLpa} LPA offered by ${stats.highestPackageCompany} | Average Package: ${stats.averageLpa} LPA.`,
    `${stats.liveMetrics?.activeVacancies ?? jobs.length} Active Job Drives Open with ${stats.liveMetrics?.totalOpenSlots ?? 0} Available Slots across RIT.`,
    `Top Recruiting Partners: ${(stats.topRecruiters || []).slice(0, 6).join(', ')} & ${Math.max(0, (stats.companiesVisited || 74) - 6)}+ more.`
  ];
  let idx = 0;
  el.textContent = messages[0];
  setInterval(() => {
    idx = (idx + 1) % messages.length;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.textContent = messages[idx];
    el.style.animation = 'fadeSlideUp 0.45s ease';
  }, 4200);
}

function renderBranchBars(branchStats) {
  const container = document.getElementById('branchBarsContainer');
  if (!container) return;
  container.innerHTML = branchStats
    .map(
      (b) => `
      <div class="branch-bar-row">
        <div class="branch-bar-meta">
          <strong>${escapeHtml(b.branch)}</strong>
          <span style="font-family:var(--font-mono); color:var(--primary); font-weight:600;">
            ${Number(b.placedPct).toFixed(1)}% Placed &bull; Avg ${Number(b.avgLpa).toFixed(1)} LPA &bull; High ${Number(b.highestLpa).toFixed(1)} LPA
          </span>
        </div>
        <div class="branch-bar-track">
          <div class="branch-bar-fill" data-width="${Math.min(100, Number(b.placedPct))}%"></div>
        </div>
      </div>`
    )
    .join('');

  requestAnimationFrame(() => {
    setTimeout(() => {
      container.querySelectorAll('.branch-bar-fill').forEach((bar) => {
        bar.style.width = bar.getAttribute('data-width');
      });
    }, 150);
  });
}

function renderTrendChart(yearlyTrend) {
  const svg = document.getElementById('trendSvg');
  const legend = document.getElementById('trendLegend');
  if (!svg || !yearlyTrend || yearlyTrend.length === 0) return;

  const w = 420;
  const h = 185;
  const padX = 36;
  const padY = 26;
  const minPct = 80;
  const maxPct = 100;

  const pts = yearlyTrend.map((item, idx) => {
    const x = padX + (idx * (w - padX * 2)) / Math.max(1, yearlyTrend.length - 1);
    const norm = (Number(item.placedPct) - minPct) / (maxPct - minPct);
    const y = h - padY - Math.max(0, Math.min(1, norm)) * (h - padY * 2);
    return { x, y, ...item };
  });

  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${h - padY} L ${pts[0].x.toFixed(1)} ${h - padY} Z`;

  svg.innerHTML = `
    <defs>
      <linearGradient id="trendAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="rgba(29, 78, 216, 0.22)" />
        <stop offset="100%" stop-color="rgba(29, 78, 216, 0.0)" />
      </linearGradient>
    </defs>
    <line x1="${padX}" y1="${h - padY}" x2="${w - padX}" y2="${h - padY}" stroke="#cbd5e1" stroke-dasharray="4 4" />
    <path d="${areaD}" fill="url(#trendAreaGrad)" />
    <path id="trendLinePath" class="trend-line" d="${lineD}" />
    ${pts
      .map(
        (p) => `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.8" fill="#1d4ed8" stroke="#ffffff" stroke-width="2" />
      <text x="${p.x.toFixed(1)}" y="${(p.y - 12).toFixed(1)}" text-anchor="middle" fill="#0f172a" font-size="11" font-weight="700" font-family="JetBrains Mono, monospace">${Number(p.placedPct).toFixed(1)}%</text>
      <text x="${p.x.toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="#64748b" font-size="11" font-family="JetBrains Mono, monospace">${escapeHtml(p.year)}</text>
    `
      )
      .join('')}
  `;

  requestAnimationFrame(() => {
    setTimeout(() => {
      const path = document.getElementById('trendLinePath');
      if (path) path.classList.add('drawn');
    }, 180);
  });

  if (legend) {
    legend.innerHTML = yearlyTrend
      .map((y) => `<span>${escapeHtml(y.year)}: Avg ${y.avgLpa} LPA (High ${y.highestLpa} LPA)</span>`)
      .join('');
  }
}

function renderRecruiters(list) {
  const track = document.getElementById('recruiterMarquee');
  if (!track || !Array.isArray(list)) return;
  const doubled = [...list, ...list];
  track.innerHTML = doubled
    .map((company) => `<span class="recruiter-chip">${escapeHtml(company)}</span>`)
    .join('');
}

function renderPublicJobs(jobs) {
  const grid = document.getElementById('publicJobsGrid');
  if (!grid) return;
  if (!jobs.length) {
    grid.innerHTML = `<div class="glass-card">No active job vacancies posted yet.</div>`;
    return;
  }
  grid.innerHTML = jobs
    .map((job) => {
      const rel = job.companyRelationship || {};
      return `
      <article class="glass-card job-card">
        <div class="job-top">
          <div>
            <div class="job-company">${escapeHtml(job.company)}</div>
            <h3 class="job-title">${escapeHtml(job.title)}</h3>
          </div>
          <span class="badge ${job.status === 'Open' ? 'badge-emerald' : 'badge-rose'}">
            ${escapeHtml(job.status)} &bull; ${Number(job.packageLpa).toFixed(1)} LPA
          </span>
        </div>

        <p style="margin:0; font-size:0.9rem; color:var(--text-secondary);">${escapeHtml(job.description)}</p>

        <div class="job-meta-grid">
          <div class="job-meta-item">
            <span>Qualification</span>
            <strong>${escapeHtml(job.qualification)}</strong>
          </div>
          <div class="job-meta-item">
            <span>Slots</span>
            <strong>${job.slots} Total (${job.remainingSlots} Left)</strong>
          </div>
          <div class="job-meta-item">
            <span>Min CGPA</span>
            <strong>${Number(job.minCgpa).toFixed(2)} &bull; ${job.maxBacklogs} Backlogs</strong>
          </div>
        </div>

        ${
          rel.highestSalaryPick
            ? `<div class="rel-strip">
                 <span><strong>RIT × ${escapeHtml(job.company)}:</strong> Highest Pick ${Number(rel.highestSalaryPick).toFixed(1)} LPA</span>
                 <span>Avg ${Number(rel.averageLpaWithCollege).toFixed(1)} LPA</span>
                 <span>Recruiting Rate: ${Number(rel.recruitingPercentage).toFixed(1)}%</span>
               </div>`
            : ''
        }

        <div>
          <div style="font-size:0.74rem; font-family:var(--font-mono); color:var(--text-muted); margin-bottom:6px;">KEY REQUIREMENTS</div>
          <div class="tag-list">
            ${(job.requirements || []).map((req) => `<span class="tech-tag">${escapeHtml(req)}</span>`).join('')}
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-top:auto; padding-top:8px; border-top:1px solid var(--border-light);">
          <span style="font-size:0.8rem; color:var(--text-secondary);">Deadline: ${escapeHtml(job.deadline)} &bull; ${job.applicantCount} Applied</span>
          <button type="button" class="btn btn-primary btn-sm scroll-login-btn">Sign In to Apply &rarr;</button>
        </div>
      </article>
    `;
    })
    .join('');

  grid.querySelectorAll('.scroll-login-btn').forEach((btn) => {
    btn.addEventListener('click', scrollToUnifiedLogin);
  });
}

function scrollToUnifiedLogin() {
  const box = document.getElementById('unifiedLoginBox');
  if (box) {
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => document.getElementById('uniEmail')?.focus(), 350);
  }
}

function showUnifiedError(msg) {
  const box = document.getElementById('unifiedAuthAlert');
  if (!box) return;
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function updateRoleVisuals(roleInfo) {
  const badge = document.getElementById('detectedRoleBadge');
  const secretWrap = document.getElementById('adminSecretWrap');
  const secretInput = document.getElementById('uniAdminSecret');

  if (roleInfo.requiresSecret) {
    badge.className = 'badge badge-violet';
    badge.textContent = roleInfo.role === 'staff' ? 'STAFF DETECTED (SECRET REQUIRED)' : 'ADMIN DETECTED (SECRET REQUIRED)';
    secretWrap.classList.remove('hidden');
    secretInput.required = true;
  } else if (roleInfo.role === 'student') {
    badge.className = 'badge badge-emerald';
    badge.textContent = 'STUDENT ACCOUNT';
    secretWrap.classList.add('hidden');
    secretInput.required = false;
    secretInput.value = '';
  } else {
    badge.className = 'badge badge-cyan';
    badge.textContent = 'ENTER @RIT.EDU EMAIL';
    secretWrap.classList.add('hidden');
    secretInput.required = false;
  }
}

async function checkEmailRole(email) {
  const trimmed = String(email || '').trim();
  if (!trimmed || !trimmed.includes('@')) {
    updateRoleVisuals({ role: 'unknown', requiresSecret: false });
    return;
  }
  try {
    const res = await fetch('/api/auth/check-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: trimmed })
    });
    const info = await res.json();
    updateRoleVisuals(info);
  } catch {
    // ignore
  }
}

function setupUnifiedLogin() {
  const emailInput = document.getElementById('uniEmail');
  const passInput = document.getElementById('uniPassword');
  const secretInput = document.getElementById('uniAdminSecret');
  const form = document.getElementById('unifiedLoginForm');

  window.RitTurnstile?.mountTurnstile('uniTurnstileWidget', 'uniTurnstileStatus');

  let debounceTimer = null;
  emailInput.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => checkEmailRole(emailInput.value), 180);
  });
  emailInput.addEventListener('blur', () => checkEmailRole(emailInput.value));

  document.querySelectorAll('.uni-demo-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      showUnifiedError('');
      emailInput.value = btn.dataset.email;
      passInput.value = btn.dataset.pass;
      await checkEmailRole(btn.dataset.email);
      secretInput.value = btn.dataset.secret || '';
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showUnifiedError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailInput.value.trim(),
          password: passInput.value,
          adminSecret: secretInput.value,
          turnstileToken: window.RitTurnstile?.getTurnstileToken('uniTurnstileWidget') || ''
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        window.RitTurnstile?.resetTurnstile('uniTurnstileWidget');
        if (data.requiresSecret) {
          updateRoleVisuals({ role: 'admin', requiresSecret: true });
        }
        throw new Error(data.error || 'Sign-in failed.');
      }
      window.location.href = data.redirectTo || '/';
    } catch (err) {
      showUnifiedError(err.message);
    }
  });

  document.getElementById('openOtpRegBtn').addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    window.location.href = '/student?fresh=1&register=1';
  });

  document.getElementById('scrollToLoginBtn').addEventListener('click', scrollToUnifiedLogin);
}

async function initLanding() {
  setupUnifiedLogin();
  try {
    const [statsRes, jobsRes] = await Promise.all([fetch('/api/stats'), fetch('/api/jobs')]);
    const stats = await statsRes.json();
    const { jobs } = await jobsRes.json();

    const pct = Number(stats.placementPercentage) || 0;
    const circumference = 2 * Math.PI * 65;
    const ring = document.getElementById('placementRing');
    if (ring) {
      ring.style.strokeDasharray = circumference;
      ring.style.strokeDashoffset = circumference;
      setTimeout(() => {
        ring.style.strokeDashoffset = circumference * (1 - pct / 100);
      }, 150);
    }

    animateNumber(document.getElementById('placementPctVal'), pct, 1, 1400);
    animateNumber(document.getElementById('highestLpaHero'), stats.highestLpa, 1, 1300);
    animateNumber(document.getElementById('averageLpaHero'), stats.averageLpa, 1, 1300);
    animateNumber(document.getElementById('kpiPct'), pct, 1, 1400);
    animateNumber(document.getElementById('kpiHighest'), stats.highestLpa, 1, 1400);
    animateNumber(document.getElementById('kpiAverage'), stats.averageLpa, 1, 1400);
    animateNumber(document.getElementById('kpiOffers'), stats.totalOffers, 0, 1400);

    document.getElementById('academicYearBadge').textContent = `AY ${stats.academicYear}`;
    document.getElementById('highestPkgCompany').textContent = stats.highestPackageCompany;
    document.getElementById('kpiMedian').textContent = Number(stats.medianLpa).toFixed(1);
    document.getElementById('kpiCompanies').textContent = stats.companiesVisited;
    document.getElementById('liveVacancies').textContent = stats.liveMetrics?.activeVacancies ?? '--';
    document.getElementById('liveSlots').textContent = stats.liveMetrics?.totalOpenSlots ?? '--';
    document.getElementById('placedRatio').textContent = `${stats.totalStudentsPlaced}/${stats.totalEligibleStudents}`;

    renderBranchBars(stats.branchStats || []);
    renderTrendChart(stats.yearlyTrend || []);
    renderRecruiters(stats.topRecruiters || []);
    renderPublicJobs(jobs || []);
    startLiveTicker(stats, jobs || []);
  } catch (err) {
    console.error('Failed to load placement telemetry:', err);
  }
}

document.addEventListener('DOMContentLoaded', initLanding);
