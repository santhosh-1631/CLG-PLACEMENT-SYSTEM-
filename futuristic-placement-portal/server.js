const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL ? '/tmp' : path.join(__dirname, 'data');
const DB_PATH = IS_VERCEL ? '/tmp/rit-placement-db.json' : path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const SESSION_SECRET = process.env.SESSION_SECRET || 'rit-placement-nexus-secret-2026';
const DEFAULT_ADMIN_SECRET = process.env.ADMIN_SECRET || 'RIT-ADMIN-2026';
const TURNSTILE_SITE_KEY = process.env.TURNSTILE_SITE_KEY || '1x00000000000000000000AA';
const TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY || '';
const ADMIN_COOKIE = 'admin_sid';
const STUDENT_COOKIE = 'student_sid';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

const PIPELINE_STAGES = [
  'Application Review',
  'Online Assessment',
  'Technical Interview',
  'HR Round',
  'Offer Issued',
  'Closed / Not Selected'
];

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signPayload(payloadObj) {
  const json = JSON.stringify(payloadObj);
  const b64 = Buffer.from(json, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(b64).digest('base64url');
  return `${b64}.${sig}`;
}

function verifySignedPayload(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const idx = token.lastIndexOf('.');
  const b64 = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(b64).digest('base64url');
  if (sig.length !== expected.length) return null;
  const ok = crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8'));
  if (!ok) return null;
  try {
    return JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

async function verifyTurnstileToken(cfToken, remoteIp) {
  // If no live Cloudflare secret key is configured, allow local/demo mode unless strict mode is enabled
  if (!TURNSTILE_SECRET_KEY) {
    if (process.env.TURNSTILE_REQUIRE_LIVE === 'true') {
      return { ok: false, error: 'TURNSTILE_SECRET_KEY is not configured on the server.' };
    }
    return { ok: true, mode: 'demo' };
  }

  if (!cfToken) {
    return { ok: false, error: 'Please complete the Cloudflare human verification check.' };
  }

  try {
    const form = new URLSearchParams();
    form.set('secret', TURNSTILE_SECRET_KEY);
    form.set('response', String(cfToken));
    if (remoteIp) form.set('remoteip', remoteIp);

    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString()
    });
    const data = await resp.json();
    if (!data.success) {
      return { ok: false, error: 'Cloudflare Turnstile human verification failed. Please retry.' };
    }
    return { ok: true, mode: 'live' };
  } catch {
    return { ok: false, error: 'Unable to reach Cloudflare Turnstile verification service.' };
  }
}

function createSamplePdfDataUrl(studentName, rollNumber, branch, cgpa, skills = []) {
  const escapePdfText = (t) => String(t).replace(/[()\\]/g, '\\$&');
  const lines = [
    'RIT CAMPUS PLACEMENT RESUME',
    `Candidate: ${studentName} (${rollNumber})`,
    `Department: B.Tech ${branch}  |  CGPA: ${cgpa}`,
    `Core Skills: ${skills.join(', ') || 'Software Engineering, Problem Solving'}`,
    'Verified for RIT Training & Placement Cell Inspection'
  ];
  const streamContent = [
    'BT',
    '/F1 14 Tf',
    '50 740 Td',
    `(${escapePdfText(lines[0])}) Tj`,
    '/F1 11 Tf',
    '0 -28 Td',
    `(${escapePdfText(lines[1])}) Tj`,
    '0 -20 Td',
    `(${escapePdfText(lines[2])}) Tj`,
    '0 -20 Td',
    `(${escapePdfText(lines[3])}) Tj`,
    '0 -20 Td',
    `(${escapePdfText(lines[4])}) Tj`,
    'ET'
  ].join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return `data:application/pdf;base64,${Buffer.from(pdf, 'utf8').toString('base64')}`;
}

function createInitialDb() {
  const now = new Date().toISOString();
  return {
    settings: {
      adminSecret: DEFAULT_ADMIN_SECRET,
      allowedStudentDomain: 'rit.edu'
    },
    collegeStats: {
      academicYear: '2025-2026',
      collegeName: 'RIT',
      collegeFullName: 'RIT — Training & Placement Cell',
      placementPercentage: 94.8,
      highestLpa: 48.5,
      highestPackageCompany: 'NVIDIA Quantum Systems',
      averageLpa: 12.6,
      medianLpa: 10.4,
      totalStudentsPlaced: 318,
      totalEligibleStudents: 335,
      totalOffers: 386,
      companiesVisited: 74,
      branchStats: [
        { branch: 'CSE', placedPct: 98.2, avgLpa: 15.8, highestLpa: 48.5 },
        { branch: 'AI & DS', placedPct: 96.5, avgLpa: 14.9, highestLpa: 42.0 },
        { branch: 'IT', placedPct: 95.4, avgLpa: 13.4, highestLpa: 36.0 },
        { branch: 'ECE', placedPct: 91.0, avgLpa: 10.8, highestLpa: 28.5 },
        { branch: 'MECH', placedPct: 86.2, avgLpa: 8.4, highestLpa: 18.0 }
      ],
      yearlyTrend: [
        { year: '2022', placedPct: 86.4, avgLpa: 8.2, highestLpa: 29.0 },
        { year: '2023', placedPct: 89.5, avgLpa: 9.7, highestLpa: 36.5 },
        { year: '2024', placedPct: 92.1, avgLpa: 11.1, highestLpa: 41.0 },
        { year: '2025', placedPct: 94.8, avgLpa: 12.6, highestLpa: 48.5 }
      ],
      topRecruiters: [
        'NVIDIA', 'Google', 'Microsoft', 'Atlassian', 'Qualcomm',
        'Amazon', 'Adobe', 'Databricks', 'Goldman Sachs', 'Flipkart'
      ]
    },
    admins: [
      {
        id: 'adm-1',
        role: 'admin',
        department: 'ALL',
        name: 'Dr. Elena Vance',
        title: 'Director of Placements & Corporate Relations — RIT',
        email: 'admin@rit.edu',
        passwordHash: hashPassword('admin123'),
        createdAt: now
      },
      {
        id: 'adm-2',
        role: 'staff',
        department: 'CSE',
        name: 'Prof. Vikram Menon',
        title: 'CSE Placement Staff Coordinator — RIT',
        email: 'staff@rit.edu',
        passwordHash: hashPassword('staff123'),
        createdAt: now
      }
    ],
    students: [
      {
        id: 'stu-1',
        name: 'Aarav Sharma',
        email: 'aarav.sharma@rit.edu',
        passwordHash: hashPassword('student123'),
        rollNumber: 'RIT22CSE014',
        branch: 'CSE',
        graduationYear: 2026,
        cgpa: 8.92,
        backlogs: 0,
        verifiedEmail: true,
        createdAt: now,
        resume: {
          templateId: 'sidebar',
          accentColor: '#1d4ed8',
          headline: 'Full-Stack & Distributed Systems Engineer',
          phone: '+91 98765 43210',
          location: 'Bengaluru, India',
          linkedin: 'linkedin.com/in/aarav-sharma-rit',
          github: 'github.com/aaravsharma-dev',
          summary: 'Final-year B.Tech CSE student at RIT specializing in cloud-native microservices, React/TypeScript interfaces, and low-latency Go/Node.js backends.',
          skills: ['TypeScript', 'Node.js', 'React', 'PostgreSQL', 'Docker', 'Kubernetes', 'System Design', 'DSA'],
          projects: [
            {
              title: 'HyperScale Telemetry Mesh',
              tech: 'Go, Kafka, TimescaleDB, React',
              description: 'Built an edge telemetry ingestion pipeline handling 45k events/sec with real-time anomaly visualization.'
            },
            {
              title: 'ZeroTrust Campus Auth',
              tech: 'Node.js, WebAuthn, Redis',
              description: 'Implemented passwordless FIDO2 authentication microservice with sub-15ms token verification.'
            }
          ],
          experience: [
            {
              role: 'Software Engineering Intern',
              company: 'CloudPulse Labs',
              duration: 'May 2025 - Jul 2025',
              highlights: 'Reduced API p99 latency by 34% via Redis read-through caching and query indexing.'
            }
          ],
          certifications: ['AWS Certified Developer - Associate', 'CKAD (Kubernetes)'],
          achievements: ['ICPC Asia West Regionalist 2025', 'Winner - Smart India Hackathon 2024'],
          updatedAt: now
        }
      },
      {
        id: 'stu-2',
        name: 'Diya Nair',
        email: 'diya.nair@rit.edu',
        passwordHash: hashPassword('student123'),
        rollNumber: 'RIT22AIDS007',
        branch: 'AI & DS',
        graduationYear: 2026,
        cgpa: 9.18,
        backlogs: 0,
        verifiedEmail: true,
        createdAt: now,
        resume: {
          templateId: 'creative',
          accentColor: '#0f766e',
          headline: 'Applied ML & LLM Systems Researcher',
          phone: '+91 98201 11420',
          location: 'Hyderabad, India',
          linkedin: 'linkedin.com/in/diya-nair-ml',
          github: 'github.com/diyanair-ai',
          summary: 'AI & Data Science undergraduate at RIT focused on multimodal transformers, CUDA kernel optimization, and production RAG pipelines.',
          skills: ['Python', 'PyTorch', 'CUDA', 'Transformers', 'LangGraph', 'FastAPI', 'SQL', 'MLOps'],
          projects: [
            {
              title: 'MedVision Multimodal Triage',
              tech: 'PyTorch, ViT, FastAPI, ONNX',
              description: 'Quantized vision-language diagnostic assistant achieving 93.4% F1 score at 28ms GPU inference latency.'
            }
          ],
          experience: [
            {
              role: 'AI Research Intern',
              company: 'DeepCore Robotics',
              duration: 'May 2025 - Aug 2025',
              highlights: 'Fine-tuned domain-specific retrieval embeddings, lifting top-5 recall by 19%.'
            }
          ],
          certifications: ['NVIDIA Deep Learning Institute Certified', 'TensorFlow Developer Certificate'],
          achievements: ['Published Co-Author at IEEE ICDM Workshop 2025', 'RIT Dean Merit Scholar (Top 2%)'],
          updatedAt: now
        }
      },
      {
        id: 'stu-3',
        name: 'Rohan Kulkarni',
        email: 'rohan.kulkarni@rit.edu',
        passwordHash: hashPassword('student123'),
        rollNumber: 'RIT22ECE042',
        branch: 'ECE',
        graduationYear: 2026,
        cgpa: 7.15,
        backlogs: 1,
        verifiedEmail: true,
        createdAt: now,
        resume: {
          templateId: 'classic',
          accentColor: '#0f172a',
          headline: 'Embedded Systems & VLSI Verification Enthusiast',
          phone: '+91 97412 88901',
          location: 'Pune, India',
          linkedin: 'linkedin.com/in/rohan-kulkarni-ece',
          github: 'github.com/rohank-vlsi',
          summary: 'Electronics & Communication student at RIT experienced in SystemVerilog, RTOS firmware, and edge IoT sensor networks.',
          skills: ['C', 'C++', 'SystemVerilog', 'Embedded Linux', 'ARM Cortex-M', 'Python'],
          projects: [
            {
              title: 'Autonomous Drone Telemetry Node',
              tech: 'STM32, FreeRTOS, LoRa',
              description: 'Designed low-power flight telemetry transceiver with 3.2km line-of-sight range.'
            }
          ],
          experience: [],
          certifications: ['ARM Accredited Engineer'],
          achievements: ['Finalist - National Robotics Challenge 2025'],
          updatedAt: now
        }
      }
    ],
    jobs: [
      {
        id: 'job-1',
        company: 'NVIDIA Quantum Systems',
        title: 'AI Systems & Inference Engineer',
        packageLpa: 38.0,
        qualification: 'B.Tech CSE / AI & DS / IT',
        allowedBranches: ['CSE', 'AI & DS', 'IT'],
        minCgpa: 8.5,
        maxBacklogs: 0,
        slots: 6,
        location: 'Bengaluru (Hybrid)',
        deadline: '2026-12-28',
        requirements: ['Python', 'PyTorch', 'CUDA', 'C++', 'Distributed ML', 'DSA'],
        description: 'Build next-generation GPU-accelerated inference compilers and low-latency neural execution runtimes.',
        status: 'Open',
        companyRelationship: {
          partnerSince: 2020,
          highestSalaryPick: 48.5,
          averageLpaWithCollege: 34.2,
          recruitingPercentage: 16.5,
          recommendation: 'Flagship Deep-Tech Partner at RIT. Prioritize highlighting GPU/CUDA benchmarks, C++ memory efficiency, and published ML inference projects on your resume.',
          pastYearsRecords: [
            { year: 2023, hired: 4, highestLpa: 36.5, avgLpa: 29.0 },
            { year: 2024, hired: 5, highestLpa: 41.0, avgLpa: 31.8 },
            { year: 2025, hired: 6, highestLpa: 48.5, avgLpa: 34.2 }
          ]
        },
        createdAt: now
      },
      {
        id: 'job-2',
        company: 'Atlassian Cloud',
        title: 'Software Development Engineer - I',
        packageLpa: 26.5,
        qualification: 'B.Tech CSE / IT / AI & DS / ECE',
        allowedBranches: ['CSE', 'IT', 'AI & DS', 'ECE'],
        minCgpa: 7.8,
        maxBacklogs: 0,
        slots: 12,
        location: 'Bengaluru',
        deadline: '2026-12-24',
        requirements: ['TypeScript', 'Node.js', 'React', 'System Design', 'PostgreSQL', 'DSA'],
        description: 'Architect scalable cloud collaboration microservices serving millions of global engineering teams.',
        status: 'Open',
        companyRelationship: {
          partnerSince: 2019,
          highestSalaryPick: 34.0,
          averageLpaWithCollege: 24.8,
          recruitingPercentage: 22.4,
          recommendation: 'High-conversion partner for RIT CSE & IT cohorts. Emphasize clean code modularity, concurrency, API latency metrics, and production React/Node projects.',
          pastYearsRecords: [
            { year: 2023, hired: 8, highestLpa: 28.0, avgLpa: 21.5 },
            { year: 2024, hired: 10, highestLpa: 31.0, avgLpa: 23.4 },
            { year: 2025, hired: 11, highestLpa: 34.0, avgLpa: 24.8 }
          ]
        },
        createdAt: now
      },
      {
        id: 'job-3',
        company: 'Qualcomm Silicon Labs',
        title: 'Embedded & SoC Firmware Engineer',
        packageLpa: 19.2,
        qualification: 'B.Tech ECE / CSE',
        allowedBranches: ['ECE', 'CSE'],
        minCgpa: 7.5,
        maxBacklogs: 0,
        slots: 10,
        location: 'Hyderabad',
        deadline: '2027-01-05',
        requirements: ['C', 'C++', 'Embedded Linux', 'RTOS', 'ARM Architecture'],
        description: 'Develop real-time power-aware firmware and hardware bring-up drivers for next-gen Snapdragon SoCs.',
        status: 'Open',
        companyRelationship: {
          partnerSince: 2018,
          highestSalaryPick: 28.5,
          averageLpaWithCollege: 17.6,
          recruitingPercentage: 25.0,
          recommendation: 'Core Semiconductor Anchor Recruiter at RIT. Prepare pointers, bit manipulation, OS interrupts, RTOS scheduling, and microcontroller project walk-throughs.',
          pastYearsRecords: [
            { year: 2023, hired: 9, highestLpa: 22.0, avgLpa: 15.8 },
            { year: 2024, hired: 11, highestLpa: 25.0, avgLpa: 16.9 },
            { year: 2025, hired: 12, highestLpa: 28.5, avgLpa: 17.6 }
          ]
        },
        createdAt: now
      },
      {
        id: 'job-4',
        company: 'Databricks Core',
        title: 'Data Platform Engineer',
        packageLpa: 29.0,
        qualification: 'B.Tech CSE / AI & DS / IT',
        allowedBranches: ['CSE', 'AI & DS', 'IT'],
        minCgpa: 8.0,
        maxBacklogs: 0,
        slots: 8,
        location: 'Bengaluru',
        deadline: '2027-01-12',
        requirements: ['Scala', 'Python', 'Spark', 'Distributed Systems', 'SQL', 'Kubernetes'],
        description: 'Optimize petabyte-scale lakehouse query engines and cloud orchestration control planes.',
        status: 'Open',
        companyRelationship: {
          partnerSince: 2022,
          highestSalaryPick: 36.0,
          averageLpaWithCollege: 27.5,
          recruitingPercentage: 14.2,
          recommendation: 'Selective Cloud Data Partner. Strong SQL query optimization, distributed consensus, and containerized data pipelines significantly lift interview pass rates.',
          pastYearsRecords: [
            { year: 2023, hired: 3, highestLpa: 30.0, avgLpa: 25.0 },
            { year: 2024, hired: 5, highestLpa: 33.5, avgLpa: 26.2 },
            { year: 2025, hired: 6, highestLpa: 36.0, avgLpa: 27.5 }
          ]
        },
        createdAt: now
      }
    ],
    interviewSlots: [
      {
        id: 'slot-1',
        jobId: 'job-2',
        date: '2026-12-26',
        timeSlot: '10:00 AM - 10:45 AM',
        venue: 'RIT Placement Wing — Panel Room A',
        capacity: 4,
        bookedApplicationIds: ['app-1']
      },
      {
        id: 'slot-2',
        jobId: 'job-2',
        date: '2026-12-26',
        timeSlot: '11:30 AM - 12:15 PM',
        venue: 'RIT Placement Wing — Panel Room B',
        capacity: 4,
        bookedApplicationIds: []
      },
      {
        id: 'slot-3',
        jobId: 'job-1',
        date: '2026-12-29',
        timeSlot: '02:00 PM - 02:45 PM',
        venue: 'NVIDIA Virtual Assessment Room #1',
        capacity: 3,
        bookedApplicationIds: []
      }
    ],
    applications: [
      {
        id: 'app-1',
        jobId: 'job-2',
        studentId: 'stu-1',
        eligibility: 'Eligible',
        pipelineStage: 'Technical Interview',
        offerLpa: null,
        bookedSlotId: 'slot-1',
        adminRemark: 'Strong distributed systems projects, 8.92 CGPA, zero backlogs, and full tech stack alignment.',
        coverNote: 'Looking forward to contributing to Atlassian Cloud backend services.',
        inspectedBy: 'Dr. Elena Vance',
        inspectedAt: now,
        appliedAt: now,
        resumeSnapshot: null,
        uploadedResume: null,
        resumeAnalysis: null
      },
      {
        id: 'app-2',
        jobId: 'job-1',
        studentId: 'stu-2',
        eligibility: 'Pending Inspection',
        pipelineStage: 'Application Review',
        offerLpa: null,
        bookedSlotId: null,
        adminRemark: '',
        coverNote: 'Attached updated ML research CV tailored for CUDA inference systems.',
        inspectedBy: null,
        inspectedAt: null,
        appliedAt: now,
        resumeSnapshot: null,
        uploadedResume: null,
        resumeAnalysis: null
      },
      {
        id: 'app-3',
        jobId: 'job-3',
        studentId: 'stu-3',
        eligibility: 'Not Eligible',
        pipelineStage: 'Closed / Not Selected',
        offerLpa: null,
        bookedSlotId: null,
        adminRemark: 'Currently has 1 active backlog and CGPA 7.15 is below the 7.50 minimum cutoff.',
        coverNote: 'Interested in embedded RTOS systems role.',
        inspectedBy: 'Dr. Elena Vance',
        inspectedAt: now,
        appliedAt: now,
        resumeSnapshot: null,
        uploadedResume: null,
        resumeAnalysis: null
      }
    ],
    auditLogs: [
      {
        id: 'aud-1',
        timestamp: now,
        actorName: 'Dr. Elena Vance',
        actorRole: 'admin',
        action: 'SYSTEM_INITIALIZED',
        details: 'RIT Placement Portal initialized with 4 active drives and AY 2025-2026 placement telemetry.'
      },
      {
        id: 'aud-2',
        timestamp: now,
        actorName: 'Dr. Elena Vance',
        actorRole: 'admin',
        action: 'ELIGIBILITY_DECIDED',
        details: 'Marked Aarav Sharma (RIT22CSE014) Eligible for Atlassian Cloud - SDE I.'
      }
    ]
  };
}

function appendAuditLog(db, actorName, actorRole, action, details) {
  if (!Array.isArray(db.auditLogs)) db.auditLogs = [];
  db.auditLogs.unshift({
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    actorName,
    actorRole,
    action,
    details
  });
  if (db.auditLogs.length > 250) {
    db.auditLogs = db.auditLogs.slice(0, 250);
  }
}

function extractReadableTextFromResume(uploadedResume, resumeSnap) {
  const parts = [];
  if (resumeSnap) {
    parts.push(
      resumeSnap.headline || '',
      resumeSnap.summary || '',
      ...(resumeSnap.skills || []),
      ...(resumeSnap.certifications || []),
      ...(resumeSnap.achievements || []),
      ...(resumeSnap.projects || []).map((p) => `${p.title} ${p.tech} ${p.description}`),
      ...(resumeSnap.experience || []).map((e) => `${e.role} ${e.company} ${e.highlights}`)
    );
  }
  if (uploadedResume?.dataUrl) {
    const commaIdx = uploadedResume.dataUrl.indexOf(',');
    if (commaIdx !== -1) {
      try {
        const buf = Buffer.from(uploadedResume.dataUrl.slice(commaIdx + 1), 'base64');
        const ascii = buf.toString('latin1').replace(/[^\x20-\x7E\n]/g, ' ');
        parts.push(ascii.slice(0, 40000));
      } catch {
        // ignore binary parse errors
      }
    }
    parts.push(uploadedResume.fileName || '');
  }
  return parts.join(' ').toLowerCase();
}

function analyzeResumeAgainstJob(job, resumeSnap, uploadedResume) {
  const corpus = extractReadableTextFromResume(uploadedResume, resumeSnap);
  const requirements = job.requirements || [];
  const matched = [];
  const missing = [];

  for (const reqItem of requirements) {
    const token = String(reqItem).trim().toLowerCase();
    if (!token) continue;
    if (corpus.includes(token)) {
      matched.push(reqItem);
    } else {
      missing.push(reqItem);
    }
  }

  const skillPct = requirements.length ? Math.round((matched.length / requirements.length) * 100) : 100;
  const cgpaOk = Number(resumeSnap?.cgpa || 0) >= Number(job.minCgpa || 0);
  const backlogsOk = Number(resumeSnap?.backlogs || 0) <= Number(job.maxBacklogs ?? 0);
  const branchOk = !Array.isArray(job.allowedBranches) || job.allowedBranches.length === 0 || job.allowedBranches.includes(resumeSnap?.branch);

  let overallScore = Math.round(skillPct * 0.6 + (cgpaOk ? 20 : 5) + (backlogsOk ? 10 : 0) + (branchOk ? 10 : 0));
  overallScore = Math.max(0, Math.min(100, overallScore));

  const tips = [];
  if (missing.length > 0) {
    tips.push(`Add measurable projects or experience demonstrating: ${missing.slice(0, 4).join(', ')}.`);
  }
  if (!cgpaOk) {
    tips.push(`Current CGPA (${resumeSnap?.cgpa}) is below this role's minimum cutoff (${job.minCgpa}).`);
  }
  if (!backlogsOk) {
    tips.push(`Active backlogs (${resumeSnap?.backlogs}) exceed maximum allowed (${job.maxBacklogs}).`);
  }
  if (!branchOk) {
    tips.push(`Target branches are ${job.allowedBranches.join(', ')}.`);
  }
  if (tips.length === 0) {
    tips.push('Strong alignment! Your resume and academic profile match the core role requirements.');
  }

  return {
    overallScore,
    skillMatchPct: skillPct,
    matchedRequirements: matched,
    missingRequirements: missing,
    cgpaOk,
    backlogsOk,
    branchOk,
    tips
  };
}

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const initial = createInitialDb();
    for (const app of initial.applications) {
      const stu = initial.students.find((s) => s.id === app.studentId);
      const job = initial.jobs.find((j) => j.id === app.jobId);
      if (stu) {
        app.resumeSnapshot = buildResumeSnapshot(stu);
        const dataUrl = createSamplePdfDataUrl(stu.name, stu.rollNumber, stu.branch, stu.cgpa, stu.resume.skills);
        app.uploadedResume = {
          fileName: `${stu.name.replace(/\s+/g, '_')}_Resume_${app.jobId}.pdf`,
          mimeType: 'application/pdf',
          sizeBytes: Buffer.byteLength(dataUrl, 'utf8'),
          dataUrl,
          uploadedAt: app.appliedAt
        };
        if (job) {
          app.resumeAnalysis = analyzeResumeAgainstJob(job, app.resumeSnapshot, app.uploadedResume);
        }
      }
    }
    writeDb(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_PATH, 'utf8');
  return JSON.parse(raw);
}

function readDb() {
  return ensureDb();
}

function writeDb(db) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

function buildResumeSnapshot(student) {
  return {
    studentId: student.id,
    name: student.name,
    email: student.email,
    rollNumber: student.rollNumber,
    branch: student.branch,
    graduationYear: student.graduationYear,
    cgpa: student.cgpa,
    backlogs: student.backlogs,
    ...student.resume
  };
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = decodeURIComponent(part.slice(eq + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

function createSessionToken(userId, role) {
  return signPayload({
    userId,
    role,
    exp: Date.now() + SESSION_TTL_MS,
    jti: crypto.randomBytes(8).toString('hex')
  });
}

function getSession(req, cookieName, allowedRoles) {
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  const cookies = parseCookies(req);
  const raw = cookies[cookieName];
  if (!raw) return null;
  const payload = verifySignedPayload(raw);
  if (!payload || !payload.userId || !payload.exp) return null;
  if (payload.exp < Date.now() || !roles.includes(payload.role)) return null;
  return payload;
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function makeCookieHeader(req, name, value, maxAgeSeconds) {
  const isHttps = req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket?.encrypted);
  const secureFlag = isHttps ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secureFlag}`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') {
      return resolve(req.body);
    }
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 4 * 1024 * 1024) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sanitizeStudent(stu) {
  const { passwordHash, ...safe } = stu;
  return safe;
}

function sanitizeAdmin(adm) {
  const { passwordHash, ...safe } = adm;
  return safe;
}

function sanitizeUploadedResumeMeta(uploadedResume) {
  if (!uploadedResume) return null;
  return {
    fileName: uploadedResume.fileName,
    mimeType: uploadedResume.mimeType,
    sizeBytes: uploadedResume.sizeBytes,
    uploadedAt: uploadedResume.uploadedAt
  };
}

function enrichJob(job, applications) {
  const jobApps = applications.filter((a) => a.jobId === job.id);
  const eligibleCount = jobApps.filter((a) => a.eligibility === 'Eligible').length;
  const pendingCount = jobApps.filter((a) => a.eligibility === 'Pending Inspection').length;
  const notEligibleCount = jobApps.filter((a) => a.eligibility === 'Not Eligible').length;
  const offersCount = jobApps.filter((a) => a.pipelineStage === 'Offer Issued').length;
  return {
    ...job,
    applicantCount: jobApps.length,
    eligibleCount,
    pendingCount,
    notEligibleCount,
    offersCount,
    remainingSlots: Math.max(0, Number(job.slots) - eligibleCount)
  };
}

function evaluateAutomatedEligibilityHint(job, resumeSnap, uploadedResume) {
  const analysis = analyzeResumeAgainstJob(job, resumeSnap, uploadedResume);
  const reasons = [
    { label: `CGPA ${resumeSnap.cgpa} vs min ${job.minCgpa}`, passed: analysis.cgpaOk },
    { label: `Backlogs ${resumeSnap.backlogs || 0} vs max ${job.maxBacklogs ?? 0}`, passed: analysis.backlogsOk },
    {
      label: `Branch ${resumeSnap.branch} (${analysis.branchOk ? 'Matches qualification' : 'Outside target branch'})`,
      passed: analysis.branchOk
    },
    {
      label: `Resume match: ${analysis.matchedRequirements.length}/${(job.requirements || []).length} requirements (${analysis.overallScore}%)`,
      passed: analysis.overallScore >= 60
    }
  ];
  return {
    recommendedEligible: analysis.cgpaOk && analysis.backlogsOk && analysis.branchOk,
    skillMatchPct: analysis.skillMatchPct,
    overallScore: analysis.overallScore,
    matchedRequirements: analysis.matchedRequirements,
    missingRequirements: analysis.missingRequirements,
    tips: analysis.tips,
    checks: reasons
  };
}

function verifyAdminSecret(providedSecret, db) {
  const expected = db?.settings?.adminSecret || DEFAULT_ADMIN_SECRET;
  const a = Buffer.from(String(providedSecret || ''), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function looksLikeStaffEmail(email, db) {
  const lower = String(email || '').trim().toLowerCase();
  if (!lower) return { role: 'unknown', requiresSecret: false };
  const admin = db.admins.find((a) => a.email.toLowerCase() === lower);
  if (admin) return { role: admin.role || 'admin', requiresSecret: true };
  if (/^(admin|staff|placement|tpo)[.@_-]/i.test(lower) || /@(admin|staff)\.rit\.edu$/i.test(lower)) {
    return { role: 'staff', requiresSecret: true };
  }
  const student = db.students.find((s) => s.email.toLowerCase() === lower);
  if (student) return { role: 'student', requiresSecret: false };
  return { role: 'student', requiresSecret: false };
}

function isStaffAllowedForStudent(admin, studentBranch) {
  if (!admin || admin.role === 'admin') return true;
  if (!admin.department || admin.department === 'ALL') return true;
  return admin.department === studentBranch;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function serveStaticFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mime });
    res.end(content);
  });
}

function serveUploadedResumeBinary(res, uploadedResume, forceDownload) {
  if (!uploadedResume || !uploadedResume.dataUrl) {
    return sendJson(res, 404, { error: 'No uploaded resume file found for this application.' });
  }
  const commaIdx = uploadedResume.dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return sendJson(res, 500, { error: 'Stored resume file is corrupted.' });
  }
  const base64Part = uploadedResume.dataUrl.slice(commaIdx + 1);
  const buffer = Buffer.from(base64Part, 'base64');
  const safeName = String(uploadedResume.fileName || 'resume.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
  const disposition = forceDownload ? 'attachment' : 'inline';
  res.writeHead(200, {
    'Content-Type': uploadedResume.mimeType || 'application/pdf',
    'Content-Disposition': `${disposition}; filename="${safeName}"`,
    'Content-Length': buffer.length,
    'Cache-Control': 'no-store'
  });
  res.end(buffer);
}

function validateUploadedResume(uploadedResume) {
  if (!uploadedResume || typeof uploadedResume !== 'object') {
    return 'You must upload a resume file (.pdf, .doc, or .docx) before submitting.';
  }
  const fileName = String(uploadedResume.fileName || '').trim();
  const dataUrl = String(uploadedResume.dataUrl || '');
  const mimeType = String(uploadedResume.mimeType || 'application/pdf').trim();
  if (!fileName || !dataUrl.startsWith('data:') || !dataUrl.includes(';base64,')) {
    return 'Please upload a valid resume file (.pdf, .doc, or .docx).';
  }
  if (!/\.(pdf|doc|docx)$/i.test(fileName)) {
    return 'Only PDF, DOC, or DOCX resume files are accepted.';
  }
  if (Buffer.byteLength(dataUrl, 'utf8') > 3.5 * 1024 * 1024) {
    return 'Resume file is too large (max ~2.5 MB).';
  }
  return {
    fileName,
    mimeType,
    sizeBytes: Number(uploadedResume.sizeBytes) || Buffer.byteLength(dataUrl, 'utf8'),
    dataUrl,
    uploadedAt: new Date().toISOString()
  };
}

function toCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildDefaultCompanyRelationship(company, packageLpa) {
  const avg = Number((packageLpa * 0.88).toFixed(1));
  return {
    partnerSince: 2024,
    highestSalaryPick: Number(packageLpa.toFixed(1)),
    averageLpaWithCollege: avg,
    recruitingPercentage: 18.0,
    recommendation: `Highlight hands-on engineering projects, clean problem solving, and core skills listed for ${company}.`,
    pastYearsRecords: [
      { year: 2024, hired: 4, highestLpa: Number(packageLpa.toFixed(1)), avgLpa: avg },
      { year: 2025, hired: 5, highestLpa: Number(packageLpa.toFixed(1)), avgLpa: avg }
    ]
  };
}

async function handleApi(req, res, pathname, parsedUrl) {
  const method = req.method.toUpperCase();
  const remoteIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '';

  // Cloudflare Turnstile config for frontend
  if (method === 'GET' && pathname === '/api/auth/turnstile-config') {
    return sendJson(res, 200, {
      siteKey: TURNSTILE_SITE_KEY,
      liveConfigured: Boolean(TURNSTILE_SECRET_KEY)
    });
  }

  // Public stats & job listing
  if (method === 'GET' && pathname === '/api/stats') {
    const db = readDb();
    const openJobs = db.jobs.filter((j) => j.status === 'Open');
    const totalOpenSlots = openJobs.reduce((sum, j) => sum + Number(j.slots || 0), 0);
    return sendJson(res, 200, {
      ...db.collegeStats,
      liveMetrics: {
        activeVacancies: openJobs.length,
        totalOpenSlots,
        registeredStudents: db.students.length,
        totalApplications: db.applications.length,
        eligibleCount: db.applications.filter((a) => a.eligibility === 'Eligible').length
      }
    });
  }

  if (method === 'GET' && pathname === '/api/jobs') {
    const db = readDb();
    const jobs = db.jobs.map((j) => enrichJob(j, db.applications));
    return sendJson(res, 200, { jobs });
  }

  // ---- UNIFIED EMAIL ROLE CHECK & UNIFIED LOGIN ----
  if (method === 'POST' && pathname === '/api/auth/check-email') {
    const body = await readJsonBody(req);
    const db = readDb();
    return sendJson(res, 200, looksLikeStaffEmail(body.email, db));
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readJsonBody(req);
    const turnstile = await verifyTurnstileToken(body.turnstileToken, remoteIp);
    if (!turnstile.ok) {
      return sendJson(res, 400, { error: turnstile.error });
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const adminSecret = String(body.adminSecret || '');

    const db = readDb();
    const admin = db.admins.find((a) => a.email.toLowerCase() === email);
    if (admin) {
      if (!verifyPassword(password, admin.passwordHash)) {
        return sendJson(res, 401, { error: 'Invalid Admin / Staff password.', requiresSecret: true }, {
          'Set-Cookie': [makeCookieHeader(req, ADMIN_COOKIE, '', 0), makeCookieHeader(req, STUDENT_COOKIE, '', 0)]
        });
      }
      if (!verifyAdminSecret(adminSecret, db)) {
        return sendJson(res, 403, {
          error: 'Valid Admin Secret Key is required for RIT Admin / Staff portal access.',
          requiresSecret: true
        }, {
          'Set-Cookie': [makeCookieHeader(req, ADMIN_COOKIE, '', 0), makeCookieHeader(req, STUDENT_COOKIE, '', 0)]
        });
      }
      const signed = createSessionToken(admin.id, admin.role || 'admin');
      return sendJson(
        res,
        200,
        {
          authenticated: true,
          role: admin.role || 'admin',
          redirectTo: '/admin',
          user: sanitizeAdmin(admin)
        },
        {
          'Set-Cookie': [
            makeCookieHeader(req, ADMIN_COOKIE, signed, SESSION_TTL_MS / 1000),
            makeCookieHeader(req, STUDENT_COOKIE, '', 0)
          ]
        }
      );
    }

    const student = db.students.find((s) => s.email.toLowerCase() === email);
    if (!student || !verifyPassword(password, student.passwordHash)) {
      return sendJson(res, 401, { error: 'Invalid RIT email or password.' }, {
        'Set-Cookie': [makeCookieHeader(req, ADMIN_COOKIE, '', 0), makeCookieHeader(req, STUDENT_COOKIE, '', 0)]
      });
    }
    const signed = createSessionToken(student.id, 'student');
    return sendJson(
      res,
      200,
      {
        authenticated: true,
        role: 'student',
        redirectTo: '/student',
        user: sanitizeStudent(student)
      },
      {
        'Set-Cookie': [
          makeCookieHeader(req, STUDENT_COOKIE, signed, SESSION_TTL_MS / 1000),
          makeCookieHeader(req, ADMIN_COOKIE, '', 0)
        ]
      }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    return sendJson(
      res,
      200,
      { ok: true },
      {
        'Set-Cookie': [
          makeCookieHeader(req, ADMIN_COOKIE, '', 0),
          makeCookieHeader(req, STUDENT_COOKIE, '', 0)
        ]
      }
    );
  }

  // ---- AUTH: ADMIN ----
  if (method === 'GET' && pathname === '/api/auth/admin/session') {
    const sess = getSession(req, ADMIN_COOKIE, ['admin', 'staff']);
    if (!sess) return sendJson(res, 200, { authenticated: false, admin: null });
    const db = readDb();
    const admin = db.admins.find((a) => a.id === sess.userId);
    if (!admin) return sendJson(res, 200, { authenticated: false, admin: null });
    return sendJson(res, 200, { authenticated: true, admin: sanitizeAdmin(admin) });
  }

  if (method === 'POST' && pathname === '/api/auth/admin/login') {
    const body = await readJsonBody(req);
    const turnstile = await verifyTurnstileToken(body.turnstileToken, remoteIp);
    if (!turnstile.ok) {
      return sendJson(res, 400, { error: turnstile.error });
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const adminSecret = String(body.adminSecret || '');

    const db = readDb();
    const admin = db.admins.find((a) => a.email.toLowerCase() === email);
    if (!admin || !verifyPassword(password, admin.passwordHash)) {
      return sendJson(res, 401, { error: 'Invalid RIT Admin / Staff credentials.' });
    }
    if (!verifyAdminSecret(adminSecret, db)) {
      return sendJson(res, 403, { error: 'Invalid or missing Admin Secret Key.' });
    }
    const signed = createSessionToken(admin.id, admin.role || 'admin');
    return sendJson(
      res,
      200,
      { authenticated: true, admin: sanitizeAdmin(admin) },
      { 'Set-Cookie': makeCookieHeader(req, ADMIN_COOKIE, signed, SESSION_TTL_MS / 1000) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/admin/logout') {
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': makeCookieHeader(req, ADMIN_COOKIE, '', 0) });
  }

  // ---- AUTH: STUDENT + RIT DOMAIN & STATELESS OTP VERIFICATION ----
  if (method === 'POST' && pathname === '/api/auth/student/request-otp') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const db = readDb();
    const allowedDomain = db.settings?.allowedStudentDomain || 'rit.edu';

    if (!email || !email.endsWith(`@${allowedDomain}`)) {
      return sendJson(res, 400, {
        error: `Registration is restricted to verified @${allowedDomain} institutional emails.`
      });
    }
    if (db.admins.some((a) => a.email.toLowerCase() === email)) {
      return sendJson(res, 409, { error: 'This email is reserved for RIT Admin / Staff.' });
    }
    if (db.students.some((s) => s.email.toLowerCase() === email)) {
      return sendJson(res, 409, { error: 'A student account with this @rit.edu email already exists.' });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = crypto.createHmac('sha256', SESSION_SECRET).update(`${email}:${code}`).digest('hex');
    const otpChallenge = signPayload({
      email,
      codeHash,
      exp: Date.now() + 10 * 60 * 1000
    });

    return sendJson(res, 200, {
      sent: true,
      message: `6-digit OTP issued for ${email}.`,
      otpChallenge,
      demoOtp: code
    });
  }

  if (method === 'GET' && pathname === '/api/auth/student/session') {
    const sess = getSession(req, STUDENT_COOKIE, 'student');
    if (!sess) return sendJson(res, 200, { authenticated: false, student: null });
    const db = readDb();
    const student = db.students.find((s) => s.id === sess.userId);
    if (!student) return sendJson(res, 200, { authenticated: false, student: null });
    return sendJson(res, 200, { authenticated: true, student: sanitizeStudent(student) });
  }

  if (method === 'POST' && pathname === '/api/auth/student/login') {
    const body = await readJsonBody(req);
    const turnstile = await verifyTurnstileToken(body.turnstileToken, remoteIp);
    if (!turnstile.ok) {
      return sendJson(res, 400, { error: turnstile.error });
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    const db = readDb();
    const student = db.students.find((s) => s.email.toLowerCase() === email);
    if (!student || !verifyPassword(password, student.passwordHash)) {
      return sendJson(res, 401, { error: 'Invalid student email or password.' });
    }
    const signed = createSessionToken(student.id, 'student');
    return sendJson(
      res,
      200,
      { authenticated: true, student: sanitizeStudent(student) },
      { 'Set-Cookie': makeCookieHeader(req, STUDENT_COOKIE, signed, SESSION_TTL_MS / 1000) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/student/register') {
    const body = await readJsonBody(req);
    const turnstile = await verifyTurnstileToken(body.turnstileToken, remoteIp);
    if (!turnstile.ok) {
      return sendJson(res, 400, { error: turnstile.error });
    }

    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const otp = String(body.otp || '').trim();
    const otpChallenge = String(body.otpChallenge || '').trim();
    const password = String(body.password || '');
    const rollNumber = String(body.rollNumber || '').trim().toUpperCase();
    const branch = String(body.branch || 'CSE').trim();
    const cgpa = Math.min(10, Math.max(0, Number(body.cgpa ?? 7.5)));
    const backlogs = Math.max(0, parseInt(body.backlogs ?? 0, 10) || 0);
    const graduationYear = parseInt(body.graduationYear ?? 2026, 10) || 2026;

    const db = readDb();
    const allowedDomain = db.settings?.allowedStudentDomain || 'rit.edu';

    if (!name || !email || password.length < 4 || !rollNumber) {
      return sendJson(res, 400, { error: 'Name, @rit.edu email, roll number, and password (min 4 chars) are required.' });
    }
    if (!email.endsWith(`@${allowedDomain}`)) {
      return sendJson(res, 400, { error: `Only official @${allowedDomain} email addresses are allowed.` });
    }

    const challengeData = verifySignedPayload(otpChallenge);
    const expectedHash = crypto.createHmac('sha256', SESSION_SECRET).update(`${email}:${otp}`).digest('hex');
    if (
      !challengeData ||
      challengeData.email !== email ||
      challengeData.exp < Date.now() ||
      challengeData.codeHash !== expectedHash
    ) {
      return sendJson(res, 400, { error: 'Invalid or expired OTP. Please click Send OTP and try again.' });
    }

    if (db.admins.some((a) => a.email.toLowerCase() === email)) {
      return sendJson(res, 409, { error: 'This email is reserved for RIT Admin / Staff.' });
    }
    if (db.students.some((s) => s.email.toLowerCase() === email)) {
      return sendJson(res, 409, { error: 'A student account with this email already exists.' });
    }

    const now = new Date().toISOString();
    const newStudent = {
      id: `stu-${crypto.randomUUID().slice(0, 8)}`,
      name,
      email,
      passwordHash: hashPassword(password),
      rollNumber,
      branch,
      graduationYear,
      cgpa: Number(cgpa.toFixed(2)),
      backlogs,
      verifiedEmail: true,
      createdAt: now,
      resume: {
        templateId: 'sidebar',
        accentColor: '#1d4ed8',
        headline: `${branch} Undergraduate Seeking Software / Core Roles`,
        phone: '',
        location: 'RIT Campus',
        linkedin: '',
        github: '',
        summary: `Final-year ${branch} student at RIT (${rollNumber}) with CGPA ${cgpa.toFixed(2)} ready to contribute to high-impact engineering teams.`,
        skills: [],
        projects: [],
        experience: [],
        certifications: [],
        achievements: [],
        updatedAt: now
      }
    };
    db.students.push(newStudent);
    appendAuditLog(db, name, 'student', 'OTP_VERIFIED_REGISTER', `Verified @${allowedDomain} registration for ${rollNumber} (${branch}).`);
    writeDb(db);

    const signed = createSessionToken(newStudent.id, 'student');
    return sendJson(
      res,
      201,
      { authenticated: true, student: sanitizeStudent(newStudent) },
      {
        'Set-Cookie': [
          makeCookieHeader(req, STUDENT_COOKIE, signed, SESSION_TTL_MS / 1000),
          makeCookieHeader(req, ADMIN_COOKIE, '', 0)
        ]
      }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/student/logout') {
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': makeCookieHeader(req, STUDENT_COOKIE, '', 0) });
  }

  // ---- PROTECTED ADMIN / STAFF ROUTES ----
  if (pathname.startsWith('/api/admin/')) {
    const sess = getSession(req, ADMIN_COOKIE, ['admin', 'staff']);
    if (!sess) {
      return sendJson(res, 401, { error: 'RIT Admin / Staff login session required.' });
    }
    const db = readDb();
    const admin = db.admins.find((a) => a.id === sess.userId);
    if (!admin) return sendJson(res, 401, { error: 'Invalid admin session.' });

    const requireFullAdmin = () => {
      if (admin.role !== 'admin') {
        sendJson(res, 403, { error: 'This action requires full Admin privileges (Staff Coordinator access is scoped).' });
        return false;
      }
      return true;
    };

    if (method === 'POST' && pathname === '/api/admin/jobs') {
      const body = await readJsonBody(req);
      const company = String(body.company || '').trim();
      const title = String(body.title || '').trim();
      const qualification = String(body.qualification || '').trim();
      const slots = parseInt(body.slots, 10);
      const packageLpa = Number(body.packageLpa);
      const minCgpa = Number(body.minCgpa ?? 6.5);
      const maxBacklogs = parseInt(body.maxBacklogs ?? 0, 10) || 0;
      const requirements = Array.isArray(body.requirements)
        ? body.requirements.map((r) => String(r).trim()).filter(Boolean)
        : String(body.requirements || '').split(',').map((r) => r.trim()).filter(Boolean);
      const allowedBranches = Array.isArray(body.allowedBranches)
        ? body.allowedBranches.map((b) => String(b).trim()).filter(Boolean)
        : String(body.allowedBranches || '').split(',').map((b) => b.trim()).filter(Boolean);

      if (!company || !title || !qualification || !Number.isFinite(slots) || slots < 1 || !Number.isFinite(packageLpa)) {
        return sendJson(res, 400, { error: 'Company, role title, qualification, valid slots (>=1), and package LPA are required.' });
      }

      const rel = body.companyRelationship && typeof body.companyRelationship === 'object'
        ? {
            partnerSince: Number(body.companyRelationship.partnerSince) || 2023,
            highestSalaryPick: Number(body.companyRelationship.highestSalaryPick) || Number(packageLpa.toFixed(2)),
            averageLpaWithCollege: Number(body.companyRelationship.averageLpaWithCollege) || Number((packageLpa * 0.88).toFixed(2)),
            recruitingPercentage: Number(body.companyRelationship.recruitingPercentage) || 18.0,
            recommendation: String(body.companyRelationship.recommendation || '').trim() || `Focus on core skills required by ${company}.`,
            pastYearsRecords: Array.isArray(body.companyRelationship.pastYearsRecords) && body.companyRelationship.pastYearsRecords.length
              ? body.companyRelationship.pastYearsRecords
              : buildDefaultCompanyRelationship(company, packageLpa).pastYearsRecords
          }
        : buildDefaultCompanyRelationship(company, packageLpa);

      const newJob = {
        id: `job-${crypto.randomUUID().slice(0, 8)}`,
        company,
        title,
        packageLpa: Number(packageLpa.toFixed(2)),
        qualification,
        allowedBranches,
        minCgpa: Number(Math.min(10, Math.max(0, minCgpa)).toFixed(2)),
        maxBacklogs,
        slots,
        location: String(body.location || 'On-Campus / Hybrid').trim(),
        deadline: String(body.deadline || '2027-01-31').trim(),
        requirements,
        description: String(body.description || 'Full-time RIT campus placement opportunity.').trim(),
        status: 'Open',
        companyRelationship: rel,
        createdAt: new Date().toISOString()
      };
      db.jobs.unshift(newJob);
      appendAuditLog(db, admin.name, admin.role, 'JOB_POSTED', `Posted ${company} — ${title} (${slots} slots, ${packageLpa} LPA).`);
      writeDb(db);
      return sendJson(res, 201, { job: enrichJob(newJob, db.applications) });
    }

    const jobMatch = pathname.match(/^\/api\/admin\/jobs\/([^/]+)$/);
    if (jobMatch) {
      const jobId = jobMatch[1];
      const jobIdx = db.jobs.findIndex((j) => j.id === jobId);
      if (jobIdx === -1) return sendJson(res, 404, { error: 'Job vacancy not found.' });

      if (method === 'PATCH') {
        const body = await readJsonBody(req);
        if (body.status && ['Open', 'Closed'].includes(body.status)) {
          db.jobs[jobIdx].status = body.status;
        }
        if (body.slots !== undefined && Number(body.slots) >= 1) {
          db.jobs[jobIdx].slots = parseInt(body.slots, 10);
        }
        appendAuditLog(db, admin.name, admin.role, 'JOB_UPDATED', `Updated ${db.jobs[jobIdx].company} — ${db.jobs[jobIdx].title} (Status: ${db.jobs[jobIdx].status}, Slots: ${db.jobs[jobIdx].slots}).`);
        writeDb(db);
        return sendJson(res, 200, { job: enrichJob(db.jobs[jobIdx], db.applications) });
      }

      if (method === 'DELETE') {
        if (!requireFullAdmin()) return;
        const removed = db.jobs[jobIdx];
        db.jobs.splice(jobIdx, 1);
        db.applications = db.applications.filter((a) => a.jobId !== jobId);
        db.interviewSlots = (db.interviewSlots || []).filter((s) => s.jobId !== jobId);
        appendAuditLog(db, admin.name, admin.role, 'JOB_DELETED', `Deleted vacancy ${removed.company} — ${removed.title}.`);
        writeDb(db);
        return sendJson(res, 200, { deleted: true });
      }
    }

    if (method === 'GET' && pathname === '/api/admin/applications') {
      const enriched = db.applications
        .map((app) => {
          const job = db.jobs.find((j) => j.id === app.jobId);
          const student = db.students.find((s) => s.id === app.studentId);
          const resume = app.resumeSnapshot || (student ? buildResumeSnapshot(student) : null);
          if (student && !isStaffAllowedForStudent(admin, student.branch)) {
            return null;
          }
          const evaluation = job && resume ? evaluateAutomatedEligibilityHint(job, resume, app.uploadedResume) : null;
          const bookedSlot = (db.interviewSlots || []).find((sl) => sl.id === app.bookedSlotId) || null;
          return {
            id: app.id,
            jobId: app.jobId,
            studentId: app.studentId,
            eligibility: app.eligibility,
            pipelineStage: app.pipelineStage || 'Application Review',
            offerLpa: app.offerLpa ?? null,
            bookedSlotId: app.bookedSlotId || null,
            bookedSlot,
            adminRemark: app.adminRemark,
            coverNote: app.coverNote || '',
            inspectedBy: app.inspectedBy,
            inspectedAt: app.inspectedAt,
            appliedAt: app.appliedAt,
            uploadedResumeMeta: sanitizeUploadedResumeMeta(app.uploadedResume),
            job: job ? enrichJob(job, db.applications) : null,
            student: student ? sanitizeStudent(student) : null,
            resume,
            evaluation
          };
        })
        .filter(Boolean);
      return sendJson(res, 200, { applications: enriched });
    }

    const resumeFileMatch = pathname.match(/^\/api\/admin\/applications\/([^/]+)\/resume-file$/);
    if (resumeFileMatch && method === 'GET') {
      const appId = resumeFileMatch[1];
      const app = db.applications.find((a) => a.id === appId);
      if (!app) return sendJson(res, 404, { error: 'Application not found.' });
      const stu = db.students.find((s) => s.id === app.studentId);
      if (stu && !isStaffAllowedForStudent(admin, stu.branch)) {
        return sendJson(res, 403, { error: `Staff scope restricted to ${admin.department} department.` });
      }
      const forceDownload = parsedUrl.searchParams.get('download') === '1';
      return serveUploadedResumeBinary(res, app.uploadedResume, forceDownload);
    }

    const eligMatch = pathname.match(/^\/api\/admin\/applications\/([^/]+)\/eligibility$/);
    if (eligMatch && method === 'PATCH') {
      const appId = eligMatch[1];
      const app = db.applications.find((a) => a.id === appId);
      if (!app) return sendJson(res, 404, { error: 'Application not found.' });
      const stu = db.students.find((s) => s.id === app.studentId);
      if (stu && !isStaffAllowedForStudent(admin, stu.branch)) {
        return sendJson(res, 403, { error: `Staff Coordinator scope restricted to ${admin.department} students.` });
      }

      const body = await readJsonBody(req);
      const eligibility = String(body.eligibility || '');
      if (!['Eligible', 'Not Eligible', 'Pending Inspection'].includes(eligibility)) {
        return sendJson(res, 400, { error: 'Eligibility must be Eligible, Not Eligible, or Pending Inspection.' });
      }
      app.eligibility = eligibility;
      app.adminRemark = String(body.adminRemark || '').trim();
      app.inspectedBy = admin.name;
      app.inspectedAt = new Date().toISOString();

      if (body.pipelineStage && PIPELINE_STAGES.includes(body.pipelineStage)) {
        app.pipelineStage = body.pipelineStage;
      } else if (eligibility === 'Not Eligible') {
        app.pipelineStage = 'Closed / Not Selected';
      } else if (eligibility === 'Eligible' && app.pipelineStage === 'Application Review') {
        app.pipelineStage = 'Online Assessment';
      }

      if (body.offerLpa !== undefined && body.offerLpa !== null && body.offerLpa !== '') {
        app.offerLpa = Number(body.offerLpa);
      }

      const job = db.jobs.find((j) => j.id === app.jobId);
      appendAuditLog(
        db,
        admin.name,
        admin.role,
        'ELIGIBILITY_DECIDED',
        `Marked ${stu?.name || app.studentId} (${stu?.rollNumber || ''}) as ${eligibility} [${app.pipelineStage}] for ${job?.company || app.jobId}.`
      );
      writeDb(db);
      return sendJson(res, 200, {
        application: {
          ...app,
          uploadedResume: undefined,
          uploadedResumeMeta: sanitizeUploadedResumeMeta(app.uploadedResume)
        }
      });
    }

    const pipeMatch = pathname.match(/^\/api\/admin\/applications\/([^/]+)\/pipeline$/);
    if (pipeMatch && method === 'PATCH') {
      const appId = pipeMatch[1];
      const app = db.applications.find((a) => a.id === appId);
      if (!app) return sendJson(res, 404, { error: 'Application not found.' });
      const stu = db.students.find((s) => s.id === app.studentId);
      if (stu && !isStaffAllowedForStudent(admin, stu.branch)) {
        return sendJson(res, 403, { error: `Staff Coordinator scope restricted to ${admin.department} students.` });
      }
      const body = await readJsonBody(req);
      const stage = String(body.pipelineStage || '');
      if (!PIPELINE_STAGES.includes(stage)) {
        return sendJson(res, 400, { error: `Invalid pipeline stage. Allowed: ${PIPELINE_STAGES.join(', ')}` });
      }
      app.pipelineStage = stage;
      if (body.offerLpa !== undefined && body.offerLpa !== null && body.offerLpa !== '') {
        app.offerLpa = Number(body.offerLpa);
      }
      if (body.adminRemark !== undefined) {
        app.adminRemark = String(body.adminRemark).trim();
      }
      app.inspectedBy = admin.name;
      app.inspectedAt = new Date().toISOString();

      const job = db.jobs.find((j) => j.id === app.jobId);
      appendAuditLog(
        db,
        admin.name,
        admin.role,
        'PIPELINE_UPDATED',
        `Updated ${stu?.name || app.studentId} pipeline stage to "${stage}" for ${job?.company || app.jobId}.`
      );
      writeDb(db);
      return sendJson(res, 200, { application: { ...app, uploadedResume: undefined } });
    }

    if (method === 'GET' && pathname === '/api/admin/slots') {
      const slots = (db.interviewSlots || []).map((sl) => {
        const job = db.jobs.find((j) => j.id === sl.jobId);
        return {
          ...sl,
          jobCompany: job?.company || '',
          jobTitle: job?.title || '',
          bookedCount: (sl.bookedApplicationIds || []).length
        };
      });
      return sendJson(res, 200, { slots });
    }

    if (method === 'POST' && pathname === '/api/admin/slots') {
      const body = await readJsonBody(req);
      const jobId = String(body.jobId || '').trim();
      const date = String(body.date || '').trim();
      const timeSlot = String(body.timeSlot || '').trim();
      const venue = String(body.venue || '').trim();
      const capacity = Math.max(1, parseInt(body.capacity ?? 4, 10) || 4);

      const job = db.jobs.find((j) => j.id === jobId);
      if (!job || !date || !timeSlot || !venue) {
        return sendJson(res, 400, { error: 'Job, date, time slot, and venue are required.' });
      }
      if (!Array.isArray(db.interviewSlots)) db.interviewSlots = [];
      const newSlot = {
        id: `slot-${crypto.randomUUID().slice(0, 8)}`,
        jobId,
        date,
        timeSlot,
        venue,
        capacity,
        bookedApplicationIds: []
      };
      db.interviewSlots.push(newSlot);
      appendAuditLog(db, admin.name, admin.role, 'INTERVIEW_SLOT_CREATED', `Created interview slot ${date} (${timeSlot}) at ${venue} for ${job.company}.`);
      writeDb(db);
      return sendJson(res, 201, { slot: newSlot });
    }

    if (method === 'GET' && pathname === '/api/admin/staff') {
      if (!requireFullAdmin()) return;
      return sendJson(res, 200, {
        staff: db.admins.map(sanitizeAdmin),
        adminSecret: db.settings?.adminSecret || DEFAULT_ADMIN_SECRET
      });
    }

    if (method === 'POST' && pathname === '/api/admin/staff') {
      if (!requireFullAdmin()) return;
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const role = body.role === 'admin' ? 'admin' : 'staff';
      const department = String(body.department || 'ALL').trim();
      const title = String(body.title || (role === 'admin' ? 'Placement Administrator — RIT' : `${department} Placement Coordinator — RIT`)).trim();

      if (!name || !email || password.length < 4) {
        return sendJson(res, 400, { error: 'Name, email, and password (min 4 chars) are required.' });
      }
      if (db.admins.some((a) => a.email.toLowerCase() === email)) {
        return sendJson(res, 409, { error: 'Staff/Admin email already exists.' });
      }
      const newStaff = {
        id: `adm-${crypto.randomUUID().slice(0, 8)}`,
        role,
        department,
        name,
        title,
        email,
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString()
      };
      db.admins.push(newStaff);
      appendAuditLog(db, admin.name, admin.role, 'STAFF_ADDED', `Added ${role.toUpperCase()} account ${name} (${email}, Dept: ${department}).`);
      writeDb(db);
      return sendJson(res, 201, { staffMember: sanitizeAdmin(newStaff) });
    }

    if (method === 'PATCH' && pathname === '/api/admin/secret') {
      if (!requireFullAdmin()) return;
      const body = await readJsonBody(req);
      const newSecret = String(body.adminSecret || '').trim();
      if (newSecret.length < 6) {
        return sendJson(res, 400, { error: 'Admin Secret Key must be at least 6 characters.' });
      }
      if (!db.settings) db.settings = {};
      db.settings.adminSecret = newSecret;
      appendAuditLog(db, admin.name, admin.role, 'ADMIN_SECRET_ROTATED', 'Updated RIT institutional Admin Secret Key.');
      writeDb(db);
      return sendJson(res, 200, { updated: true });
    }

    if (method === 'GET' && pathname === '/api/admin/audit-logs') {
      return sendJson(res, 200, { auditLogs: db.auditLogs || [] });
    }

    if (method === 'GET' && pathname === '/api/admin/reports/export') {
      const type = parsedUrl.searchParams.get('type') || 'shortlist';
      const jobIdFilter = parsedUrl.searchParams.get('jobId') || 'ALL';
      let csv = '';
      let fileName = 'rit-placement-report.csv';

      if (type === 'placement-summary') {
        fileName = 'rit-annual-placement-summary.csv';
        const rows = [
          ['Department', 'Placement %', 'Average LPA', 'Highest LPA'],
          ...(db.collegeStats.branchStats || []).map((b) => [b.branch, b.placedPct, b.avgLpa, b.highestLpa])
        ];
        csv = rows.map((r) => r.map(toCsvCell).join(',')).join('\n');
      } else {
        fileName = 'rit-candidate-shortlist.csv';
        const apps = db.applications.filter((a) => {
          if (jobIdFilter !== 'ALL' && a.jobId !== jobIdFilter) return false;
          const stu = db.students.find((s) => s.id === a.studentId);
          return !stu || isStaffAllowedForStudent(admin, stu.branch);
        });
        const rows = [
          ['Application ID', 'Company', 'Role', 'Student Name', 'Roll Number', 'Branch', 'CGPA', 'Backlogs', 'Eligibility', 'Pipeline Stage', 'Offer LPA', 'Uploaded Resume', 'Admin Remark'],
          ...apps.map((a) => {
            const j = db.jobs.find((x) => x.id === a.jobId);
            const s = db.students.find((x) => x.id === a.studentId);
            return [
              a.id,
              j?.company || '',
              j?.title || '',
              s?.name || '',
              s?.rollNumber || '',
              s?.branch || '',
              s?.cgpa ?? '',
              s?.backlogs ?? '',
              a.eligibility,
              a.pipelineStage || 'Application Review',
              a.offerLpa ?? '',
              a.uploadedResume?.fileName || '',
              a.adminRemark || ''
            ];
          })
        ];
        csv = rows.map((r) => r.map(toCsvCell).join(',')).join('\n');
      }

      appendAuditLog(db, admin.name, admin.role, 'REPORT_EXPORTED', `Exported CSV report (${fileName}).`);
      writeDb(db);
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store'
      });
      return res.end(csv);
    }

    if (method === 'GET' && pathname === '/api/admin/students') {
      const students = db.students
        .filter((s) => isStaffAllowedForStudent(admin, s.branch))
        .map((s) => sanitizeStudent(s));
      return sendJson(res, 200, { students });
    }
  }

  // ---- PROTECTED STUDENT ROUTES ----
  if (pathname.startsWith('/api/student/')) {
    const sess = getSession(req, STUDENT_COOKIE, 'student');
    if (!sess) {
      return sendJson(res, 401, { error: 'Student login session required.' });
    }
    const db = readDb();
    const student = db.students.find((s) => s.id === sess.userId);
    if (!student) return sendJson(res, 401, { error: 'Invalid student session.' });

    if (method === 'GET' && pathname === '/api/student/profile') {
      return sendJson(res, 200, { student: sanitizeStudent(student) });
    }

    if (method === 'PUT' && pathname === '/api/student/resume') {
      const body = await readJsonBody(req);
      if (body.name) student.name = String(body.name).trim();
      if (body.branch) student.branch = String(body.branch).trim();
      if (body.rollNumber) student.rollNumber = String(body.rollNumber).trim().toUpperCase();
      if (body.cgpa !== undefined) {
        student.cgpa = Number(Math.min(10, Math.max(0, Number(body.cgpa))).toFixed(2));
      }
      if (body.backlogs !== undefined) {
        student.backlogs = Math.max(0, parseInt(body.backlogs, 10) || 0);
      }
      if (body.graduationYear !== undefined) {
        student.graduationYear = parseInt(body.graduationYear, 10) || 2026;
      }

      const r = body.resume || body;
      const toArray = (v) =>
        Array.isArray(v)
          ? v.map((x) => String(x).trim()).filter(Boolean)
          : String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

      const allowedTemplates = ['classic', 'sidebar', 'minimal', 'creative'];
      const templateId = allowedTemplates.includes(r.templateId) ? r.templateId : (student.resume.templateId || 'sidebar');
      const accentColor = /^#[0-9a-fA-F]{6}$/.test(String(r.accentColor || '')) ? r.accentColor : (student.resume.accentColor || '#1d4ed8');

      student.resume = {
        templateId,
        accentColor,
        headline: String(r.headline ?? student.resume.headline ?? '').trim(),
        phone: String(r.phone ?? student.resume.phone ?? '').trim(),
        location: String(r.location ?? student.resume.location ?? '').trim(),
        linkedin: String(r.linkedin ?? student.resume.linkedin ?? '').trim(),
        github: String(r.github ?? student.resume.github ?? '').trim(),
        summary: String(r.summary ?? student.resume.summary ?? '').trim(),
        skills: r.skills !== undefined ? toArray(r.skills) : student.resume.skills,
        projects: Array.isArray(r.projects) ? r.projects : student.resume.projects,
        experience: Array.isArray(r.experience) ? r.experience : student.resume.experience,
        certifications: r.certifications !== undefined ? toArray(r.certifications) : student.resume.certifications,
        achievements: r.achievements !== undefined ? toArray(r.achievements) : student.resume.achievements,
        updatedAt: new Date().toISOString()
      };

      for (const app of db.applications) {
        if (app.studentId === student.id && app.eligibility === 'Pending Inspection') {
          app.resumeSnapshot = buildResumeSnapshot(student);
          const job = db.jobs.find((j) => j.id === app.jobId);
          if (job) {
            app.resumeAnalysis = analyzeResumeAgainstJob(job, app.resumeSnapshot, app.uploadedResume);
          }
        }
      }

      writeDb(db);
      return sendJson(res, 200, { student: sanitizeStudent(student) });
    }

    if (method === 'POST' && pathname === '/api/student/analyze-resume') {
      const body = await readJsonBody(req);
      const jobId = String(body.jobId || '').trim();
      const job = db.jobs.find((j) => j.id === jobId);
      if (!job) return sendJson(res, 404, { error: 'Job vacancy not found.' });
      const snap = buildResumeSnapshot(student);
      const analysis = analyzeResumeAgainstJob(job, snap, body.uploadedResume || null);
      return sendJson(res, 200, { analysis });
    }

    if (method === 'POST' && pathname === '/api/student/apply') {
      const body = await readJsonBody(req);
      const jobId = String(body.jobId || '').trim();
      const coverNote = String(body.coverNote || '').trim();
      const job = db.jobs.find((j) => j.id === jobId);
      if (!job) return sendJson(res, 404, { error: 'Job vacancy not found.' });
      if (job.status !== 'Open') return sendJson(res, 400, { error: 'This job vacancy is currently closed.' });

      const validatedResume = validateUploadedResume(body.uploadedResume);
      if (typeof validatedResume === 'string') {
        return sendJson(res, 400, { error: validatedResume });
      }

      const snap = buildResumeSnapshot(student);
      const analysis = analyzeResumeAgainstJob(job, snap, validatedResume);

      const existing = db.applications.find((a) => a.jobId === jobId && a.studentId === student.id);
      if (existing) {
        if (existing.eligibility === 'Pending Inspection') {
          existing.resumeSnapshot = snap;
          existing.uploadedResume = validatedResume;
          existing.resumeAnalysis = analysis;
          existing.coverNote = coverNote;
          existing.appliedAt = new Date().toISOString();
          writeDb(db);
          return sendJson(res, 200, {
            application: {
              ...existing,
              uploadedResume: undefined,
              uploadedResumeMeta: sanitizeUploadedResumeMeta(existing.uploadedResume)
            },
            updated: true
          });
        }
        return sendJson(res, 409, { error: `Already applied. Current inspection status: ${existing.eligibility}.` });
      }

      const newApp = {
        id: `app-${crypto.randomUUID().slice(0, 8)}`,
        jobId,
        studentId: student.id,
        eligibility: 'Pending Inspection',
        pipelineStage: 'Application Review',
        offerLpa: null,
        bookedSlotId: null,
        adminRemark: '',
        coverNote,
        inspectedBy: null,
        inspectedAt: null,
        appliedAt: new Date().toISOString(),
        resumeSnapshot: snap,
        uploadedResume: validatedResume,
        resumeAnalysis: analysis
      };
      db.applications.unshift(newApp);
      appendAuditLog(db, student.name, 'student', 'APPLICATION_SUBMITTED', `Submitted resume (${validatedResume.fileName}) for ${job.company} — ${job.title} (Match: ${analysis.overallScore}%).`);
      writeDb(db);
      return sendJson(res, 201, {
        application: {
          ...newApp,
          uploadedResume: undefined,
          uploadedResumeMeta: sanitizeUploadedResumeMeta(newApp.uploadedResume)
        }
      });
    }

    if (method === 'GET' && pathname === '/api/student/applications') {
      const myApps = db.applications
        .filter((a) => a.studentId === student.id)
        .map((app) => {
          const job = db.jobs.find((j) => j.id === app.jobId);
          const availableSlots = (db.interviewSlots || [])
            .filter((sl) => sl.jobId === app.jobId)
            .map((sl) => ({
              ...sl,
              remainingCapacity: Math.max(0, Number(sl.capacity) - (sl.bookedApplicationIds || []).length),
              isBookedByMe: (sl.bookedApplicationIds || []).includes(app.id)
            }));
          const bookedSlot = availableSlots.find((s) => s.id === app.bookedSlotId) || null;
          return {
            id: app.id,
            jobId: app.jobId,
            studentId: app.studentId,
            eligibility: app.eligibility,
            pipelineStage: app.pipelineStage || 'Application Review',
            offerLpa: app.offerLpa ?? null,
            bookedSlotId: app.bookedSlotId || null,
            bookedSlot,
            availableSlots,
            adminRemark: app.adminRemark,
            coverNote: app.coverNote || '',
            inspectedBy: app.inspectedBy,
            inspectedAt: app.inspectedAt,
            appliedAt: app.appliedAt,
            resumeAnalysis: app.resumeAnalysis || (job ? analyzeResumeAgainstJob(job, app.resumeSnapshot || buildResumeSnapshot(student), null) : null),
            uploadedResumeMeta: sanitizeUploadedResumeMeta(app.uploadedResume),
            job: job ? enrichJob(job, db.applications) : null
          };
        });
      return sendJson(res, 200, { applications: myApps });
    }

    if (method === 'POST' && pathname === '/api/student/book-slot') {
      const body = await readJsonBody(req);
      const applicationId = String(body.applicationId || '').trim();
      const slotId = String(body.slotId || '').trim();

      const app = db.applications.find((a) => a.id === applicationId && a.studentId === student.id);
      if (!app) return sendJson(res, 404, { error: 'Application not found.' });
      if (app.eligibility !== 'Eligible') {
        return sendJson(res, 403, { error: 'Interview slots can only be booked after you are marked Eligible.' });
      }

      const slot = (db.interviewSlots || []).find((s) => s.id === slotId && s.jobId === app.jobId);
      if (!slot) return sendJson(res, 404, { error: 'Interview slot not found for this job.' });
      if (!Array.isArray(slot.bookedApplicationIds)) slot.bookedApplicationIds = [];

      if (slot.bookedApplicationIds.includes(app.id)) {
        return sendJson(res, 200, { booked: true, slot });
      }
      if (slot.bookedApplicationIds.length >= Number(slot.capacity)) {
        return sendJson(res, 409, { error: 'This interview slot is full.' });
      }

      const studentOtherApps = db.applications.filter((a) => a.studentId === student.id && a.id !== app.id && a.bookedSlotId);
      for (const other of studentOtherApps) {
        const otherSlot = (db.interviewSlots || []).find((s) => s.id === other.bookedSlotId);
        if (otherSlot && otherSlot.date === slot.date && otherSlot.timeSlot === slot.timeSlot) {
          return sendJson(res, 409, { error: `Schedule conflict: you already booked ${otherSlot.date} ${otherSlot.timeSlot} for another drive.` });
        }
      }

      if (app.bookedSlotId) {
        const prevSlot = (db.interviewSlots || []).find((s) => s.id === app.bookedSlotId);
        if (prevSlot && Array.isArray(prevSlot.bookedApplicationIds)) {
          prevSlot.bookedApplicationIds = prevSlot.bookedApplicationIds.filter((id) => id !== app.id);
        }
      }

      slot.bookedApplicationIds.push(app.id);
      app.bookedSlotId = slot.id;
      if (app.pipelineStage === 'Application Review' || app.pipelineStage === 'Online Assessment') {
        app.pipelineStage = 'Technical Interview';
      }
      const job = db.jobs.find((j) => j.id === app.jobId);
      appendAuditLog(db, student.name, 'student', 'INTERVIEW_SLOT_BOOKED', `Booked interview slot ${slot.date} ${slot.timeSlot} (${slot.venue}) for ${job?.company || app.jobId}.`);
      writeDb(db);
      return sendJson(res, 200, { booked: true, slot });
    }

    const stuFileMatch = pathname.match(/^\/api\/student\/applications\/([^/]+)\/resume-file$/);
    if (stuFileMatch && method === 'GET') {
      const appId = stuFileMatch[1];
      const app = db.applications.find((a) => a.id === appId && a.studentId === student.id);
      if (!app) return sendJson(res, 404, { error: 'Application not found.' });
      const forceDownload = parsedUrl.searchParams.get('download') === '1';
      return serveUploadedResumeBinary(res, app.uploadedResume, forceDownload);
    }
  }

  return sendJson(res, 404, { error: 'API endpoint not found.' });
}

async function appHandler(req, res) {
  try {
    ensureDb();
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname, parsedUrl);
      return;
    }

    if (pathname === '/' || pathname === '/index.html') {
      return serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
    }
    if (pathname === '/student' || pathname === '/student/') {
      return serveStaticFile(res, path.join(PUBLIC_DIR, 'student.html'));
    }
    if (pathname === '/admin' || pathname === '/admin/') {
      return serveStaticFile(res, path.join(PUBLIC_DIR, 'admin.html'));
    }

    const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(PUBLIC_DIR, safePath);
    if (!fullPath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      return serveStaticFile(res, fullPath);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Page not found');
  } catch (err) {
    if (err.message === 'INVALID_JSON') {
      return sendJson(res, 400, { error: 'Invalid JSON request payload.' });
    }
    if (err.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { error: 'Payload exceeds 4MB limit.' });
    }
    console.error('Server error:', err);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}

function createServer() {
  ensureDb();
  return http.createServer(appHandler);
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`RIT Placement Portal running at http://${HOST}:${PORT}`);
  });
}

module.exports = { createServer, appHandler, readDb, writeDb, DEFAULT_ADMIN_SECRET, PIPELINE_STAGES };
