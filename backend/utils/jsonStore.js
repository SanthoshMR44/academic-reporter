const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const dataDir = path.join(__dirname, "..", "..", "data");

const CATALOG_FILES = new Set([
  "branches.json",
  "schemes.json",
  "semesters.json",
  "subjects.json",
  "notes.json",
  "questions.json",
  "skills.json",
  "weekly-stages.json",
  "placements.json",
  "internships.json"
]);

const STUDENT_FILES = [
  "users.json",
  "quiz-results.json",
  "skill-progress.json",
  "resumes.json",
  "marks.json",
  "attendance.json"
];

const fileLocks = new Map();

function resolveDataDir() {
  if (fs.existsSync(dataDir)) return dataDir;
  const cwdDataDir = path.resolve(process.cwd(), "data");
  if (fs.existsSync(cwdDataDir)) return cwdDataDir;
  return dataDir;
}

function readJson(fileName, fallback = []) {
  const dir = resolveDataDir();
  const filePath = path.join(dir, path.basename(fileName));
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw new Error(`Unable to read ${fileName}: ${error.message}`, { cause: error });
    }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2));
    return structuredClone(fallback);
  }
}

function readCatalogJson(fileName, fallback = []) {
  const safeName = path.basename(fileName);
  if (!CATALOG_FILES.has(safeName)) {
    throw new Error(`Unknown catalog file: ${fileName}`);
  }
  const filePath = path.join(resolveDataDir(), safeName);
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return structuredClone(fallback);
    throw new Error(`Unable to read catalog file ${safeName}: ${error.message}`, { cause: error });
  }
}

function writeJson(fileName, data) {
  const dir = resolveDataDir();
  const filePath = path.join(dir, path.basename(fileName));
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), { flag: "wx" });
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    throw new Error(`Unable to save ${fileName}: ${error.message}`, { cause: error });
  }
  return data;
}

async function withFileLock(lockName, operation) {
  const previous = fileLocks.get(lockName) || Promise.resolve();
  let release;
  const current = new Promise(resolve => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  fileLocks.set(lockName, chained);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (fileLocks.get(lockName) === chained) {
      fileLocks.delete(lockName);
    }
  }
}

module.exports = {
  CATALOG_FILES,
  STUDENT_FILES,
  resolveDataDir,
  readJson,
  readCatalogJson,
  writeJson,
  withFileLock
};
