let currentStudent = null;
let allJobs = [];
let myApplications = [];
let draftProjects = [];
let draftExperience = [];
let activeApplyJobId = null;
let selectedTemplateId = 'sidebar';
let selectedAccentColor = '#1d4ed8';
let activeOtpChallenge = '';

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
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 3400);
}

function showAuthError(msg) {
  const box = document.getElementById('authAlert');
  if (!box) return;
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function showAuthSuccess(msg) {
  const box = document.getElementById('authSuccess');
  if (!box) return;
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  box.textContent = msg;
  box.classList.remove('hidden');
}

function showApplyModalError(msg) {
  const box = document.getElementById('applyModalAlert');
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

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function checkJobMatchForStudent(job, student) {
  if (!student) return { ok: false, reasons: [] };
  const reasons = [];
  const cgpaOk = Number(student.cgpa) >= Number(job.minCgpa || 0);
  const backlogsOk = Number(student.backlogs || 0) <= Number(job.maxBacklogs ?? 0);
  const branchOk = !Array.isArray(job.allowedBranches) || job.allowedBranches.length === 0 || job.allowedBranches.includes(student.branch);
  if (!cgpaOk) reasons.push(`Requires CGPA >= ${job.minCgpa}`);
  if (!backlogsOk) reasons.push(`Max ${job.maxBacklogs} backlogs`);
  if (!branchOk) reasons.push(`Branch target: ${job.allowedBranches.join('/')}`);
  return { ok: cgpaOk && backlogsOk && branchOk, reasons };
}

function renderStudentHeader() {
  if (!currentStudent) return;
  document.getElementById('navStudentName').textContent = currentStudent.name;
  document.getElementById('stuHeaderMeta').textContent = `RIT // ${currentStudent.rollNumber} // B.TECH ${currentStudent.branch} // CLASS OF ${currentStudent.graduationYear}`;
  document.getElementById('stuHeaderName').textContent = currentStudent.name;
  document.getElementById('stuHeaderStats').textContent = `CGPA ${Number(currentStudent.cgpa).toFixed(2)} • Active Backlogs: ${currentStudent.backlogs} • ${currentStudent.email}`;
  document.getElementById('stuAppSummaryBadge').textContent = `${myApplications.length} Applications`;
  const eligCount = myApplications.filter((a) => a.eligibility === 'Eligible').length;
  document.getElementById('stuEligibleBadge').textContent = `${eligCount} Eligible`;
}

function renderStudentJobs() {
  const grid = document.getElementById('studentJobsGrid');
  if (!grid) return;
  const query = (document.getElementById('jobSearchInput').value || '').trim().toLowerCase();
  const onlyMatching = document.getElementById('onlyMatchingToggle').checked;

  const filtered = allJobs.filter((job) => {
    const text = [
      job.company,
      job.title,
      job.qualification,
      job.location,
      ...(job.requirements || [])
    ]
      .join(' ')
      .toLowerCase();
    if (query && !text.includes(query)) return false;
    if (onlyMatching && !checkJobMatchForStudent(job, currentStudent).ok) return false;
    return true;
  });

  if (!filtered.length) {
    grid.innerHTML = `<div class="glass-card" style="grid-column:1/-1;">No matching job vacancies found for the current filter.</div>`;
    return;
  }

  grid.innerHTML = filtered
    .map((job) => {
      const existingApp = myApplications.find((a) => a.jobId === job.id);
      const match = checkJobMatchForStudent(job, currentStudent);
      const rel = job.companyRelationship || {};

      let actionBtn = '';
      if (job.status !== 'Open') {
        actionBtn = `<button class="btn btn-ghost btn-sm" disabled>Closed</button>`;
      } else if (existingApp) {
        if (existingApp.eligibility === 'Pending Inspection') {
          actionBtn = `<button class="btn btn-primary btn-sm open-apply-modal-btn" data-id="${escapeHtml(job.id)}">Re-Upload &amp; Update Resume</button>`;
        } else {
          actionBtn = `<span class="badge ${existingApp.eligibility === 'Eligible' ? 'badge-emerald' : 'badge-rose'}">${escapeHtml(existingApp.eligibility)}</span>`;
        }
      } else {
        actionBtn = `<button class="btn btn-primary btn-sm open-apply-modal-btn" data-id="${escapeHtml(job.id)}">Inspect Company &amp; Apply &rarr;</button>`;
      }

      return `
        <article class="glass-card job-card">
          <div class="job-top">
            <div>
              <div class="job-company">${escapeHtml(job.company)} &bull; ${escapeHtml(job.location)}</div>
              <h3 class="job-title">${escapeHtml(job.title)}</h3>
            </div>
            <span class="badge badge-cyan">${Number(job.packageLpa).toFixed(1)} LPA</span>
          </div>

          <p style="margin:0; font-size:0.9rem; color:var(--text-secondary);">${escapeHtml(job.description)}</p>

          <div class="job-meta-grid">
            <div class="job-meta-item">
              <span>Qualification</span>
              <strong>${escapeHtml(job.qualification)}</strong>
            </div>
            <div class="job-meta-item">
              <span>Job Slots</span>
              <strong>${job.slots} Total (${job.remainingSlots} Left)</strong>
            </div>
            <div class="job-meta-item">
              <span>Cutoff</span>
              <strong>CGPA ${Number(job.minCgpa).toFixed(2)} &bull; ${job.maxBacklogs} Backlogs</strong>
            </div>
          </div>

          ${
            rel.highestSalaryPick
              ? `<div class="rel-strip">
                   <span><strong>RIT Track Record:</strong> High ${Number(rel.highestSalaryPick).toFixed(1)} LPA</span>
                   <span>Avg ${Number(rel.averageLpaWithCollege).toFixed(1)} LPA</span>
                   <span>Selection ${Number(rel.recruitingPercentage).toFixed(1)}%</span>
                 </div>`
              : ''
          }

          <div class="tag-list">
            ${(job.requirements || []).map((r) => `<span class="tech-tag">${escapeHtml(r)}</span>`).join('')}
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; padding-top:10px; border-top:1px solid var(--border-light); margin-top:auto;">
            <div>
              ${
                match.ok
                  ? `<span class="badge badge-emerald">Profile Meets Cutoff</span>`
                  : `<span class="badge badge-amber" title="${escapeHtml(match.reasons.join(', '))}">Note: ${escapeHtml(match.reasons[0] || 'Check criteria')}</span>`
              }
            </div>
            ${actionBtn}
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('.open-apply-modal-btn').forEach((btn) => {
    btn.addEventListener('click', () => openApplyUploadModal(btn.dataset.id));
  });
}

function renderCompanyRelationshipPanel(job) {
  const container = document.getElementById('companyRelContainer');
  if (!container) return;
  const rel = job.companyRelationship || {};
  const records = rel.pastYearsRecords || [];

  container.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
      <strong style="color:var(--navy); font-size:0.96rem;">RIT &times; ${escapeHtml(job.company)} — Campus Relationship &amp; Hiring History</strong>
      <span class="badge badge-violet">Partner Since ${escapeHtml(rel.partnerSince || '2023')}</span>
    </div>

    <div class="rel-stats-grid">
      <div class="rel-stat-box">
        <span>Highest Salary Pick</span>
        <strong>${Number(rel.highestSalaryPick || job.packageLpa).toFixed(1)} LPA</strong>
      </div>
      <div class="rel-stat-box">
        <span>Average LPA at RIT</span>
        <strong>${Number(rel.averageLpaWithCollege || job.packageLpa).toFixed(1)} LPA</strong>
      </div>
      <div class="rel-stat-box">
        <span>Recruiting %</span>
        <strong>${Number(rel.recruitingPercentage || 18).toFixed(1)}%</strong>
      </div>
      <div class="rel-stat-box">
        <span>Current Drive Offer</span>
        <strong>${Number(job.packageLpa).toFixed(1)} LPA</strong>
      </div>
    </div>

    ${
      rel.recommendation
        ? `<div style="padding:10px 12px; border-radius:8px; background:#eff6ff; border:1px solid #bfdbfe; font-size:0.84rem; color:#1e3a8a; margin-bottom:10px;">
             <strong>Placement Cell Recommendation:</strong> ${escapeHtml(rel.recommendation)}
           </div>`
        : ''
    }

    ${
      records.length
        ? `<div class="table-wrap">
             <table>
               <thead>
                 <tr>
                   <th>Year</th>
                   <th>RIT Students Hired</th>
                   <th>Highest LPA</th>
                   <th>Average LPA</th>
                 </tr>
               </thead>
               <tbody>
                 ${records
                   .map(
                     (rec) => `
                     <tr>
                       <td><strong>${escapeHtml(rec.year)}</strong></td>
                       <td>${escapeHtml(rec.hired)} hired</td>
                       <td>${Number(rec.highestLpa).toFixed(1)} LPA</td>
                       <td>${Number(rec.avgLpa).toFixed(1)} LPA</td>
                     </tr>`
                   )
                   .join('')}
               </tbody>
             </table>
           </div>`
        : ''
    }
  `;
}

async function runLiveResumeAnalyzer(jobId, uploadedResume = null) {
  const badge = document.getElementById('analyzerScoreBadge');
  const body = document.getElementById('analyzerResultBody');
  if (!badge || !body) return;
  try {
    const res = await apiFetch('/api/student/analyze-resume', {
      method: 'POST',
      body: JSON.stringify({ jobId, uploadedResume })
    });
    const a = res.analysis;
    badge.textContent = `${a.overallScore}% Match`;
    badge.className = `badge ${a.overallScore >= 75 ? 'badge-emerald' : a.overallScore >= 50 ? 'badge-amber' : 'badge-rose'}`;

    body.innerHTML = `
      <div style="margin-bottom:8px;"><strong>Skills Matched (${a.matchedRequirements.length}):</strong>
        <div class="tag-list" style="margin-top:4px;">
          ${a.matchedRequirements.length ? a.matchedRequirements.map((m) => `<span class="badge badge-emerald">${escapeHtml(m)}</span>`).join('') : '<span style="color:var(--text-muted);">None detected yet</span>'}
        </div>
      </div>
      <div style="margin-bottom:8px;"><strong>Missing / Gap Skills (${a.missingRequirements.length}):</strong>
        <div class="tag-list" style="margin-top:4px;">
          ${a.missingRequirements.length ? a.missingRequirements.map((m) => `<span class="badge badge-amber">${escapeHtml(m)}</span>`).join('') : '<span class="badge badge-emerald">No gaps</span>'}
        </div>
      </div>
      <div style="padding-top:6px; border-top:1px solid var(--border-light);">
        <strong>Recommendations:</strong>
        <ul style="margin:4px 0 0 16px; padding:0;">
          ${(a.tips || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
        </ul>
      </div>
    `;
  } catch (err) {
    body.textContent = err.message;
  }
}

function openApplyUploadModal(jobId) {
  const job = allJobs.find((j) => j.id === jobId);
  if (!job) return;
  activeApplyJobId = jobId;
  showApplyModalError('');

  const fileInput = document.getElementById('applyResumeFile');
  fileInput.value = '';
  document.getElementById('applySelectedFileInfo').textContent = 'No file chosen yet — upload required';
  document.getElementById('applyCoverNote').value = '';

  document.getElementById('applyModalJobTitle').textContent = `${job.company} — ${job.title}`;
  document.getElementById('applyModalJobSub').textContent = `${job.qualification} • ${job.slots} Slots (${job.remainingSlots} Left) • Min CGPA ${Number(job.minCgpa).toFixed(2)}`;

  renderCompanyRelationshipPanel(job);
  runLiveResumeAnalyzer(jobId, null);
  document.getElementById('applyUploadModal').classList.remove('hidden');
}

function closeApplyUploadModal() {
  activeApplyJobId = null;
  document.getElementById('applyUploadModal').classList.add('hidden');
}

function renderProjectsInputs() {
  const container = document.getElementById('projectsList');
  if (!container) return;
  container.innerHTML = draftProjects
    .map(
      (proj, idx) => `
      <div style="padding:12px; border-radius:10px; border:1px solid var(--border-light); background:var(--bg-subtle);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <strong style="font-size:0.85rem; color:var(--primary);">Project #${idx + 1}</strong>
          <button type="button" class="btn btn-rose btn-sm remove-proj-btn" data-idx="${idx}">Remove</button>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>Project Title</label>
            <input class="proj-title" data-idx="${idx}" value="${escapeHtml(proj.title)}" placeholder="e.g. Neural Code Search" />
          </div>
          <div class="form-field">
            <label>Tech Stack</label>
            <input class="proj-tech" data-idx="${idx}" value="${escapeHtml(proj.tech)}" placeholder="Python, React, Docker" />
          </div>
          <div class="form-field full">
            <label>Impact / Description</label>
            <input class="proj-desc" data-idx="${idx}" value="${escapeHtml(proj.description)}" placeholder="What you built and measurable outcome..." />
          </div>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('.proj-title').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      draftProjects[Number(e.target.dataset.idx)].title = e.target.value;
      updateLiveResumePreview();
    });
  });
  container.querySelectorAll('.proj-tech').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      draftProjects[Number(e.target.dataset.idx)].tech = e.target.value;
      updateLiveResumePreview();
    });
  });
  container.querySelectorAll('.proj-desc').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      draftProjects[Number(e.target.dataset.idx)].description = e.target.value;
      updateLiveResumePreview();
    });
  });
  container.querySelectorAll('.remove-proj-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      draftProjects.splice(Number(e.target.dataset.idx), 1);
      renderProjectsInputs();
      updateLiveResumePreview();
    });
  });
}

function renderExperienceInputs() {
  const container = document.getElementById('expList');
  if (!container) return;
  container.innerHTML = draftExperience
    .map(
      (exp, idx) => `
      <div style="padding:12px; border-radius:10px; border:1px solid var(--border-light); background:var(--bg-subtle);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <strong style="font-size:0.85rem; color:var(--primary);">Experience #${idx + 1}</strong>
          <button type="button" class="btn btn-rose btn-sm remove-exp-btn" data-idx="${idx}">Remove</button>
        </div>
        <div class="form-grid">
          <div class="form-field">
            <label>Role</label>
            <input class="exp-role" data-idx="${idx}" value="${escapeHtml(exp.role)}" placeholder="Software Engineering Intern" />
          </div>
          <div class="form-field">
            <label>Company</label>
            <input class="exp-company" data-idx="${idx}" value="${escapeHtml(exp.company)}" placeholder="Company Name" />
          </div>
          <div class="form-field">
            <label>Duration</label>
            <input class="exp-duration" data-idx="${idx}" value="${escapeHtml(exp.duration)}" placeholder="May 2025 - Jul 2025" />
          </div>
          <div class="form-field">
            <label>Highlights</label>
            <input class="exp-highlights" data-idx="${idx}" value="${escapeHtml(exp.highlights)}" placeholder="Key achievement or metric" />
          </div>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('.exp-role').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      draftExperience[Number(e.target.dataset.idx)].role = e.target.value;
      updateLiveResumePreview();
    });
  });
  container.querySelectorAll('.exp-company').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      draftExperience[Number(e.target.dataset.idx)].company = e.target.value;
      updateLiveResumePreview();
    });
  });
  container.querySelectorAll('.exp-duration').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      draftExperience[Number(e.target.dataset.idx)].duration = e.target.value;
      updateLiveResumePreview();
    });
  });
  container.querySelectorAll('.exp-highlights').forEach((inp) => {
    inp.addEventListener('input', (e) => {
      draftExperience[Number(e.target.dataset.idx)].highlights = e.target.value;
      updateLiveResumePreview();
    });
  });
  container.querySelectorAll('.remove-exp-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      draftExperience.splice(Number(e.target.dataset.idx), 1);
      renderExperienceInputs();
      updateLiveResumePreview();
    });
  });
}

function populateResumeForm() {
  if (!currentStudent) return;
  const r = currentStudent.resume || {};
  document.getElementById('rName').value = currentStudent.name || '';
  document.getElementById('rRoll').value = currentStudent.rollNumber || '';
  document.getElementById('rBranch').value = currentStudent.branch || 'CSE';
  document.getElementById('rCgpa').value = currentStudent.cgpa ?? 8.0;
  document.getElementById('rBacklogs').value = currentStudent.backlogs ?? 0;
  document.getElementById('rGradYear').value = currentStudent.graduationYear ?? 2026;
  document.getElementById('rHeadline').value = r.headline || '';
  document.getElementById('rPhone').value = r.phone || '';
  document.getElementById('rLocation').value = r.location || '';
  document.getElementById('rGithub').value = r.github || '';
  document.getElementById('rLinkedin').value = r.linkedin || '';
  document.getElementById('rSummary').value = r.summary || '';
  document.getElementById('rSkills').value = (r.skills || []).join(', ');
  document.getElementById('rCerts').value = (r.certifications || []).join(', ');
  document.getElementById('rAchievements').value = (r.achievements || []).join(', ');

  draftProjects = JSON.parse(JSON.stringify(r.projects || []));
  draftExperience = JSON.parse(JSON.stringify(r.experience || []));
  selectedTemplateId = r.templateId || 'sidebar';
  selectedAccentColor = r.accentColor || '#1d4ed8';
  syncTemplateAndColorControls();
  renderProjectsInputs();
  renderExperienceInputs();
  updateLiveResumePreview();
}

function syncTemplateAndColorControls() {
  document.querySelectorAll('#templatePickerGrid .template-option').forEach((btn) => {
    btn.classList.toggle('selected', btn.dataset.tpl === selectedTemplateId);
  });
  document.querySelectorAll('.color-swatch').forEach((sw) => {
    sw.classList.toggle('selected', sw.dataset.color.toLowerCase() === selectedAccentColor.toLowerCase());
  });
  const colorPicker = document.getElementById('customAccentColor');
  if (colorPicker) colorPicker.value = selectedAccentColor;
}

function getDraftResumePayload() {
  const splitCsv = (val) =>
    String(val || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  return {
    name: document.getElementById('rName').value.trim(),
    rollNumber: document.getElementById('rRoll').value.trim(),
    branch: document.getElementById('rBranch').value,
    cgpa: Number(document.getElementById('rCgpa').value),
    backlogs: Number(document.getElementById('rBacklogs').value),
    graduationYear: Number(document.getElementById('rGradYear').value),
    resume: {
      templateId: selectedTemplateId,
      accentColor: selectedAccentColor,
      headline: document.getElementById('rHeadline').value.trim(),
      phone: document.getElementById('rPhone').value.trim(),
      location: document.getElementById('rLocation').value.trim(),
      github: document.getElementById('rGithub').value.trim(),
      linkedin: document.getElementById('rLinkedin').value.trim(),
      summary: document.getElementById('rSummary').value.trim(),
      skills: splitCsv(document.getElementById('rSkills').value),
      certifications: splitCsv(document.getElementById('rCerts').value),
      achievements: splitCsv(document.getElementById('rAchievements').value),
      projects: draftProjects.filter((p) => p.title || p.description),
      experience: draftExperience.filter((e) => e.role || e.company)
    }
  };
}

function updateLiveResumePreview() {
  const sheet = document.getElementById('resumePreviewSheet');
  if (!sheet || !currentStudent) return;
  const p = getDraftResumePayload();
  p.email = currentStudent.email;

  if (window.RitResumeTemplates) {
    sheet.innerHTML = window.RitResumeTemplates.renderStyledResumeHtml(p);
    const strength = window.RitResumeTemplates.computeResumeStrength(p);
    const scoreBadge = document.getElementById('strengthScoreLabel');
    const barFill = document.getElementById('strengthBarFill');
    const tipText = document.getElementById('strengthTipText');
    if (scoreBadge) {
      scoreBadge.textContent = `${strength.score}%`;
      scoreBadge.className = `badge ${strength.score >= 80 ? 'badge-emerald' : strength.score >= 55 ? 'badge-amber' : 'badge-rose'}`;
    }
    if (barFill) barFill.style.width = `${strength.score}%`;
    if (tipText) {
      tipText.textContent = strength.tips.length ? `Tip: ${strength.tips[0]}` : 'Excellent! Your resume is complete and recruiter-ready.';
    }
  }
}

function renderMyApplications() {
  const container = document.getElementById('studentAppsContainer');
  if (!container) return;
  if (!myApplications.length) {
    container.innerHTML = `<p style="color:var(--text-secondary);">You haven't applied to any job vacancies yet. Open "Job Vacancies & Apply" to upload your resume and submit!</p>`;
    return;
  }

  container.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:14px;">
      ${myApplications
        .map((app) => {
          let badgeClass = 'badge-amber';
          if (app.eligibility === 'Eligible') badgeClass = 'badge-emerald';
          if (app.eligibility === 'Not Eligible') badgeClass = 'badge-rose';
          const meta = app.uploadedResumeMeta;
          const slots = app.availableSlots || [];

          return `
            <div class="glass-card" style="padding:18px;">
              <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px;">
                <div>
                  <div class="job-company">${escapeHtml(app.job?.company || 'Drive')} &bull; ${app.job ? Number(app.job.packageLpa).toFixed(1) + ' LPA' : ''}</div>
                  <h4 style="margin:4px 0;">${escapeHtml(app.job?.title || '')}</h4>
                  <div style="font-size:0.83rem; color:var(--text-secondary);">
                    ${meta ? `Uploaded Resume: <strong>${escapeHtml(meta.fileName)}</strong> (<a href="/api/student/applications/${escapeHtml(app.id)}/resume-file" target="_blank" rel="noopener">View PDF</a>)` : ''}
                    ${app.resumeAnalysis ? ` &bull; Match Score: <strong>${app.resumeAnalysis.overallScore}%</strong>` : ''}
                  </div>
                </div>
                <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                  <span class="badge ${badgeClass}">${escapeHtml(app.eligibility)}</span>
                  <span class="badge badge-violet">Stage: ${escapeHtml(app.pipelineStage || 'Application Review')}</span>
                  ${app.offerLpa ? `<span class="badge badge-emerald">Offer: ${Number(app.offerLpa).toFixed(1)} LPA</span>` : ''}
                </div>
              </div>

              <div style="margin-top:10px; font-size:0.85rem; color:var(--text-secondary);">
                <strong>Admin Remark:</strong> ${app.adminRemark ? escapeHtml(app.adminRemark) : '<em>Awaiting RIT Placement Cell review</em>'}
                ${app.inspectedBy ? ` <span style="color:var(--text-muted);">(${escapeHtml(app.inspectedBy)})</span>` : ''}
              </div>

              ${
                app.eligibility === 'Eligible'
                  ? `<div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--border-light);">
                       <div style="font-size:0.82rem; font-weight:600; color:var(--navy); margin-bottom:8px;">
                         Interview Slot Scheduler
                         ${app.bookedSlot ? `<span class="badge badge-emerald" style="margin-left:8px;">Booked: ${escapeHtml(app.bookedSlot.date)} ${escapeHtml(app.bookedSlot.timeSlot)} @ ${escapeHtml(app.bookedSlot.venue)}</span>` : ''}
                       </div>
                       ${
                         slots.length
                           ? `<div style="display:flex; gap:8px; flex-wrap:wrap;">
                                ${slots
                                  .map(
                                    (sl) => `
                                    <button type="button" class="btn ${sl.isBookedByMe ? 'btn-emerald' : 'btn-ghost'} btn-sm book-slot-btn"
                                      data-app-id="${escapeHtml(app.id)}" data-slot-id="${escapeHtml(sl.id)}"
                                      ${!sl.isBookedByMe && sl.remainingCapacity <= 0 ? 'disabled' : ''}>
                                      ${escapeHtml(sl.date)} | ${escapeHtml(sl.timeSlot)} (${sl.remainingCapacity} left) ${sl.isBookedByMe ? '✓ Booked' : ''}
                                    </button>`
                                  )
                                  .join('')}
                              </div>`
                           : `<span style="font-size:0.82rem; color:var(--text-muted);">Interview slots will appear here once published by Placement Cell.</span>`
                       }
                     </div>`
                  : ''
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  container.querySelectorAll('.book-slot-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch('/api/student/book-slot', {
          method: 'POST',
          body: JSON.stringify({
            applicationId: btn.dataset.appId,
            slotId: btn.dataset.slotId
          })
        });
        showToast('Interview slot booked successfully!');
        await refreshDashboardData();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

async function refreshDashboardData() {
  const [profData, jobsData, appsData] = await Promise.all([
    apiFetch('/api/student/profile'),
    apiFetch('/api/jobs'),
    apiFetch('/api/student/applications')
  ]);
  currentStudent = profData.student;
  allJobs = jobsData.jobs || [];
  myApplications = appsData.applications || [];

  renderStudentHeader();
  renderStudentJobs();
  renderMyApplications();
}

function enterDashboard(student) {
  currentStudent = student;
  document.getElementById('studentAuthView').classList.add('hidden');
  document.getElementById('studentDashboard').classList.remove('hidden');
  document.getElementById('studentSessionBar').classList.remove('hidden');
  refreshDashboardData().then(() => {
    populateResumeForm();
  });
}

function showAuthView() {
  currentStudent = null;
  document.getElementById('studentAuthView').classList.remove('hidden');
  document.getElementById('studentDashboard').classList.add('hidden');
  document.getElementById('studentSessionBar').classList.add('hidden');
  document.getElementById('stuLoginEmail').value = '';
  document.getElementById('stuLoginPassword').value = '';
}

function setupEventListeners() {
  const tabLogin = document.getElementById('tabShowLogin');
  const tabReg = document.getElementById('tabShowRegister');
  const loginForm = document.getElementById('studentLoginForm');
  const regForm = document.getElementById('studentRegisterForm');

  tabLogin.addEventListener('click', () => {
    tabLogin.classList.add('active');
    tabReg.classList.remove('active');
    loginForm.classList.remove('hidden');
    regForm.classList.add('hidden');
    showAuthError('');
    showAuthSuccess('');
  });

  tabReg.addEventListener('click', () => {
    tabReg.classList.add('active');
    tabLogin.classList.remove('active');
    regForm.classList.remove('hidden');
    loginForm.classList.add('hidden');
    showAuthError('');
    showAuthSuccess('');
  });

  if (new URLSearchParams(window.location.search).get('register') === '1') {
    tabReg.click();
  }

  document.querySelectorAll('.demo-stu-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('stuLoginEmail').value = btn.dataset.email;
      document.getElementById('stuLoginPassword').value = 'student123';
    });
  });

  window.RitTurnstile?.mountTurnstile('stuLoginTurnstileWidget', 'stuLoginTurnstileStatus');
  window.RitTurnstile?.mountTurnstile('stuRegTurnstileWidget', 'stuRegTurnstileStatus');

  document.getElementById('sendOtpBtn').addEventListener('click', async () => {
    showAuthError('');
    showAuthSuccess('');
    const email = document.getElementById('regEmail').value.trim();
    try {
      const data = await apiFetch('/api/auth/student/request-otp', {
        method: 'POST',
        body: JSON.stringify({ email })
      });
      activeOtpChallenge = data.otpChallenge || '';
      showAuthSuccess(`${data.message} Demo OTP Code: ${data.demoOtp}`);
      document.getElementById('regOtp').value = data.demoOtp;
    } catch (err) {
      showAuthError(err.message);
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthError('');
    showAuthSuccess('');
    try {
      const data = await apiFetch('/api/auth/student/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('stuLoginEmail').value,
          password: document.getElementById('stuLoginPassword').value,
          turnstileToken: window.RitTurnstile?.getTurnstileToken('stuLoginTurnstileWidget') || ''
        })
      });
      enterDashboard(data.student);
    } catch (err) {
      window.RitTurnstile?.resetTurnstile('stuLoginTurnstileWidget');
      showAuthError(err.message);
    }
  });

  regForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthError('');
    showAuthSuccess('');
    try {
      const data = await apiFetch('/api/auth/student/register', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('regName').value,
          rollNumber: document.getElementById('regRoll').value,
          branch: document.getElementById('regBranch').value,
          cgpa: document.getElementById('regCgpa').value,
          backlogs: document.getElementById('regBacklogs').value,
          graduationYear: document.getElementById('regGradYear').value,
          email: document.getElementById('regEmail').value,
          otp: document.getElementById('regOtp').value,
          otpChallenge: activeOtpChallenge,
          password: document.getElementById('regPassword').value,
          turnstileToken: window.RitTurnstile?.getTurnstileToken('stuRegTurnstileWidget') || ''
        })
      });
      enterDashboard(data.student);
      showToast('Verified @rit.edu account created!');
    } catch (err) {
      window.RitTurnstile?.resetTurnstile('stuRegTurnstileWidget');
      showAuthError(err.message);
    }
  });

  // Logout redirects automatically to RIT Home (/)
  document.getElementById('studentLogoutBtn').addEventListener('click', async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/';
  });

  document.getElementById('freshStudentSwitchBtn').addEventListener('click', async () => {
    await apiFetch('/api/auth/student/logout', { method: 'POST' });
    showAuthView();
    showToast('Previous student session cleared.');
  });

  // Template, Color & Summary Polish listeners
  document.querySelectorAll('#templatePickerGrid .template-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedTemplateId = btn.dataset.tpl;
      syncTemplateAndColorControls();
      updateLiveResumePreview();
    });
  });

  document.querySelectorAll('.color-swatch').forEach((sw) => {
    sw.addEventListener('click', () => {
      selectedAccentColor = sw.dataset.color;
      syncTemplateAndColorControls();
      updateLiveResumePreview();
    });
  });

  document.getElementById('customAccentColor').addEventListener('input', (e) => {
    selectedAccentColor = e.target.value;
    syncTemplateAndColorControls();
    updateLiveResumePreview();
  });

  document.getElementById('polishSummaryBtn').addEventListener('click', () => {
    const branch = document.getElementById('rBranch').value || 'CSE';
    const cgpa = Number(document.getElementById('rCgpa').value || 8.0).toFixed(2);
    const skills = document.getElementById('rSkills').value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 4).join(', ');
    document.getElementById('rSummary').value = `Results-driven B.Tech ${branch} undergraduate at RIT (CGPA ${cgpa}) experienced in building scalable systems with ${skills || 'modern engineering technologies'}. Proven track record of delivering low-latency applications and collaborating across agile teams.`;
    updateLiveResumePreview();
    showToast('Crafted high-impact summary!');
  });

  document.querySelectorAll('.portal-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.portal-tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
      document.getElementById(btn.dataset.tab).classList.remove('hidden');
    });
  });

  document.getElementById('jobSearchInput').addEventListener('input', renderStudentJobs);
  document.getElementById('onlyMatchingToggle').addEventListener('change', renderStudentJobs);
  document.getElementById('refreshAppsBtn').addEventListener('click', refreshDashboardData);

  document.getElementById('closeApplyModalBtn').addEventListener('click', closeApplyUploadModal);
  document.getElementById('cancelApplyModalBtn').addEventListener('click', closeApplyUploadModal);
  document.getElementById('applyUploadModal').addEventListener('click', (e) => {
    if (e.target.id === 'applyUploadModal') closeApplyUploadModal();
  });

  document.getElementById('applyResumeFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    const info = document.getElementById('applySelectedFileInfo');
    if (file) {
      const kb = (file.size / 1024).toFixed(1);
      info.textContent = `Selected: ${file.name} (${kb} KB)`;
      if (file.size <= 2.5 * 1024 * 1024 && activeApplyJobId) {
        try {
          const dataUrl = await readFileAsDataUrl(file);
          runLiveResumeAnalyzer(activeApplyJobId, { fileName: file.name, dataUrl });
        } catch {
          // ignore preview parse error
        }
      }
    } else {
      info.textContent = 'No file chosen yet — upload required';
    }
  });

  document.getElementById('applyUploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    showApplyModalError('');
    if (!activeApplyJobId) return;
    const file = document.getElementById('applyResumeFile').files?.[0];
    if (!file) {
      showApplyModalError('Please upload your resume file (.pdf, .doc, or .docx) to submit.');
      return;
    }
    if (file.size > 2.5 * 1024 * 1024) {
      showApplyModalError('File exceeds 2.5 MB limit. Please upload a smaller PDF/DOCX.');
      return;
    }

    const submitBtn = document.getElementById('confirmApplySubmitBtn');
    submitBtn.disabled = true;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await apiFetch('/api/student/apply', {
        method: 'POST',
        body: JSON.stringify({
          jobId: activeApplyJobId,
          coverNote: document.getElementById('applyCoverNote').value.trim(),
          uploadedResume: {
            fileName: file.name,
            mimeType: file.type || 'application/pdf',
            sizeBytes: file.size,
            dataUrl
          }
        })
      });
      closeApplyUploadModal();
      showToast(res.updated ? 'New resume uploaded & application updated!' : 'Resume uploaded & submitted for RIT Admin inspection!');
      await refreshDashboardData();
    } catch (err) {
      showApplyModalError(err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });

  const resumeInputs = ['rName', 'rRoll', 'rBranch', 'rCgpa', 'rBacklogs', 'rGradYear', 'rHeadline', 'rPhone', 'rLocation', 'rGithub', 'rLinkedin', 'rSummary', 'rSkills', 'rCerts', 'rAchievements'];
  resumeInputs.forEach((id) => {
    document.getElementById(id).addEventListener('input', updateLiveResumePreview);
  });

  document.getElementById('addProjectBtn').addEventListener('click', () => {
    draftProjects.push({ title: '', tech: '', description: '' });
    renderProjectsInputs();
  });

  document.getElementById('addExpBtn').addEventListener('click', () => {
    draftExperience.push({ role: '', company: '', duration: '', highlights: '' });
    renderExperienceInputs();
  });

  document.getElementById('resumeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = getDraftResumePayload();
      const data = await apiFetch('/api/student/resume', {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      currentStudent = data.student;
      renderStudentHeader();
      renderStudentJobs();
      updateLiveResumePreview();
      showToast('Resume profile saved! Export as PDF anytime.');
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('printResumeBtn').addEventListener('click', () => window.print());
  document.getElementById('printResumeBtnTop').addEventListener('click', () => window.print());
}

async function initStudentPortal() {
  setupEventListeners();
  const params = new URLSearchParams(window.location.search);
  if (params.get('fresh') === '1') {
    try {
      await fetch('/api/auth/student/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    params.delete('fresh');
    const cleanQuery = params.toString();
    window.history.replaceState({}, '', `/student${cleanQuery ? '?' + cleanQuery : ''}`);
    showAuthView();
    return;
  }

  try {
    const sess = await apiFetch('/api/auth/student/session');
    if (sess.authenticated && sess.student) {
      enterDashboard(sess.student);
    } else {
      showAuthView();
    }
  } catch {
    showAuthView();
  }
}

document.addEventListener('DOMContentLoaded', initStudentPortal);
