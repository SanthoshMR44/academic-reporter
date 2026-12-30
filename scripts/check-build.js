const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { CATALOG_FILES, STUDENT_FILES } = require("../backend/utils/jsonStore");

const rootDir = path.resolve(__dirname, "..");

function fail(message) {
  console.error(`[build-check] ERROR: ${message}`);
  process.exit(1);
}

function readJsonChecked(relativePath) {
  const fullPath = path.join(rootDir, relativePath);
  if (!fs.existsSync(fullPath)) fail(`Missing required file: ${relativePath}`);
  try {
    return JSON.parse(fs.readFileSync(fullPath, "utf8"));
  } catch (error) {
    fail(`Invalid JSON in ${relativePath}: ${error.message}`);
  }
}

function main() {
  // 1. Validate required catalog JSON files.
  for (const fileName of CATALOG_FILES) {
    const parsed = readJsonChecked(path.join("data", fileName));
    if (!Array.isArray(parsed)) {
      fail(`Catalog file data/${fileName} must be a JSON array`);
    }
  }

  // 2. Validate question bank integrity.
  const questions = readJsonChecked("data/questions.json");
  const ids = new Set();
  for (const q of questions) {
    if (!q.id || ids.has(q.id)) fail(`Duplicate or missing question id: ${q.id}`);
    ids.add(q.id);
    if (!Array.isArray(q.options) || q.options.length !== 4) {
      fail(`Question ${q.id} must have exactly 4 options`);
    }
    const answerIndex = Number(q.answer);
    if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex > 3) {
      fail(`Question ${q.id} has invalid answer index: ${q.answer}`);
    }
  }

  // 3. Validate frontend files and guard against hardcoded localhost API URLs.
  const requiredFrontend = [
    "frontend/index.html",
    "frontend/login.html",
    "frontend/register.html",
    "frontend/js/app.js",
    "frontend/js/auth-page.js",
    "frontend/css/app.css",
    "frontend/css/auth.css",
    "frontend/css/print.css"
  ];
  for (const rel of requiredFrontend) {
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) fail(`Missing frontend asset: ${rel}`);
    if (rel.endsWith(".js")) {
      const source = fs.readFileSync(full, "utf8");
      if (/https?:\/\/localhost(?::\d+)?\/api/i.test(source) || /https?:\/\/127\.0\.0\.1(?::\d+)?\/api/i.test(source)) {
        fail(`Hardcoded localhost API URL found in ${rel}`);
      }
    }
  }

  // 4. Verify netlify.toml exists and never bundles private student JSON files.
  const tomlPath = path.join(rootDir, "netlify.toml");
  if (!fs.existsSync(tomlPath)) fail("Missing netlify.toml");
  const toml = fs.readFileSync(tomlPath, "utf8");
  for (const studentFile of STUDENT_FILES) {
    if (toml.includes(`data/${studentFile}`)) {
      fail(`netlify.toml must not bundle private student file data/${studentFile}`);
    }
  }
  if (/included_files\s*=\s*\[[^\]]*["']data\/\*\*?["']/m.test(toml)) {
    fail("netlify.toml must explicitly list catalog files instead of globbing all of data/");
  }

  // 5. Syntax-check server, backend, and Netlify function JS files.
  const jsFilesToCheck = [
    "server.js",
    "backend/app.js",
    "backend/middleware/auth.js",
    "backend/utils/jsonStore.js",
    "backend/utils/blobSessionStore.js",
    "backend/utils/storage.js",
    "backend/routes/auth.js",
    "backend/routes/academics.js",
    "backend/routes/exams.js",
    "backend/routes/students.js",
    "netlify/functions/api.mjs",
    "frontend/js/app.js",
    "frontend/js/auth-page.js"
  ];
  for (const rel of jsFilesToCheck) {
    execFileSync(process.execPath, ["--check", path.join(rootDir, rel)], { stdio: "inherit" });
  }

  console.log(`[build-check] OK: ${CATALOG_FILES.size} catalog files, ${questions.length} questions, ${jsFilesToCheck.length} JS files verified.`);
}

main();
