let currentAdmin = null;
let adminJobs = [];
let adminApps = [];
let adminStudents = [];
let adminSlots = [];
let adminAuditLogs = [];
let adminStaffList = [];
let activeInspectApp = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg) {
  const el = document.getElementById('toastBox');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 3300);
}

function showAdminAuthError(msg) {
  const box = document.getElementById('adminAuthAlert');
  if (!box) return;
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function renderAdminHeader() {
  if (!currentAdmin) return;
  const isFullAdmin = currentAdmin.role === 'admin';
  const deptLabel = currentAdmin.department && currentAdmin.department !== 'ALL' ? ` (${currentAdmin.department})` : '';
  document.getElementById('navAdminName').textContent = `${currentAdmin.name} • ${(currentAdmin.role || 'admin').toUpperCase()}${deptLabel}`;
  document.getElementById('admHeaderName').textContent = currentAdmin.name;
  document.getElementById('admHeaderRole').textContent = (currentAdmin.title || 'RIT PLACEMENT CELL').toUpperCase();
  document.getElementById('admRoleBadge').textContent = isFullAdmin ? 'FULL ADMIN' : `STAFF${deptLabel}`;
  document.getElementById('admScopeNote').textContent = isFullAdmin
    ? 'Full Administrative Access: manage drives, inspect all resumes, schedule slots, manage staff, and export reports.'
    : `Department Staff Coordinator (${currentAdmin.department || 'ALL'}): inspect resumes, manage pipeline stages, and schedule slots for your cohort.`;

  // Toggle Admin-only Staff & Security tab
  document.getElementById('tabBtnStaffAdmin').classList.toggle('hidden', !isFullAdmin);

  const openJobs = adminJobs.filter((j) => j.status === 'Open').length;
  const pending = adminApps.filter((a) => a.eligibility === 'Pending Inspection').length;
  const eligible = adminApps.filter((a) => a.eligibility === 'Eligible').length;

  document.getElementById('admOpenJobsBadge').textContent = `${openJobs} Open Drives`;
  document.getElementById('admPendingBadge').textContent = `${pending} Pending`;
  document.getElementById('admEligibleBadge').textContent = `${eligible} Eligible`;
}

function populateJobSelectors() {
  const sel = document.getElementById('filterAppJob');
  if (sel) {
    const prev = sel.value || 'ALL';
    sel.innerHTML = `<option value="ALL">All Job Vacancies (${adminApps.length})</option>` +
      adminJobs.map((j) => `<option value="${escapeHtml(j.id)}">${escapeHtml(j.company)} — ${escapeHtml(j.title)}</option>`).join('');
    if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
  }

  const slotSel = document.getElementById('slotJobId');
  if (slotSel) {
    const prev = slotSel.value;
    slotSel.innerHTML = adminJobs.map((j) => `<option value="${escapeHtml(j.id)}">${escapeHtml(j.company)} — ${escapeHtml(j.title)}</option>`).join('');
    if (prev && [...slotSel.options].some((o) => o.value === prev)) slotSel.value = prev;
  }
}

function renderAdminApplications() {
  const wrap = document.getElementById('adminAppsTableWrap');
  if (!wrap) return;
  const jobFilter = document.getElementById('filterAppJob').value;
  const statusFilter = document.getElementById('filterAppStatus').value;

  const exportLink = document.getElementById('exportShortlistCsvBtn');
  if (exportLink) {
    exportLink.href = `/api/admin/reports/export?type=shortlist&jobId=${encodeURIComponent(jobFilter)}`;
  }

  const filtered = adminApps.filter((app) => {
    if (jobFilter !== 'ALL' && app.jobId !== jobFilter) return false;
    if (statusFilter !== 'ALL' && app.eligibility !== statusFilter) return false;
    return true;
  });

  if (!filtered.length) {
    wrap.innerHTML = `<p style="color:var(--text-secondary); margin:8px 0;">No student applications match the selected filter within your role scope.</p>`;
    return;
  }

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Candidate</th>
            <th>Academic</th>
            <th>Job Vacancy</th>
            <th>Uploaded Resume</th>
            <th>AI Match</th>
            <th>Eligibility &amp; Pipeline</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map((app) => {
              const r = app.resume || {};
              const evalHint = app.evaluation;
              const meta = app.uploadedResumeMeta;
              let badgeClass = 'badge-amber';
              if (app.eligibility === 'Eligible') badgeClass = 'badge-emerald';
              if (app.eligibility === 'Not Eligible') badgeClass = 'badge-rose';

              return `
                <tr>
                  <td>
                    <strong>${escapeHtml(r.name || app.student?.name || 'Unknown')}</strong><br />
                    <span style="font-size:0.78rem; color:var(--text-muted); font-family:var(--font-mono);">${escapeHtml(r.rollNumber || '')}</span>
                  </td>
                  <td>
                    <span>${escapeHtml(r.branch || '--')} &bull; <strong>${Number(r.cgpa || 0).toFixed(2)}</strong></span><br />
                    <span style="font-size:0.78rem; color:var(--text-secondary);">Backlogs: ${r.backlogs ?? 0}</span>
                  </td>
                  <td>
                    <strong>${escapeHtml(app.job?.company || 'Removed')}</strong><br />
                    <span style="font-size:0.8rem; color:var(--text-secondary);">${escapeHtml(app.job?.title || '')}</span>
                  </td>
                  <td style="font-size:0.79rem;">
                    ${meta ? `<span style="color:var(--primary); font-weight:600;">${escapeHtml(meta.fileName)}</span>` : '<span style="color:var(--text-muted);">None</span>'}
                    ${app.bookedSlot ? `<div style="font-size:0.74rem; color:var(--teal);">Slot: ${escapeHtml(app.bookedSlot.date)} ${escapeHtml(app.bookedSlot.timeSlot)}</div>` : ''}
                  </td>
                  <td>
                    ${
                      evalHint
                        ? `<span class="badge ${evalHint.overallScore >= 70 ? 'badge-emerald' : 'badge-amber'}">${evalHint.overallScore}%</span>`
                        : '--'
                    }
                  </td>
                  <td>
                    <span class="badge ${badgeClass}">${escapeHtml(app.eligibility)}</span>
                    <div style="font-size:0.76rem; color:var(--indigo); font-weight:600; margin-top:4px;">
                      ${escapeHtml(app.pipelineStage || 'Application Review')}
                      ${app.offerLpa ? ` (${Number(app.offerLpa).toFixed(1)} LPA)` : ''}
                    </div>
                  </td>
                  <td>
                    <button type="button" class="btn btn-indigo btn-sm inspect-app-btn" data-id="${escapeHtml(app.id)}">
                      Inspect &amp; Update
                    </button>
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  wrap.querySelectorAll('.inspect-app-btn').forEach((btn) => {
    btn.addEventListener('click', () => openInspectionModal(btn.dataset.id));
  });
}

function renderAdminJobsList() {
  const container = document.getElementById('adminJobsList');
  if (!container) return;
  if (!adminJobs.length) {
    container.innerHTML = `<p style="color:var(--text-secondary);">No job vacancies posted yet.</p>`;
    return;
  }

  const isFullAdmin = currentAdmin?.role === 'admin';
  container.innerHTML = adminJobs
    .map(
      (job) => `
      <div style="padding:16px; border-radius:12px; border:1px solid var(--border-light); background:var(--bg-subtle);">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
          <div>
            <div class="job-company">${escapeHtml(job.company)}</div>
            <h4 style="margin:2px 0 4px; font-size:1.04rem;">${escapeHtml(job.title)}</h4>
            <div style="font-size:0.82rem; color:var(--text-secondary);">
              Qual: <strong>${escapeHtml(job.qualification)}</strong> &bull; Min CGPA ${Number(job.minCgpa).toFixed(2)} &bull; ${Number(job.packageLpa).toFixed(1)} LPA
            </div>
          </div>
          <span class="badge ${job.status === 'Open' ? 'badge-emerald' : 'badge-rose'}">${escapeHtml(job.status)}</span>
        </div>

        <div style="display:flex; gap:14px; flex-wrap:wrap; margin:10px 0; font-family:var(--font-mono); font-size:0.78rem; color:var(--primary); font-weight:600;">
          <span>Slots: ${job.slots} (${job.remainingSlots} open)</span>
          <span>Applied: ${job.applicantCount}</span>
          <span>Eligible: ${job.eligibleCount}</span>
          <span>Offers: ${job.offersCount ?? 0}</span>
        </div>

        <div class="tag-list" style="margin-bottom:12px;">
          ${(job.requirements || []).map((r) => `<span class="tech-tag">${escapeHtml(r)}</span>`).join('')}
        </div>

        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-ghost btn-sm toggle-job-btn" data-id="${escapeHtml(job.id)}" data-status="${job.status === 'Open' ? 'Closed' : 'Open'}">
            ${job.status === 'Open' ? 'Close Drive' : 'Reopen Drive'}
          </button>
          ${isFullAdmin ? `<button type="button" class="btn btn-rose btn-sm delete-job-btn" data-id="${escapeHtml(job.id)}">Delete Drive</button>` : ''}
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('.toggle-job-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await apiFetch(`/api/admin/jobs/${btn.dataset.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: btn.dataset.status })
      });
      showToast(`Vacancy marked ${btn.dataset.status}`);
      await refreshAdminData();
    });
  });

  container.querySelectorAll('.delete-job-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/admin/jobs/${btn.dataset.id}`, { method: 'DELETE' });
        showToast('Job vacancy deleted');
        await refreshAdminData();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

function renderAdminSlots() {
  const wrap = document.getElementById('adminSlotsList');
  if (!wrap) return;
  if (!adminSlots.length) {
    wrap.innerHTML = `<p style="color:var(--text-secondary);">No interview slots scheduled yet.</p>`;
    return;
  }
  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Drive</th>
            <th>Date &amp; Time</th>
            <th>Venue</th>
            <th>Bookings</th>
          </tr>
        </thead>
        <tbody>
          ${adminSlots
            .map(
              (sl) => `
              <tr>
                <td><strong>${escapeHtml(sl.jobCompany)}</strong><br /><span style="font-size:0.8rem; color:var(--text-secondary);">${escapeHtml(sl.jobTitle)}</span></td>
                <td style="font-family:var(--font-mono); font-size:0.82rem;">${escapeHtml(sl.date)}<br />${escapeHtml(sl.timeSlot)}</td>
                <td>${escapeHtml(sl.venue)}</td>
                <td><span class="badge ${sl.bookedCount >= sl.capacity ? 'badge-rose' : 'badge-emerald'}">${sl.bookedCount} / ${sl.capacity}</span></td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderAuditLogs() {
  const wrap = document.getElementById('auditLogsWrap');
  const badge = document.getElementById('auditCountBadge');
  if (!wrap) return;
  if (badge) badge.textContent = `${adminAuditLogs.length} Events`;

  if (!adminAuditLogs.length) {
    wrap.innerHTML = `<p style="color:var(--text-secondary);">No audit events recorded yet.</p>`;
    return;
  }

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Timestamp</th>
            <th>Actor</th>
            <th>Action</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          ${adminAuditLogs
            .map(
              (log) => `
              <tr>
                <td style="font-family:var(--font-mono); font-size:0.78rem; white-space:nowrap;">${escapeHtml(new Date(log.timestamp).toLocaleString())}</td>
                <td><strong>${escapeHtml(log.actorName)}</strong> <span class="badge badge-cyan">${escapeHtml(log.actorRole)}</span></td>
                <td><code style="font-size:0.78rem;">${escapeHtml(log.action)}</code></td>
                <td style="font-size:0.84rem; color:var(--text-secondary);">${escapeHtml(log.details)}</td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderStaffManagement() {
  const wrap = document.getElementById('staffListWrap');
  if (!wrap || currentAdmin?.role !== 'admin') return;

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Department Scope</th>
          </tr>
        </thead>
        <tbody>
          ${adminStaffList
            .map(
              (st) => `
              <tr>
                <td><strong>${escapeHtml(st.name)}</strong><br /><span style="font-size:0.78rem; color:var(--text-secondary);">${escapeHtml(st.title || '')}</span></td>
                <td style="font-family:var(--font-mono); font-size:0.82rem;">${escapeHtml(st.email)}</td>
                <td><span class="badge ${st.role === 'admin' ? 'badge-violet' : 'badge-cyan'}">${escapeHtml((st.role || 'staff').toUpperCase())}</span></td>
                <td><strong>${escapeHtml(st.department || 'ALL')}</strong></td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderResumeSheetHtml(r) {
  if (window.RitResumeTemplates) {
    return window.RitResumeTemplates.renderStyledResumeHtml(r);
  }
  return `<h2>${escapeHtml(r.name || 'Candidate')}</h2>`;
}

function renderAdminStudentsDirectory() {
  const wrap = document.getElementById('adminStudentsWrap');
  if (!wrap) return;
  const branch = document.getElementById('filterStudentBranch').value;
  const list = adminStudents.filter((s) => branch === 'ALL' || s.branch === branch);

  if (!list.length) {
    wrap.innerHTML = `<p style="color:var(--text-secondary);">No RIT students in this filter within your role scope.</p>`;
    return;
  }

  wrap.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Student</th>
            <th>Roll No</th>
            <th>Branch</th>
            <th>CGPA / Backlogs</th>
            <th>Key Skills</th>
            <th>Profile</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map(
              (s) => `
              <tr>
                <td><strong>${escapeHtml(s.name)}</strong><br /><span style="font-size:0.8rem; color:var(--text-secondary);">${escapeHtml(s.email)}</span></td>
                <td style="font-family:var(--font-mono);">${escapeHtml(s.rollNumber)}</td>
                <td>${escapeHtml(s.branch)}</td>
                <td><strong>${Number(s.cgpa).toFixed(2)}</strong> &bull; ${s.backlogs} backlogs</td>
                <td><div class="tag-list">${(s.resume?.skills || []).slice(0, 4).map((sk) => `<span class="tech-tag">${escapeHtml(sk)}</span>`).join('')}</div></td>
                <td><button type="button" class="btn btn-ghost btn-sm preview-student-btn" data-id="${escapeHtml(s.id)}">View Profile</button></td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  wrap.querySelectorAll('.preview-student-btn').forEach((btn) => {
    btn.addEventListener('click', () => openStudentPreviewModal(btn.dataset.id));
  });
}

function openInspectionModal(appId) {
  const app = adminApps.find((a) => a.id === appId);
  if (!app) return;
  activeInspectApp = app;

  document.getElementById('modalDecisionPanel').classList.remove('hidden');
  document.getElementById('modalJobLabel').textContent = `${app.job?.company || 'Job'} — ${app.job?.title || ''}`;
  document.getElementById('modalStudentTitle').textContent = app.resume?.name || app.student?.name || 'Candidate';
  document.getElementById('modalStudentSub').textContent = `Verdict: ${app.eligibility} • Stage: ${app.pipelineStage || 'Application Review'} • Qualification: ${app.job?.qualification || ''}`;
  document.getElementById('modalRemarkInput').value = app.adminRemark || '';
  document.getElementById('modalPipelineSelect').value = app.pipelineStage || 'Application Review';
  document.getElementById('modalOfferLpa').value = app.offerLpa ?? '';

  const checks = app.evaluation?.checks || [];
  document.getElementById('modalChecksList').innerHTML = checks
    .map(
      (c) => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 10px; border-radius:8px; background:#ffffff; border:1px solid ${c.passed ? '#a7f3d0' : '#fecaca'}; font-size:0.84rem;">
        <span>${escapeHtml(c.label)}</span>
        <span class="badge ${c.passed ? 'badge-emerald' : 'badge-rose'}">${c.passed ? 'PASS' : 'FAIL'}</span>
      </div>`
    )
    .join('');

  const missing = app.evaluation?.missingRequirements || [];
  document.getElementById('modalGapTips').innerHTML = missing.length
    ? `<strong>Missing Requirements:</strong> ${missing.map((m) => escapeHtml(m)).join(', ')}`
    : `<span style="color:var(--emerald); font-weight:600;">All key technical requirements covered.</span>`;

  const fileBox = document.getElementById('modalUploadedFileBox');
  const pdfFrame = document.getElementById('modalPdfFrame');
  const toggleBtn = document.getElementById('togglePdfPreviewBtn');
  pdfFrame.classList.add('hidden');
  pdfFrame.src = 'about:blank';
  toggleBtn.textContent = 'Preview PDF Inline';

  if (app.uploadedResumeMeta) {
    fileBox.classList.remove('hidden');
    const kb = ((app.uploadedResumeMeta.sizeBytes || 0) / 1024).toFixed(1);
    document.getElementById('modalUploadedFileName').textContent = `${app.uploadedResumeMeta.fileName} (${kb} KB)`;
    document.getElementById('modalCoverNote').textContent = app.coverNote ? `Student Note: "${app.coverNote}"` : 'No cover note attached.';
    const inlineUrl = `/api/admin/applications/${encodeURIComponent(app.id)}/resume-file`;
    document.getElementById('openResumeTabLink').href = inlineUrl;
    document.getElementById('downloadResumeLink').href = `${inlineUrl}?download=1`;

    const isPdf = (app.uploadedResumeMeta.mimeType || '').includes('pdf') || /\.pdf$/i.test(app.uploadedResumeMeta.fileName || '');
    toggleBtn.classList.toggle('hidden', !isPdf);
  } else {
    fileBox.classList.add('hidden');
  }

  document.getElementById('modalResumeSheet').innerHTML = renderResumeSheetHtml(app.resume || {});
  document.getElementById('inspectModal').classList.remove('hidden');
}

function openStudentPreviewModal(studentId) {
  const stu = adminStudents.find((s) => s.id === studentId);
  if (!stu) return;
  activeInspectApp = null;
  document.getElementById('modalDecisionPanel').classList.add('hidden');
  document.getElementById('modalUploadedFileBox').classList.add('hidden');
  document.getElementById('modalPdfFrame').classList.add('hidden');
  document.getElementById('modalJobLabel').textContent = 'RIT STUDENT DIRECTORY';
  document.getElementById('modalStudentTitle').textContent = stu.name;
  document.getElementById('modalStudentSub').textContent = `${stu.rollNumber} • ${stu.branch} • CGPA ${Number(stu.cgpa).toFixed(2)}`;
  document.getElementById('modalChecksList').innerHTML = `
    <div style="font-size:0.86rem; color:var(--text-secondary);">
      Viewing student profile resume. Open an application from Tab 1 to inspect the uploaded file and mark Eligible / Not Eligible.
    </div>
  `;
  document.getElementById('modalGapTips').innerHTML = '';
  const snap = {
    name: stu.name,
    email: stu.email,
    rollNumber: stu.rollNumber,
    branch: stu.branch,
    graduationYear: stu.graduationYear,
    cgpa: stu.cgpa,
    backlogs: stu.backlogs,
    ...(stu.resume || {})
  };
  document.getElementById('modalResumeSheet').innerHTML = renderResumeSheetHtml(snap);
  document.getElementById('inspectModal').classList.remove('hidden');
}

async function submitEligibilityDecision(eligibility) {
  if (!activeInspectApp) return;
  const adminRemark = document.getElementById('modalRemarkInput').value.trim();
  const pipelineStage = document.getElementById('modalPipelineSelect').value;
  const offerLpaRaw = document.getElementById('modalOfferLpa').value;
  try {
    await apiFetch(`/api/admin/applications/${activeInspectApp.id}/eligibility`, {
      method: 'PATCH',
      body: JSON.stringify({
        eligibility,
        adminRemark,
        pipelineStage: eligibility === 'Not Eligible' ? 'Closed / Not Selected' : pipelineStage,
        offerLpa: offerLpaRaw ? Number(offerLpaRaw) : null
      })
    });
    document.getElementById('inspectModal').classList.add('hidden');
    showToast(`Candidate marked ${eligibility}!`);
    await refreshAdminData();
  } catch (err) {
    showToast(err.message);
  }
}

async function savePipelineStageOnly() {
  if (!activeInspectApp) return;
  const pipelineStage = document.getElementById('modalPipelineSelect').value;
  const offerLpaRaw = document.getElementById('modalOfferLpa').value;
  const adminRemark = document.getElementById('modalRemarkInput').value.trim();
  try {
    await apiFetch(`/api/admin/applications/${activeInspectApp.id}/pipeline`, {
      method: 'PATCH',
      body: JSON.stringify({
        pipelineStage,
        offerLpa: offerLpaRaw ? Number(offerLpaRaw) : null,
        adminRemark
      })
    });
    document.getElementById('inspectModal').classList.add('hidden');
    showToast(`Pipeline stage updated to "${pipelineStage}"!`);
    await refreshAdminData();
  } catch (err) {
    showToast(err.message);
  }
}

async function refreshAdminData() {
  const requests = [
    apiFetch('/api/jobs'),
    apiFetch('/api/admin/applications'),
    apiFetch('/api/admin/students'),
    apiFetch('/api/admin/slots'),
    apiFetch('/api/admin/audit-logs')
  ];
  if (currentAdmin?.role === 'admin') {
    requests.push(apiFetch('/api/admin/staff'));
  }

  const results = await Promise.all(requests);
  adminJobs = results[0].jobs || [];
  adminApps = results[1].applications || [];
  adminStudents = results[2].students || [];
  adminSlots = results[3].slots || [];
  adminAuditLogs = results[4].auditLogs || [];
  if (currentAdmin?.role === 'admin' && results[5]) {
    adminStaffList = results[5].staff || [];
    document.getElementById('currentSecretDisplay').textContent = results[5].adminSecret || 'RIT-ADMIN-2026';
  }

  renderAdminHeader();
  populateJobSelectors();
  renderAdminApplications();
  renderAdminJobsList();
  renderAdminSlots();
  renderAuditLogs();
  renderStaffManagement();
  renderAdminStudentsDirectory();
}

function enterAdminDashboard(admin) {
  currentAdmin = admin;
  document.getElementById('adminAuthView').classList.add('hidden');
  document.getElementById('adminDashboard').classList.remove('hidden');
  document.getElementById('adminSessionBar').classList.remove('hidden');
  refreshAdminData();
}

function showAdminAuthView() {
  currentAdmin = null;
  document.getElementById('adminAuthView').classList.remove('hidden');
  document.getElementById('adminDashboard').classList.add('hidden');
  document.getElementById('adminSessionBar').classList.add('hidden');
}

function setupAdminListeners() {
  window.RitTurnstile?.mountTurnstile('admTurnstileWidget', 'admTurnstileStatus');

  document.getElementById('demoAdminFillBtn').addEventListener('click', () => {
    document.getElementById('admEmail').value = 'admin@rit.edu';
    document.getElementById('admPassword').value = 'admin123';
    document.getElementById('admSecret').value = 'RIT-ADMIN-2026';
  });

  document.getElementById('demoStaffFillBtn').addEventListener('click', () => {
    document.getElementById('admEmail').value = 'staff@rit.edu';
    document.getElementById('admPassword').value = 'staff123';
    document.getElementById('admSecret').value = 'RIT-ADMIN-2026';
  });

  document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    showAdminAuthError('');
    try {
      const data = await apiFetch('/api/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('admEmail').value,
          password: document.getElementById('admPassword').value,
          adminSecret: document.getElementById('admSecret').value,
          turnstileToken: window.RitTurnstile?.getTurnstileToken('admTurnstileWidget') || ''
        })
      });
      enterAdminDashboard(data.admin);
    } catch (err) {
      window.RitTurnstile?.resetTurnstile('admTurnstileWidget');
      showAdminAuthError(err.message);
    }
  });

  // Logout redirects automatically to RIT Home (/)
  document.getElementById('adminLogoutBtn').addEventListener('click', async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/';
  });

  document.querySelectorAll('.portal-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.portal-tab-btn').forEach((b) => b.classList.remove('admin-active'));
      btn.classList.add('admin-active');
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
      document.getElementById(btn.dataset.tab).classList.remove('hidden');
    });
  });

  document.getElementById('filterAppJob').addEventListener('change', renderAdminApplications);
  document.getElementById('filterAppStatus').addEventListener('change', renderAdminApplications);
  document.getElementById('filterStudentBranch').addEventListener('change', renderAdminStudentsDirectory);
  document.getElementById('refreshAdminBtn').addEventListener('click', refreshAdminData);

  document.getElementById('togglePdfPreviewBtn').addEventListener('click', () => {
    if (!activeInspectApp) return;
    const frame = document.getElementById('modalPdfFrame');
    const btn = document.getElementById('togglePdfPreviewBtn');
    if (frame.classList.contains('hidden')) {
      frame.src = `/api/admin/applications/${encodeURIComponent(activeInspectApp.id)}/resume-file`;
      frame.classList.remove('hidden');
      btn.textContent = 'Hide PDF Preview';
    } else {
      frame.classList.add('hidden');
      frame.src = 'about:blank';
      btn.textContent = 'Preview PDF Inline';
    }
  });

  document.getElementById('postJobForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const pkg = Number(document.getElementById('jPackage').value);
      const relHigh = Number(document.getElementById('jRelHigh').value) || pkg;
      const relAvg = Number(document.getElementById('jRelAvg').value) || Number((pkg * 0.88).toFixed(1));
      const relPct = Number(document.getElementById('jRelPct').value) || 18.0;
      const relSince = Number(document.getElementById('jRelSince').value) || 2021;
      const relRec = document.getElementById('jRelRec').value.trim();

      await apiFetch('/api/admin/jobs', {
        method: 'POST',
        body: JSON.stringify({
          company: document.getElementById('jCompany').value,
          title: document.getElementById('jTitle').value,
          packageLpa: pkg,
          slots: Number(document.getElementById('jSlots').value),
          qualification: document.getElementById('jQual').value,
          allowedBranches: document.getElementById('jBranches').value,
          minCgpa: Number(document.getElementById('jMinCgpa').value),
          maxBacklogs: Number(document.getElementById('jMaxBacklogs').value),
          location: document.getElementById('jLocation').value,
          deadline: document.getElementById('jDeadline').value,
          requirements: document.getElementById('jRequirements').value,
          description: document.getElementById('jDescription').value,
          companyRelationship: {
            partnerSince: relSince,
            highestSalaryPick: relHigh,
            averageLpaWithCollege: relAvg,
            recruitingPercentage: relPct,
            recommendation: relRec
          }
        })
      });
      e.target.reset();
      document.getElementById('jBranches').value = 'CSE, AI & DS, IT';
      document.getElementById('jMinCgpa').value = '7.5';
      document.getElementById('jMaxBacklogs').value = '0';
      document.getElementById('jLocation').value = 'Bengaluru (Hybrid)';
      document.getElementById('jDeadline').value = '2027-01-15';
      document.getElementById('jRelSince').value = '2021';
      showToast('Job vacancy & company relationship stats published!');
      await refreshAdminData();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('createSlotForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/slots', {
        method: 'POST',
        body: JSON.stringify({
          jobId: document.getElementById('slotJobId').value,
          date: document.getElementById('slotDate').value,
          capacity: Number(document.getElementById('slotCapacity').value),
          timeSlot: document.getElementById('slotTime').value,
          venue: document.getElementById('slotVenue').value
        })
      });
      document.getElementById('slotTime').value = '';
      showToast('Interview slot published for Eligible candidates!');
      await refreshAdminData();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('addStaffForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/staff', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('stName').value,
          email: document.getElementById('stEmail').value,
          role: document.getElementById('stRole').value,
          department: document.getElementById('stDept').value,
          password: document.getElementById('stPassword').value
        })
      });
      e.target.reset();
      showToast('Staff / Admin account added!');
      await refreshAdminData();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('rotateSecretForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/secret', {
        method: 'PATCH',
        body: JSON.stringify({ adminSecret: document.getElementById('newAdminSecret').value })
      });
      document.getElementById('newAdminSecret').value = '';
      showToast('Admin Secret Key updated!');
      await refreshAdminData();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('closeModalBtn').addEventListener('click', () => {
    document.getElementById('inspectModal').classList.add('hidden');
  });
  document.getElementById('inspectModal').addEventListener('click', (e) => {
    if (e.target.id === 'inspectModal') {
      document.getElementById('inspectModal').classList.add('hidden');
    }
  });

  document.getElementById('markEligibleBtn').addEventListener('click', () => submitEligibilityDecision('Eligible'));
  document.getElementById('markNotEligibleBtn').addEventListener('click', () => submitEligibilityDecision('Not Eligible'));
  document.getElementById('savePipelineBtn').addEventListener('click', savePipelineStageOnly);
}

async function initAdminPortal() {
  setupAdminListeners();
  const params = new URLSearchParams(window.location.search);
  if (params.get('fresh') === '1') {
    try {
      await fetch('/api/auth/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    params.delete('fresh');
    const cleanQuery = params.toString();
    window.history.replaceState({}, '', `/admin${cleanQuery ? '?' + cleanQuery : ''}`);
    showAdminAuthView();
    return;
  }

  try {
    const sess = await apiFetch('/api/auth/admin/session');
    if (sess.authenticated && sess.admin) {
      enterAdminDashboard(sess.admin);
    } else {
      showAdminAuthView();
    }
  } catch {
    showAdminAuthView();
  }
}

document.addEventListener('DOMContentLoaded', initAdminPortal);
