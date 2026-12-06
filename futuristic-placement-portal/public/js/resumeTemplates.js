(function () {
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function computeResumeStrength(p) {
    const r = p.resume || p;
    let score = 15; // base academic details
    const tips = [];

    if (r.headline && r.headline.length >= 8) score += 10;
    else tips.push('Add a clear target role headline.');

    if (r.summary && r.summary.length >= 40) score += 15;
    else tips.push('Write a concise 2-3 sentence summary with measurable strengths.');

    const skillsCount = (r.skills || []).length;
    if (skillsCount >= 6) score += 20;
    else if (skillsCount >= 3) {
      score += 12;
      tips.push('Add at least 6 relevant technical skills.');
    } else {
      tips.push('List key programming languages, frameworks, and tools.');
    }

    const projCount = (r.projects || []).length;
    if (projCount >= 2) score += 20;
    else if (projCount === 1) {
      score += 12;
      tips.push('Add a second engineering project with tech stack & metrics.');
    } else {
      tips.push('Add at least 1-2 hands-on technical projects.');
    }

    if ((r.experience || []).length >= 1) score += 10;
    else tips.push('Include internship, research, or hackathon experience if available.');

    if (r.github || r.linkedin) score += 10;
    else tips.push('Add GitHub and LinkedIn profile links.');

    return {
      score: Math.min(100, score),
      tips
    };
  }

  function renderStyledResumeHtml(data) {
    const r = data.resume || data;
    const tpl = r.templateId || 'sidebar';
    const accent = /^#[0-9a-fA-F]{6}$/.test(String(r.accentColor || '')) ? r.accentColor : '#1d4ed8';

    const skillsHtml = (r.skills || []).length
      ? (r.skills || []).map((s) => `<span class="resume-pill">${esc(s)}</span>`).join('')
      : '<span style="font-size:0.8rem; opacity:0.7;">Add your technical skills</span>';

    const expHtml = (r.experience || []).length
      ? (r.experience || [])
          .map(
            (ex) => `
            <div class="${tpl === 'creative' ? 'tpl-timeline-item' : ''}" style="margin-bottom:9px;">
              <div style="display:flex; justify-content:space-between; font-size:0.87rem; gap:8px;">
                <strong>${esc(ex.role)} — ${esc(ex.company)}</strong>
                <span style="color:#64748b; font-size:0.79rem; white-space:nowrap;">${esc(ex.duration)}</span>
              </div>
              <div style="font-size:0.82rem; color:#334155;">${esc(ex.highlights)}</div>
            </div>`
          )
          .join('')
      : '';

    const projHtml = (r.projects || []).length
      ? (r.projects || [])
          .map(
            (pr) => `
            <div class="${tpl === 'creative' ? 'tpl-timeline-item' : ''}" style="margin-bottom:9px;">
              <div style="font-size:0.87rem;">
                <strong>${esc(pr.title)}</strong>
                <span style="color:${esc(accent)}; font-size:0.79rem; font-weight:600;">[${esc(pr.tech)}]</span>
              </div>
              <div style="font-size:0.82rem; color:#334155;">${esc(pr.description)}</div>
            </div>`
          )
          .join('')
      : '';

    const certsAch = [...(r.certifications || []), ...(r.achievements || [])];
    const certsHtml = certsAch.length
      ? `<ul style="margin:4px 0 0 18px; padding:0; font-size:0.82rem;">${certsAch.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`
      : '';

    const contactLine = `
      <span><strong>RIT Roll:</strong> ${esc(data.rollNumber)}</span>
      <span><strong>Branch:</strong> B.Tech ${esc(data.branch)} (${esc(data.graduationYear)})</span>
      <span><strong>CGPA:</strong> ${Number(data.cgpa || 0).toFixed(2)}</span>
      <span><strong>Backlogs:</strong> ${data.backlogs ?? 0}</span>
      <span>${esc(data.email || '')}</span>
      ${r.phone ? `<span>${esc(r.phone)}</span>` : ''}
      ${r.location ? `<span>${esc(r.location)}</span>` : ''}
      ${r.github ? `<span>${esc(r.github)}</span>` : ''}
      ${r.linkedin ? `<span>${esc(r.linkedin)}</span>` : ''}
    `;

    if (tpl === 'sidebar') {
      return `
        <div class="tpl-sidebar-layout" style="--tpl-accent:${esc(accent)};">
          <aside class="tpl-sidebar-left">
            <h2 style="color:#ffffff; margin:0; font-size:1.3rem;">${esc(data.name || 'Your Name')}</h2>
            <div style="color:rgba(255,255,255,0.9); font-size:0.84rem; font-weight:600; margin-top:3px;">${esc(r.headline || 'RIT Candidate')}</div>
            <div style="margin-top:10px; font-size:0.76rem; color:rgba(255,255,255,0.88); display:flex; flex-direction:column; gap:3px;">
              <span>Roll: ${esc(data.rollNumber)}</span>
              <span>B.Tech ${esc(data.branch)} (${esc(data.graduationYear)})</span>
              <span>CGPA: ${Number(data.cgpa || 0).toFixed(2)} | Backlogs: ${data.backlogs ?? 0}</span>
              <span>${esc(data.email || '')}</span>
              ${r.phone ? `<span>${esc(r.phone)}</span>` : ''}
              ${r.location ? `<span>${esc(r.location)}</span>` : ''}
              ${r.github ? `<span>${esc(r.github)}</span>` : ''}
              ${r.linkedin ? `<span>${esc(r.linkedin)}</span>` : ''}
            </div>
            <div class="resume-section-title">Skills</div>
            <div>${skillsHtml}</div>
            ${certsAch.length ? `<div class="resume-section-title">Credentials</div><div style="color:rgba(255,255,255,0.92);">${certsHtml}</div>` : ''}
          </aside>
          <div>
            ${r.summary ? `<div class="resume-section-title" style="margin-top:0; border-bottom-color:${esc(accent)}; color:${esc(accent)};">Profile Summary</div><p style="font-size:0.85rem; margin:0 0 10px; color:#334155;">${esc(r.summary)}</p>` : ''}
            ${expHtml ? `<div class="resume-section-title" style="border-bottom-color:${esc(accent)}; color:${esc(accent)};">Experience</div>${expHtml}` : ''}
            ${projHtml ? `<div class="resume-section-title" style="border-bottom-color:${esc(accent)}; color:${esc(accent)};">Key Projects</div>${projHtml}` : ''}
          </div>
        </div>
      `;
    }

    if (tpl === 'classic') {
      return `
        <div style="--tpl-accent:${esc(accent)};">
          <div class="tpl-classic-banner">
            <h2>${esc(data.name || 'Your Name')}</h2>
            <div class="resume-sheet-sub">${esc(r.headline || 'RIT Engineering Candidate')}</div>
            <div class="resume-sheet-contact">${contactLine}</div>
          </div>
          ${r.summary ? `<div class="resume-section-title" style="color:${esc(accent)}; border-bottom-color:${esc(accent)};">Profile Summary</div><p style="font-size:0.86rem; margin:0 0 8px; color:#334155;">${esc(r.summary)}</p>` : ''}
          <div class="resume-section-title" style="color:${esc(accent)}; border-bottom-color:${esc(accent)};">Technical Skills</div>
          <div>${skillsHtml}</div>
          ${expHtml ? `<div class="resume-section-title" style="color:${esc(accent)}; border-bottom-color:${esc(accent)};">Experience</div>${expHtml}` : ''}
          ${projHtml ? `<div class="resume-section-title" style="color:${esc(accent)}; border-bottom-color:${esc(accent)};">Key Projects</div>${projHtml}` : ''}
          ${certsHtml ? `<div class="resume-section-title" style="color:${esc(accent)}; border-bottom-color:${esc(accent)};">Certifications &amp; Achievements</div>${certsHtml}` : ''}
        </div>
      `;
    }

    if (tpl === 'creative') {
      return `
        <div class="tpl-creative-top" style="--tpl-accent:${esc(accent)};">
          <h2 style="color:${esc(accent)};">${esc(data.name || 'Your Name')}</h2>
          <div class="resume-sheet-sub" style="color:#0f172a;">${esc(r.headline || 'RIT Engineering Candidate')}</div>
          <div class="resume-sheet-contact">${contactLine}</div>
          ${r.summary ? `<div class="resume-section-title" style="color:${esc(accent)};">About &amp; Impact</div><p style="font-size:0.86rem; margin:0 0 8px; color:#334155;">${esc(r.summary)}</p>` : ''}
          <div class="resume-section-title" style="color:${esc(accent)};">Core Competencies</div>
          <div>${skillsHtml}</div>
          ${expHtml ? `<div class="resume-section-title" style="color:${esc(accent)};">Experience Timeline</div>${expHtml}` : ''}
          ${projHtml ? `<div class="resume-section-title" style="color:${esc(accent)};">Featured Projects</div>${projHtml}` : ''}
          ${certsHtml ? `<div class="resume-section-title" style="color:${esc(accent)};">Certifications &amp; Awards</div>${certsHtml}` : ''}
        </div>
      `;
    }

    // minimal
    return `
      <div style="--tpl-accent:${esc(accent)};">
        <div class="tpl-minimal-top">
          <h2>${esc(data.name || 'Your Name')}</h2>
          <div class="resume-sheet-sub" style="color:${esc(accent)};">${esc(r.headline || 'RIT Engineering Candidate')}</div>
        </div>
        <div class="resume-sheet-contact">${contactLine}</div>
        ${r.summary ? `<div class="resume-section-title">Summary</div><p style="font-size:0.86rem; margin:0 0 8px; color:#334155;">${esc(r.summary)}</p>` : ''}
        <div class="resume-section-title">Technical Stack</div>
        <div>${skillsHtml}</div>
        ${expHtml ? `<div class="resume-section-title">Experience</div>${expHtml}` : ''}
        ${projHtml ? `<div class="resume-section-title">Projects</div>${projHtml}` : ''}
        ${certsHtml ? `<div class="resume-section-title">Certifications &amp; Achievements</div>${certsHtml}` : ''}
      </div>
    `;
  }

  window.RitResumeTemplates = {
    computeResumeStrength,
    renderStyledResumeHtml
  };
})();
