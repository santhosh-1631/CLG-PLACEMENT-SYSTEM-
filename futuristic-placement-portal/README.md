# RIT Campus Placement Portal

A full-stack, zero-dependency Node.js web application built for **RIT Training & Placement Cell** with unified institutional login routing, role-based access control (Student, Staff Coordinator, and Full Admin), Cloudflare Turnstile human verification, multi-template colored Resume Builder, mandatory per-job resume uploads, AI resume-to-JD analysis, company–college hiring history, interview slot scheduling, immutable audit logs, and CSV exports.

---

## Project Folder Structure

```text
futuristic-placement-portal/
├── api/
│   └── index.js                 # Vercel Serverless Function entrypoint
├── data/                        # Local persistent JSON database (auto-created on first run)
├── public/
│   ├── index.html               # Unified RIT Home, Animated Placement Stats & Email-Routed Login
│   ├── student.html             # Student Portal (Job Radar, Colored Resume Builder, Interview Slots)
│   ├── admin.html               # Admin & Staff Console (Inspection, Drives, Slots, Audit Logs, RBAC)
│   ├── css/
│   │   └── styles.css           # Professional institutional theme + multi-template resume CSS
│   └── js/
│       ├── landing.js           # Animated placement telemetry, Turnstile integration & email routing
│       ├── student.js           # OTP registration, colored resume templates, PDF export & apply flow
│       └── admin.js             # Resume PDF viewer, eligibility/pipeline manager, slots & CSV exports
├── test/
│   └── smoke.test.js            # Automated end-to-end API & workflow tests
├── server.js                    # Core Node.js HTTP server & REST API (stateless HMAC auth)
├── vercel.json                  # Vercel static + serverless routing configuration
├── package.json
├── .env.example
└── README.md
```

---

## Core Features

1. **Unified Institutional Homepage & Auto-Routed Login**
   - Single homepage (`/`) with live animated placement metrics (94.8% placement rate, 48.5 LPA highest package, 12.6 LPA average package, department-wise bars, 4-year trajectory chart, and live campus feed).
   - Signing in with an `@rit.edu` email automatically redirects **Students** to `/student` and **Admin / Staff** (with Admin Secret Key verification) to `/admin`.
   - Clicking **Logout** from either portal destroys the session and redirects back to `/` (RIT Home).
2. **Cloudflare Turnstile Human Verification**
   - Integrated on the unified login, Student portal login/registration, and Admin/Staff login forms.
   - Uses Cloudflare's official test Site Key out of the box locally; add `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in Vercel for live siteverify enforcement.
3. **`@rit.edu` Domain & OTP Verification**
   - New student registrations are restricted to `@rit.edu` emails and verified via a stateless 6-digit HMAC OTP challenge.
4. **Innovative Colored Resume Builder (4 Designer Templates)**
   - **Templates:** *Modern Split Sidebar*, *Executive Classic*, *Tech Minimalist Grid*, and *Creative Bold Accent*.
   - **Color Themes:** Custom accent color swatches (`Royal Cobalt`, `Emerald Teal`, `Deep Navy`, `Indigo`, `Burgundy`) + live ATS Resume Strength Meter + PDF export (`Print / Export PDF`).
5. **Mandatory Resume Upload & Company–RIT Relationship Insights**
   - While applying for a job, students view that company's historical relationship with RIT (**Highest Salary Pick**, **Average LPA at RIT**, **Recruiting %**, **Placement Cell Recommendation**, and **Past Years Hiring Table**), run a **Smart Resume Match Analyzer**, and upload a fresh `.pdf`/`.doc`/`.docx` resume for every submission.
6. **Admin & Staff Console (RBAC, Pipeline, Slots, Audit & CSV)**
   - **Full Admin (`admin@rit.edu`):** Post/delete drives, manage department-scoped Staff Coordinators, rotate `ADMIN_SECRET`, inspect PDFs inline, update multi-stage pipelines, view audit logs, and export CSV reports.
   - **Staff Coordinator (`staff@rit.edu`):** Scoped to their assigned department (`CSE`).

---

## Demo Credentials

- **Student:** `aarav.sharma@rit.edu` / `student123` (also `diya.nair@rit.edu`, `rohan.kulkarni@rit.edu`)
- **Full Admin:** `admin@rit.edu` / `admin123` + Admin Secret: `RIT-ADMIN-2026`
- **Staff Coordinator (CSE):** `staff@rit.edu` / `staff123` + Admin Secret: `RIT-ADMIN-2026`

---

## Running Locally

Requires Node.js 18+ (tested on Node 24):

```bash
npm start
```

Open `http://127.0.0.1:3000` in your browser.

Run automated smoke tests:

```bash
npm test
```

---

## Deploying to Vercel

1. Push this project folder to a GitHub/GitLab/Bitbucket repository (or install Vercel CLI: `npm i -g vercel`).
2. Import the project in **Vercel** (Framework Preset: **Other**; Output Directory: `public` or leave default with `vercel.json`).
3. Set Environment Variables in **Vercel Project Settings -> Environment Variables**:
   - `SESSION_SECRET`: a strong random string
   - `ADMIN_SECRET`: e.g. `RIT-ADMIN-2026` (or your custom secret)
   - `TURNSTILE_SITE_KEY`: your Cloudflare Turnstile Site Key
   - `TURNSTILE_SECRET_KEY`: your Cloudflare Turnstile Secret Key
   - `TURNSTILE_REQUIRE_LIVE`: `true`
4. Deploy (`vercel --prod` or push to `main`).
   - *Note on Vercel Persistence:* On Vercel Serverless, `/tmp` is used for writable state during warm invocations. For permanent multi-instance persistence in production, connect a managed database (e.g., Vercel Postgres / Neon / Supabase).
