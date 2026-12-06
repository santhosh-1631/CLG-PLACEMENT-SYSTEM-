const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createServer, DEFAULT_ADMIN_SECRET } = require('../server');
const vercelHandler = require('../api/index');

const DB_PATH = path.join(__dirname, '..', 'data', 'db.json');

function extractCookie(setCookieHeaders, cookieName) {
  const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders].filter(Boolean);
  for (const raw of list) {
    if (raw.startsWith(`${cookieName}=`) && !raw.startsWith(`${cookieName}=;`)) {
      return raw.split(';')[0];
    }
  }
  return null;
}

async function run() {
  const hadDb = fs.existsSync(DB_PATH);
  const backupDb = hadDb ? fs.readFileSync(DB_PATH, 'utf8') : null;

  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Homepage header must not show Student Portal / Admin Portal links + Turnstile config
    const homeHtml = await (await fetch(`${baseUrl}/`)).text();
    assert(homeHtml.includes('RIT PLACEMENT PORTAL'));
    assert(homeHtml.includes('LIVE FEED'));
    assert(homeHtml.includes('turnstile.js'));
    assert(!homeHtml.includes('Student Portal</a>'));
    assert(!homeHtml.includes('Admin Portal</a>'));

    assert.strictEqual(typeof vercelHandler, 'function');
    const tsCfg = await (await fetch(`${baseUrl}/api/auth/turnstile-config`)).json();
    assert(tsCfg.siteKey);

    const stuJs = await (await fetch(`${baseUrl}/js/student.js`)).text();
    const admJs = await (await fetch(`${baseUrl}/js/admin.js`)).text();
    assert(stuJs.includes("window.location.href = '/'"));
    assert(admJs.includes("window.location.href = '/'"));

    // 2. Jobs include company-college relationship records
    const { jobs } = await (await fetch(`${baseUrl}/api/jobs`)).json();
    assert(jobs.length >= 4);
    const nvidiaJob = jobs.find((j) => j.id === 'job-1');
    assert(nvidiaJob.companyRelationship);
    assert.strictEqual(nvidiaJob.companyRelationship.highestSalaryPick, 48.5);
    assert.strictEqual(nvidiaJob.companyRelationship.averageLpaWithCollege, 34.2);
    assert.strictEqual(nvidiaJob.companyRelationship.recruitingPercentage, 16.5);
    assert(Array.isArray(nvidiaJob.companyRelationship.pastYearsRecords) && nvidiaJob.companyRelationship.pastYearsRecords.length >= 3);

    // 3. @rit.edu Domain & OTP Verification Flow
    const badDomainOtp = await fetch(`${baseUrl}/api/auth/student/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'outsider@gmail.com' })
    });
    assert.strictEqual(badDomainOtp.status, 400);

    const goodOtpRes = await fetch(`${baseUrl}/api/auth/student/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'meera.iyer@rit.edu' })
    });
    assert.strictEqual(goodOtpRes.status, 200);
    const { demoOtp, otpChallenge } = await goodOtpRes.json();
    assert.strictEqual(demoOtp.length, 6);
    assert(otpChallenge);

    const regRes = await fetch(`${baseUrl}/api/auth/student/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Meera Iyer',
        rollNumber: 'RIT22CSE088',
        branch: 'CSE',
        cgpa: 8.75,
        backlogs: 0,
        graduationYear: 2026,
        email: 'meera.iyer@rit.edu',
        otp: demoOtp,
        otpChallenge,
        password: 'password123'
      })
    });
    assert.strictEqual(regRes.status, 201);
    const stuCookie = extractCookie(regRes.headers.getSetCookie(), 'student_sid');
    assert(stuCookie);

    // 4. Unified login for Staff vs Admin + RBAC Granularity
    const staffLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@rit.edu', password: 'staff123', adminSecret: DEFAULT_ADMIN_SECRET })
    });
    assert.strictEqual(staffLogin.status, 200);
    const staffJson = await staffLogin.json();
    assert.strictEqual(staffJson.redirectTo, '/admin');
    const staffCookie = extractCookie(staffLogin.headers.getSetCookie(), 'admin_sid');

    // Staff cannot access full-admin /api/admin/staff or delete jobs (403)
    const staffForbidden1 = await fetch(`${baseUrl}/api/admin/staff`, { headers: { Cookie: staffCookie } });
    assert.strictEqual(staffForbidden1.status, 403);
    const staffForbidden2 = await fetch(`${baseUrl}/api/admin/jobs/job-1`, { method: 'DELETE', headers: { Cookie: staffCookie } });
    assert.strictEqual(staffForbidden2.status, 403);

    // Full Admin login succeeds for /api/admin/staff
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@rit.edu', password: 'admin123', adminSecret: DEFAULT_ADMIN_SECRET })
    });
    assert.strictEqual(adminLogin.status, 200);
    const adminCookie = extractCookie(adminLogin.headers.getSetCookie(), 'admin_sid');
    const adminStaffRes = await fetch(`${baseUrl}/api/admin/staff`, { headers: { Cookie: adminCookie } });
    assert.strictEqual(adminStaffRes.status, 200);

    // 5. Colored Resume Template Persistence + Smart Resume Analyzer + Mandatory Upload Apply
    const saveTplRes = await fetch(`${baseUrl}/api/student/resume`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: stuCookie },
      body: JSON.stringify({
        resume: {
          templateId: 'creative',
          accentColor: '#9f1239',
          skills: ['Python', 'PyTorch', 'CUDA']
        }
      })
    });
    assert.strictEqual(saveTplRes.status, 200);
    const savedStu = await saveTplRes.json();
    assert.strictEqual(savedStu.student.resume.templateId, 'creative');
    assert.strictEqual(savedStu.student.resume.accentColor, '#9f1239');

    const analyzeRes = await fetch(`${baseUrl}/api/student/analyze-resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: stuCookie },
      body: JSON.stringify({ jobId: 'job-1' })
    });
    assert.strictEqual(analyzeRes.status, 200);
    const { analysis } = await analyzeRes.json();
    assert(typeof analysis.overallScore === 'number' && Array.isArray(analysis.tips));

    const samplePdfB64 = Buffer.from('%PDF-1.4\nPython PyTorch CUDA\n%%EOF', 'utf8').toString('base64');
    const applyRes = await fetch(`${baseUrl}/api/student/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: stuCookie },
      body: JSON.stringify({
        jobId: 'job-1',
        coverNote: 'Applying with CUDA & PyTorch experience.',
        uploadedResume: {
          fileName: 'Meera_NVIDIA_Resume.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 600,
          dataUrl: `data:application/pdf;base64,${samplePdfB64}`
        }
      })
    });
    assert.strictEqual(applyRes.status, 201);
    const { application: newApp } = await applyRes.json();

    // 6. Staff marks CSE student Eligible, Admin creates slot, Student books slot, Admin advances pipeline
    const eligRes = await fetch(`${baseUrl}/api/admin/applications/${newApp.id}/eligibility`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ eligibility: 'Eligible', adminRemark: 'Verified CSE profile and CUDA skills.' })
    });
    assert.strictEqual(eligRes.status, 200);

    const slotRes = await fetch(`${baseUrl}/api/admin/slots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        jobId: 'job-1',
        date: '2026-12-30',
        timeSlot: '04:00 PM - 04:45 PM',
        venue: 'RIT Room 302',
        capacity: 2
      })
    });
    assert.strictEqual(slotRes.status, 201);
    const { slot: createdSlot } = await slotRes.json();

    const bookRes = await fetch(`${baseUrl}/api/student/book-slot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: stuCookie },
      body: JSON.stringify({ applicationId: newApp.id, slotId: createdSlot.id })
    });
    assert.strictEqual(bookRes.status, 200);

    const pipeRes = await fetch(`${baseUrl}/api/admin/applications/${newApp.id}/pipeline`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ pipelineStage: 'Offer Issued', offerLpa: 38.0 })
    });
    assert.strictEqual(pipeRes.status, 200);

    // 7. Audit Logs & CSV Export
    const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs`, { headers: { Cookie: adminCookie } });
    assert.strictEqual(auditRes.status, 200);
    const { auditLogs } = await auditRes.json();
    assert(auditLogs.some((l) => l.action === 'OTP_VERIFIED_REGISTER'));
    assert(auditLogs.some((l) => l.action === 'INTERVIEW_SLOT_BOOKED'));
    assert(auditLogs.some((l) => l.action === 'PIPELINE_UPDATED'));

    const csvRes = await fetch(`${baseUrl}/api/admin/reports/export?type=shortlist`, { headers: { Cookie: adminCookie } });
    assert.strictEqual(csvRes.status, 200);
    assert(csvRes.headers.get('content-type').includes('text/csv'));
    const csvText = await csvRes.text();
    assert(csvText.includes('Meera Iyer') && csvText.includes('Offer Issued'));

    console.log('ALL ENTERPRISE RIT SMOKE TESTS PASSED');
  } finally {
    server.closeAllConnections?.();
    server.close();
    if (hadDb && backupDb !== null) {
      fs.writeFileSync(DB_PATH, backupDb, 'utf8');
    } else if (fs.existsSync(DB_PATH)) {
      fs.unlinkSync(DB_PATH);
    }
  }
}

run().catch((err) => {
  console.error('SMOKE TEST FAILED:', err);
  process.exit(1);
});
