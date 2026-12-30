# Academic Reporter

**Learn Smart | Track Progress | Build Skills | Achieve Success**

Academic Reporter is an integrated academic learning, student progress tracking, and placement preparation platform for engineering students. It brings structured semester-wise resource discovery, timed MCQ examinations, weekly learning stages, skill development roadmaps, performance analytics, and a printable resume builder into one focused web application.

## Features

- **Student authentication & profile**: Registration, login, logout, bcrypt password hashing, session fixation protection, durable login/registration rate limiting, and profile preferences (college, branch, scheme, semester, career goal).
- **Responsive dashboard & semester roadmap**: Semester-aware overview showing catalog subjects, completed assessments, average score, weekly roadmap progress, skill completion, and recent activity.
- **Academic Notes Library**: API-driven filtering across scheme, branch, semester, subject, module, and keyword search with clear verification and availability labels.
- **Timed MCQ examinations**: Randomized question and option ordering, rotation away from recently seen questions, timer, question navigator, review marks, server-side evaluation, idempotent submission, and saved answer reviews.
- **Weekly assessments**: Eight ordered, stage-specific assessments with `completed`, `current`, and `locked` progression (60% pass mark).
- **Skills development**: Ten engineering skill roadmaps with linked MCQ assessments and persistent per-student progress tracking.
- **Performance analytics**: Subject-wise average scores, score trend chart, answer breakdown doughnut chart, reopenable result history, and CSV report export (powered by Chart.js).
- **Placement preparation**: Categorized aptitude, technical interview, and coding outlines alongside clearly labeled example opportunities and verified career portal links.
- **Resume builder**: Live preview editor with URL validation, persistent per-student storage, and A4 Print / Save as PDF formatting.
- **Dual-mode persistence**: Uses local JSON files (`data/*.json`) during local development and **Netlify Blobs** (with strong consistency and atomic conditional writes) in Netlify production — no MongoDB or Docker required.

## Technology Stack

- **Frontend**: HTML5, CSS3, Vanilla JavaScript, Chart.js, Lucide Icons
- **Backend**: Node.js (22.12+), Express 5, `express-session`, `bcryptjs`, `serverless-http`
- **Persistence**: Netlify Blobs (`@netlify/blobs`) in production; atomic local JSON store (`backend/utils/jsonStore.js`) in local development
- **Deployment**: GitHub + Netlify (static CDN frontend + Netlify Functions backend + same-origin `/api/*` redirects)

## Project Structure

```text
Academic Reporter/
├── backend/
│   ├── app.js                    # Shared Express application factory (local + serverless)
│   ├── middleware/
│   │   └── auth.js               # Session cookie configuration, auth guard, client IP helper
│   ├── routes/
│   │   ├── academics.js          # Catalog, notes, weekly stages, skills, analytics, resume
│   │   ├── auth.js               # Register, login, logout, current user
│   │   ├── exams.js              # Exam options, start, submit, history, result review
│   │   └── students.js           # Profile read/update
│   └── utils/
│       ├── blobSessionStore.js   # Netlify Blobs express-session store
│       ├── jsonStore.js          # Atomic local JSON store & catalog allowlist
│       └── storage.js            # Unified storage layer (Netlify Blobs / local JSON)
├── data/                         # Public read-only catalog JSON (student data files are gitignored)
├── docs/
│   └── modules.md                # Module-level notes and limitations
├── frontend/
│   ├── css/                      # app.css, auth.css, print.css
│   ├── js/                       # app.js, auth-page.js
│   ├── index.html                # Authenticated SPA dashboard shell
│   ├── login.html                # Sign-in page
│   └── register.html             # Registration page
├── netlify/
│   └── functions/
│       └── api.mjs               # Netlify Function v2 handler (Web Request/Response + serverless-http)
├── scripts/
│   └── check-build.js            # Build verification (catalog JSON, question bank, JS syntax, config)
├── test/
│   └── app.test.js               # Automated API, persistence, concurrency, and security tests
├── .env.example                  # Environment variable template (placeholders only)
├── .gitignore                    # Excludes node_modules, .env, logs, and private student JSON
├── netlify.toml                  # Netlify build, redirects, headers, and function bundling config
├── package.json                  # Scripts and minimal dependencies
├── server.js                     # Local development server entry point
└── README.md
```

## Installation

**Requirements**: Node.js 22.12 or newer and npm.

```bash
git clone <your-github-repo-url>
cd academic-reporter
npm install
```

## Local Development

1. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
   (On Windows PowerShell: `Copy-Item .env.example .env`)
2. Start the development server:
   ```bash
   npm run dev
   ```
   Or standard start:
   ```bash
   npm start
   ```
3. Open `http://localhost:3000`.
4. Register a student account on `/register.html` (there are no pre-seeded accounts).

### Available Scripts

| Script | Description |
| --- | --- |
| `npm start` | Start the local Express server |
| `npm run dev` | Start the local server with `--watch` auto-reload |
| `npm run build` | Validate catalog JSON, question bank integrity, JS syntax, and Netlify bundling rules |
| `npm test` | Run automated unit/integration tests (`node --test`) |
| `npm run netlify:dev` | Run frontend + Netlify Functions locally via Netlify CLI |
| `npm run deploy:check` | Run both build validation and automated tests |

## Environment Variables

Configure these in `.env` locally (never commit `.env`) or in **Netlify → Site configuration → Environment variables** for production:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `PORT` | Local only | `3000` | Port for `server.js` |
| `NODE_ENV` | Production | `development` | Set to `production` in production environments |
| `SESSION_SECRET` | **Yes (production)** | Random per local boot | Long random secret (24+ chars) used to sign session cookies. Placeholder value is rejected in production. |
| `STORAGE_MODE` | No | Auto-detect | Optional override: `local` or `blobs`. Deployed Netlify Functions always require `blobs`. |
| `ALLOWED_ORIGINS` | No | Empty | Comma-separated extra origins if calling the API cross-origin (not required on same-origin Netlify). |

Generate a strong `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Netlify Deployment

Recommended workflow: **GitHub repository → Netlify → Automatic deployment**.

1. Push this repository to GitHub (confirm `node_modules/`, `.env`, and private `data/*.json` student files are ignored).
2. In Netlify, choose **Add new site → Import an existing project → GitHub** and select this repository.
3. Netlify reads `netlify.toml` automatically:
   - **Build command**: `npm run build`
   - **Publish directory**: `frontend`
   - **Functions directory**: `netlify/functions`
   - **Node version**: `22`
4. Add `SESSION_SECRET` (and optionally `NODE_ENV=production`) under **Site configuration → Environment variables**.
5. Trigger a deploy.
6. Verify `https://<your-site>.netlify.app/api/health` returns `{"status":"ok","storage":"blobs",...}`.

### Production Persistence (Netlify Blobs)

In production, all student-generated and runtime state is stored in strongly consistent **Netlify Blobs** stores (no MongoDB, Docker, or temporary local files):

- `academic-users`: student records keyed by ID + atomic `onlyIfNew` email index
- `academic-sessions`: `express-session` store (SHA-256-hashed session IDs)
- `academic-exam-sessions`: active MCQ exams in progress (atomic submission claim prevents double submits across containers)
- `academic-results`: submitted examination results isolated per user ID
- `academic-skills`: skill progress isolated per user ID
- `academic-resumes`: student resumes isolated per user ID
- `academic-marks`: optional per-user marks/attendance records
- `academic-rate-limits`: durable login and registration rate-limit buckets

All updates use optimistic concurrency control (`onlyIfMatch` ETag retries) to avoid lost updates during simultaneous requests.

Only public read-only catalog JSON files (`branches.json`, `schemes.json`, `semesters.json`, `subjects.json`, `notes.json`, `questions.json`, `skills.json`, `weekly-stages.json`, `placements.json`, `internships.json`) are listed in `netlify.toml` `included_files`.

## GitHub Repository Guidelines

- **Suggested repository description**: `Academic Reporter — Engineering student learning workspace with timed MCQ exams, analytics, skill roadmaps, placement prep, and resume builder (Express + Netlify Blobs).`
- **Suggested GitHub topics**: `education`, `edtech`, `express`, `netlify`, `netlify-blobs`, `netlify-functions`, `vanilla-javascript`, `engineering-students`, `resume-builder`, `mcq-exam`
- Never commit `.env`, `node_modules/`, credentials, logs, or personal student data files (`data/users.json`, `data/quiz-results.json`, `data/skill-progress.json`, `data/resumes.json`, `data/marks.json`, `data/attendance.json`).

## Known Limitations

- The subject catalog currently contains four unverified CSE demo entries across schemes 2021, 2022, and 2025. Verify mappings against the official [VTU Scheme & Syllabus](https://vtu.ac.in/en/b-e-scheme-syllabus/) before academic use.
- The local question bank has 10 subject questions and 24 skill questions; Hard-difficulty and aptitude-specific questions are not yet populated.
- Study PDFs are not redistributed; unavailable notes display explicit status notices alongside reference links ([VTU](https://vtu.ac.in/en/b-e-scheme-syllabus/), [VTU Circle](https://vtucircle.com/)).
- Live internship vacancies are not automatically monitored.
- Resume and result PDF exports use browser Print / Save as PDF rather than server-side PDF generation.
- Netlify Blobs is a key-value/object store without relational SQL joins or ad-hoc cross-user reporting queries; if multi-user admin reporting or full-text search is needed later, consider migrating to a managed SQL database (e.g., PostgreSQL / Neon / Turso).
- Free-tier Netlify accounts share a monthly credit pool across functions, bandwidth, and Blobs operations.
