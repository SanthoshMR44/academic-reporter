const express = require("express");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

function catalog(req) {
  return req.app.locals.storage.readCatalog("subjects.json", []);
}

router.get("/schemes", (req, res) => {
  const schemes = [...new Set(catalog(req).map(subject => subject.scheme).filter(Boolean))].sort();
  res.json(schemes);
});

router.get("/branches", (req, res) => {
  res.json(req.app.locals.storage.readCatalog("branches.json", []));
});

router.get("/semesters", (req, res) => {
  res.json(req.app.locals.storage.readCatalog("semesters.json", []));
});

router.get("/subjects", (req, res) => {
  const { scheme, branch, semester, search } = req.query;
  if (semester !== undefined && semester !== "" && (!/^\d+$/.test(String(semester)) || Number(semester) < 1 || Number(semester) > 8)) {
    return res.status(400).json({ error: "Semester must be between 1 and 8" });
  }
  let subjects = catalog(req);
  if (typeof scheme === "string" && scheme) subjects = subjects.filter(subject => subject.scheme === scheme);
  if (typeof branch === "string" && branch) subjects = subjects.filter(subject => subject.branch === branch);
  if (semester) subjects = subjects.filter(subject => Number(subject.semester) === Number(semester));
  if (typeof req.query.subjectId === "string" && req.query.subjectId) subjects = subjects.filter(subject => subject.id === req.query.subjectId);
  if (typeof req.query.module === "string" && req.query.module) {
    subjects = subjects.filter(subject => Array.isArray(subject.modules) && subject.modules.some(module => module.name === req.query.module));
  }
  if (search) {
    const q = String(search).trim().toLowerCase().slice(0, 100);
    subjects = subjects.filter(s =>
      String(s.name || "").toLowerCase().includes(q) ||
      String(s.code || "").toLowerCase().includes(q) ||
      (Array.isArray(s.modules) && s.modules.some(m => String(m.name || "").toLowerCase().includes(q)))
    );
  }
  res.json(subjects);
});

router.get("/subjects/:id", (req, res) => {
  const subject = catalog(req).find(s => s.id === req.params.id);
  if (!subject) return res.status(404).json({ error: "Subject not found" });
  res.json(subject);
});

router.get("/notes", requireAuth, (req, res) => {
  let notes = req.app.locals.storage.readCatalog("notes.json", []);
  if (typeof req.query.subjectId === "string" && req.query.subjectId) notes = notes.filter(note => note.subjectId === req.query.subjectId);
  if (typeof req.query.module === "string" && req.query.module) notes = notes.filter(note => note.module === req.query.module);
  res.json(notes);
});

router.get("/notes/:id", requireAuth, (req, res) => {
  const note = req.app.locals.storage.readCatalog("notes.json", []).find(item => item.id === req.params.id);
  if (!note) return res.status(404).json({ error: "Study material not found" });
  res.json(note);
});

router.get("/questions", requireAuth, (req, res) => {
  const questions = req.app.locals.storage.readCatalog("questions.json", []);
  res.json(questions.map(({ answer, explanation, ...question }) => question));
});

router.get("/weekly/stages", requireAuth, async (req, res, next) => {
  try {
    const storage = req.app.locals.storage;
    const stages = storage.readCatalog("weekly-stages.json", []);
    const results = await storage.getResultsByUser(req.session.user.id);
    const passed = new Set(results
      .filter(result => result.type === "weekly" && result.passed)
      .map(result => Number(result.weeklyStage)));
    let nextIsCurrent = true;
    res.json(stages.map(stage => {
      const completed = nextIsCurrent && passed.has(Number(stage.id));
      const status = completed ? "completed" : nextIsCurrent ? "current" : "locked";
      if (!completed) nextIsCurrent = false;
      return { ...stage, status };
    }));
  } catch (error) {
    next(error);
  }
});

router.get("/skills", requireAuth, async (req, res, next) => {
  try {
    const storage = req.app.locals.storage;
    const skills = storage.readCatalog("skills.json", []);
    const progress = await storage.getSkillProgressByUser(req.session.user.id);
    res.json(skills.map(skill => ({
      ...skill,
      progress: progress.find(item => item.skillId === skill.id)?.status || "Not started"
    })));
  } catch (error) {
    next(error);
  }
});

router.put("/skills/:id/progress", requireAuth, async (req, res, next) => {
  try {
    const storage = req.app.locals.storage;
    const allowed = ["Not started", "In progress", "Completed"];
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) || !allowed.includes(req.body.status)) {
      return res.status(400).json({ error: "Invalid skill status" });
    }
    const skills = storage.readCatalog("skills.json", []);
    const skill = skills.find(item => item.id === req.params.id);
    if (!skill) return res.status(404).json({ error: "Skill not found" });
    await storage.setSkillProgress(req.session.user.id, skill.id, req.body.status);
    res.json({ id: req.params.id, status: req.body.status });
  } catch (error) {
    next(error);
  }
});

router.get("/placement/resources", requireAuth, (req, res) => {
  res.json(req.app.locals.storage.readCatalog("placements.json", []));
});

router.get("/internships", requireAuth, (req, res) => {
  res.json(req.app.locals.storage.readCatalog("internships.json", []));
});

router.get("/analytics/overview", requireAuth, async (req, res, next) => {
  try {
    const storage = req.app.locals.storage;
    const userId = req.session.user.id;
    const [results, marks, progress, stages] = await Promise.all([
      storage.getResultsByUser(userId),
      storage.getMarksByUser(userId),
      storage.getSkillProgressByUser(userId),
      Promise.resolve(storage.readCatalog("weekly-stages.json", []))
    ]);
    const attendance = marks?.attendance ?? null;
    const average = results.length
      ? Math.round(results.reduce((sum, r) => sum + Number(r.percentage || 0), 0) / results.length)
      : null;
    res.json({
      averageScore: average,
      attendance,
      completedAssessments: results.length,
      completedSkills: progress.filter(item => item.status === "Completed").length,
      weeklyProgress: stages.map(stage => ({
        week: `Week ${stage.id}`,
        completed: results.some(result => result.type === "weekly" && Number(result.weeklyStage) === Number(stage.id) && result.passed)
      }))
    });
  } catch (error) {
    next(error);
  }
});

router.get("/analytics/subjects", requireAuth, async (req, res, next) => {
  try {
    const results = await req.app.locals.storage.getResultsByUser(req.session.user.id);
    const subjects = new Map();
    for (const result of results) {
      const name = result.skillName || result.subjectName || "Practice Examination";
      const group = subjects.get(name) || { subjectName: name, assessments: 0, totalPercentage: 0, correct: 0, incorrect: 0 };
      group.assessments += 1;
      group.totalPercentage += Number(result.percentage || 0);
      group.correct += Number(result.correct || 0);
      group.incorrect += Number(result.incorrect || 0);
      subjects.set(name, group);
    }
    res.json([...subjects.values()].map(group => ({
      ...group,
      averagePercentage: Math.round(group.totalPercentage / group.assessments)
    })));
  } catch (error) {
    next(error);
  }
});

router.get("/analytics/progress", requireAuth, async (req, res, next) => {
  try {
    const results = (await req.app.locals.storage.getResultsByUser(req.session.user.id))
      .slice()
      .sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt));
    res.json(results.map((result, index) => ({
      id: result.id,
      label: result.skillName || result.subjectName || `Assessment ${index + 1}`,
      progress: Number(result.percentage || 0),
      submittedAt: result.submittedAt
    })));
  } catch (error) {
    next(error);
  }
});

router.get("/resume", requireAuth, async (req, res, next) => {
  try {
    const resume = await req.app.locals.storage.getResumeByUser(req.session.user.id);
    res.json(resume || null);
  } catch (error) {
    next(error);
  }
});

router.post("/resume", requireAuth, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : null;
    if (!body) return res.status(400).json({ error: "Resume details must be sent as an object" });
    const fields = [
      "name", "title", "email", "phone", "location", "summary", "education", "college", "degree",
      "branch", "graduationYear", "cgpa", "skills", "projects", "projectDescription", "internships",
      "workExperience", "certifications", "achievements", "languages", "linkedin", "github", "portfolio"
    ];
    for (const field of fields) {
      if (body[field] !== undefined && typeof body[field] !== "string") {
        return res.status(400).json({ error: `${field} must be text` });
      }
      if (typeof body[field] === "string" && body[field].length > 5000) {
        return res.status(400).json({ error: `${field} must be 5000 characters or fewer` });
      }
    }
    if (!String(body.name || "").trim() || !String(body.email || "").trim()) {
      return res.status(400).json({ error: "Full name and email are required" });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) {
      return res.status(400).json({ error: "Enter a valid email address" });
    }
    for (const field of ["linkedin", "github", "portfolio"]) {
      if (!body[field]) continue;
      try {
        const url = new URL(body[field]);
        if (!["http:", "https:"].includes(url.protocol)) throw new Error("Unsupported protocol");
      } catch {
        return res.status(400).json({ error: `${field} must be a valid HTTP or HTTPS URL` });
      }
    }
    const resume = Object.fromEntries(fields.filter(field => typeof body[field] === "string").map(field => [field, body[field].trim()]));
    resume.userId = req.session.user.id;
    resume.updatedAt = new Date().toISOString();
    const saved = await req.app.locals.storage.saveResume(req.session.user.id, resume);
    res.json(saved);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
