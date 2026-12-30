# Academic Reporter Modules

## Dashboard
Displays the logged-in student's profile and semester, catalog entries for that semester, saved assessment score and count, skill completion and ordered weekly progress. Empty assessment data is shown as an empty state.

## Academic resources
Loads schemes from the catalog, supported branch labels from `branches.json`, and semesters from the configured semester list. Subject, module, name and code filters update the catalog; unsupported mappings show a clear empty state. Unverified resources are never presented as available PDFs.

## Weekly learning
Provides eight ordered, stage-specific assessments with completed, current and locked states. A stage unlocks only after its own passing assessment is saved. The pass mark is 60%.

## Examinations
Supports scheme, branch, semester, subject, topic, difficulty, question-count and duration selection; question navigation, review marks, server-timed submission, answer review and saved result reopening. The finite local question bank is clearly identified as sample content.

## Analytics
Uses Chart.js and stored examination results. Missing data is shown using default or empty states.

## Skills
Uses local skill-roadmap data and skill-specific MCQs; scores and progress are stored per student.

## Placement
Separates example opportunities from verified career portals. Live eligibility is not claimed.

## Resume
Loads and saves resume fields per student, updates a live preview, and prints only the resume to A4 browser Print/PDF.

## Catalog and data limitations
Only four subject entries are present, all marked unverified and currently limited to CSE. No official codes or downloadable VTU notes are claimed. Schemes are derived from these entries; supported branch labels are configured separately, and semesters 1–8 remain selectable so unsupported combinations can display an empty state. Placement links distinguish sample entries from career portals, and current vacancies are not guaranteed.

The local development mode stores submitted examination results in JSON under `data/` (with in-memory sessions and active exams). In Netlify production, sessions, active exams, rate limits, users, results, skill progress, and resumes are persisted in strongly consistent Netlify Blobs stores using per-account keys and optimistic concurrency (`onlyIfNew` / `onlyIfMatch`).
