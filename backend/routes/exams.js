const express = require("express");
const { randomUUID } = require("crypto");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
const allowedDifficulties = new Set(["Easy", "Medium", "Hard"]);
const maxDurationMinutes = 60;
const examLifetimeMs = 2 * 60 * 60 * 1000;

function shuffle(items) {
  const shuffled = items.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function matchingQuestions(storage, filters) {
  const questions = storage.readCatalog("questions.json", []);
  const subjects = storage.readCatalog("subjects.json", []);
  return questions.filter(question => {
    if (filters.subjectId && question.subjectId !== filters.subjectId) return false;
    if (filters.skillId && question.skillId !== filters.skillId) return false;
    if (filters.weeklyStage && Number(question.weeklyStage) !== filters.weeklyStage) return false;
    if (filters.topic && question.topic !== filters.topic) return false;
    if (filters.difficulty && filters.difficulty !== "Any" && question.difficulty !== filters.difficulty) return false;
    if (filters.scheme || filters.branch || filters.semester) {
      const subject = subjects.find(item => item.id === question.subjectId);
      if (!subject) return false;
      if (filters.scheme && subject.scheme !== filters.scheme) return false;
      if (filters.branch && subject.branch !== filters.branch) return false;
      if (filters.semester && Number(subject.semester) !== filters.semester) return false;
    }
    return true;
  });
}

function nextWeeklyStage(stages, results) {
  const passed = new Set(results
    .filter(result => result.type === "weekly" && result.passed)
    .map(result => Number(result.weeklyStage)));
  return stages.find(stage => !passed.has(Number(stage.id)));
}

router.get("/options", requireAuth, (req, res) => {
  const storage = req.app.locals.storage;
  const semester = req.query.semester === undefined || req.query.semester === "" ? 0 : Number(req.query.semester);
  const weeklyStage = req.query.weeklyStage === undefined || req.query.weeklyStage === "" ? 0 : Number(req.query.weeklyStage);
  if (semester && (!Number.isInteger(semester) || semester < 1 || semester > 8)) {
    return res.status(400).json({ error: "Semester must be between 1 and 8" });
  }
  if (weeklyStage && !Number.isInteger(weeklyStage)) {
    return res.status(400).json({ error: "Weekly assessment stage is invalid" });
  }
  const filters = {
    subjectId: typeof req.query.subjectId === "string" ? req.query.subjectId : "",
    skillId: typeof req.query.skillId === "string" ? req.query.skillId : "",
    topic: typeof req.query.topic === "string" ? req.query.topic : "",
    difficulty: typeof req.query.difficulty === "string" ? req.query.difficulty : "Any",
    scheme: typeof req.query.scheme === "string" ? req.query.scheme : "",
    branch: typeof req.query.branch === "string" ? req.query.branch : "",
    semester,
    weeklyStage
  };
  if (filters.difficulty !== "Any" && !allowedDifficulties.has(filters.difficulty)) {
    return res.status(400).json({ error: "Difficulty must be Easy, Medium, Hard, or Any" });
  }
  const questions = matchingQuestions(storage, filters);
  const baseQuestions = matchingQuestions(storage, { ...filters, topic: "", difficulty: "Any" });
  const topics = [...new Set(baseQuestions.map(question => question.topic).filter(Boolean))].sort();
  const difficulties = [...new Set(baseQuestions.map(question => question.difficulty).filter(value => allowedDifficulties.has(value)))].sort();
  res.json({ available: questions.length, topics, difficulties });
});

router.post("/start", requireAuth, async (req, res, next) => {
  try {
    const storage = req.app.locals.storage;
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const subjectId = typeof body.subjectId === "string" ? body.subjectId : "";
    const skillId = typeof body.skillId === "string" ? body.skillId : "";
    const topic = typeof body.topic === "string" ? body.topic : "";
    const difficulty = typeof body.difficulty === "string" ? body.difficulty : "Any";
    const count = Number(body.count);
    const durationMinutes = Number(body.durationMinutes);
    const weeklyStage = body.weeklyStage === undefined ? 0 : Number(body.weeklyStage);
    const weekly = body.weekly === true;
    const scheme = typeof body.scheme === "string" ? body.scheme : "";
    const branch = typeof body.branch === "string" ? body.branch : "";
    const semester = body.semester === undefined || body.semester === "" ? 0 : Number(body.semester);

    if (!Number.isInteger(count) || count < 1 || count > 50) {
      return res.status(400).json({ error: "Choose between 1 and 50 questions" });
    }
    if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > maxDurationMinutes) {
      return res.status(400).json({ error: `Duration must be between 1 and ${maxDurationMinutes} minutes` });
    }
    if (difficulty !== "Any" && !allowedDifficulties.has(difficulty)) {
      return res.status(400).json({ error: "Difficulty must be Easy, Medium, Hard, or Any" });
    }
    if (semester && (!Number.isInteger(semester) || semester < 1 || semester > 8)) {
      return res.status(400).json({ error: "Semester must be between 1 and 8" });
    }
    if (subjectId && skillId) {
      return res.status(400).json({ error: "Choose a subject or a skill assessment, not both" });
    }
    if (weekly !== Boolean(weeklyStage) || (weeklyStage && !Number.isInteger(weeklyStage))) {
      return res.status(400).json({ error: "A weekly assessment must have a valid stage" });
    }

    const stages = storage.readCatalog("weekly-stages.json", []);
    const userResults = await storage.getResultsByUser(req.session.user.id);
    if (weekly) {
      const stage = stages.find(item => Number(item.id) === weeklyStage);
      if (!stage) return res.status(400).json({ error: "Weekly assessment stage is invalid" });
      if (skillId !== stage.skillId) return res.status(400).json({ error: "Weekly stage does not match its assigned skill" });
      const expected = nextWeeklyStage(stages, userResults);
      if (!expected || Number(expected.id) !== weeklyStage) {
        return res.status(409).json({ error: expected ? `Complete Week ${expected.id} before starting this stage` : "All weekly stages are complete" });
      }
    }

    const questions = matchingQuestions(storage, { subjectId, skillId, topic, difficulty, scheme, branch, semester, weeklyStage });
    if (!questions.length) {
      return res.status(404).json({ error: "No questions match those selections. Change the subject, topic, or difficulty." });
    }
    if (count > questions.length) {
      return res.status(400).json({
        error: `Only ${questions.length} question${questions.length === 1 ? "" : "s"} available for these selections. Choose a valid question count.`,
        available: questions.length
      });
    }
    for (const question of questions) {
      if (!Array.isArray(question.options) || question.options.length !== 4 ||
        !Number.isInteger(Number(question.answer)) || Number(question.answer) < 0 || Number(question.answer) > 3) {
        return res.status(500).json({ error: `Question bank entry ${question.id || "(unknown)"} is invalid` });
      }
    }

    const previousResults = userResults.slice(-10);
    const recentlySeen = new Set(previousResults.flatMap(result => (result.details || []).map(detail => detail.id)));
    const unseenQuestions = questions.filter(question => !recentlySeen.has(question.id));
    const selectedQuestions = shuffle(unseenQuestions.length >= count ? unseenQuestions : questions).slice(0, count);
    const examQuestions = selectedQuestions.map(question => {
      const order = shuffle([0, 1, 2, 3]);
      return {
        id: question.id,
        question: question.question,
        topic: question.topic,
        options: order.map(index => question.options[index]),
        correctIndex: order.indexOf(Number(question.answer)),
        explanation: question.explanation,
        skillId: question.skillId || ""
      };
    });

    const sessionId = `EXAM-${randomUUID()}`;
    const subjects = storage.readCatalog("subjects.json", []);
    const skills = storage.readCatalog("skills.json", []);
    const subject = subjects.find(item => item.id === subjectId);
    const skill = skills.find(item => item.id === skillId);
    const safeQuestions = examQuestions.map(({ correctIndex, explanation, ...question }) => question);
    const startedAt = Date.now();

    await storage.createExamSession(sessionId, {
      userId: req.session.user.id,
      questions: examQuestions,
      weekly,
      weeklyStage,
      skillId,
      subjectName: subject?.name || skill?.name || "Practice Examination",
      startedAt,
      durationSeconds: durationMinutes * 60
    }, examLifetimeMs);

    return res.json({
      sessionId,
      questions: safeQuestions,
      startedAt: new Date(startedAt).toISOString(),
      durationSeconds: durationMinutes * 60
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/submit", requireAuth, async (req, res, next) => {
  try {
    const storage = req.app.locals.storage;
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const { sessionId } = body;
    if (typeof sessionId !== "string" || !sessionId) {
      return res.status(404).json({ error: "Examination session not found or already submitted" });
    }

    const now = Date.now();
    const claim = await storage.claimExamSession(sessionId, req.session.user.id, now);
    if (!claim.ok) {
      if (claim.reason === "expired") {
        await storage.deleteExamSession(sessionId);
        return res.status(410).json({ error: "Examination session expired. Start a new assessment." });
      }
      if (claim.reason === "in_progress") {
        return res.status(409).json({ error: "Examination submission is already in progress. Please wait." });
      }
      return res.status(404).json({ error: "Examination session not found or already submitted" });
    }

    const exam = claim.exam;
    const answers = body.answers && typeof body.answers === "object" && !Array.isArray(body.answers) ? body.answers : {};
    for (const [id, value] of Object.entries(answers)) {
      const question = exam.questions.find(item => item.id === id);
      if (!question || !Number.isInteger(value) || value < 0 || value > 3) {
        await storage.releaseExamSession(sessionId);
        return res.status(400).json({ error: "One or more submitted answers are invalid" });
      }
    }

    const timedOut = now - exam.startedAt >= exam.durationSeconds * 1000;
    const effectiveAnswers = timedOut ? {} : answers;
    const details = exam.questions.map(question => {
      const hasAnswer = Object.prototype.hasOwnProperty.call(effectiveAnswers, question.id);
      const selected = hasAnswer ? effectiveAnswers[question.id] : null;
      const correct = hasAnswer && selected === question.correctIndex;
      return {
        id: question.id,
        question: question.question,
        selected,
        selectedAnswerText: hasAnswer ? question.options[selected] : null,
        correctAnswer: question.correctIndex,
        correctAnswerText: question.options[question.correctIndex],
        options: question.options,
        explanation: question.explanation,
        topic: question.topic,
        correct,
        unanswered: !hasAnswer
      };
    });
    const correct = details.filter(detail => detail.correct).length;
    const total = details.length;
    const unanswered = details.filter(detail => detail.unanswered).length;
    const percentage = total ? Math.round((correct / total) * 100) : 0;
    const skill = storage.readCatalog("skills.json", []).find(item => item.id === exam.skillId);
    const result = {
      id: sessionId,
      userId: req.session.user.id,
      subjectName: exam.subjectName,
      skillId: exam.skillId || undefined,
      skillName: skill?.name,
      weeklyStage: exam.weekly ? exam.weeklyStage : undefined,
      type: exam.weekly ? "weekly" : exam.skillId ? "skill" : "practice",
      total,
      correct,
      incorrect: total - correct - unanswered,
      unanswered,
      percentage,
      passed: percentage >= 60,
      timeTaken: Math.min(exam.durationSeconds, Math.max(0, Math.floor((now - exam.startedAt) / 1000))),
      timedOut,
      submittedAt: new Date(now).toISOString(),
      details
    };

    let saved;
    try {
      saved = await storage.appendResultIdempotent(req.session.user.id, result);
      if (exam.skillId && !exam.weekly) {
        const passedSkillAssessment = saved.userResults.some(item =>
          item.type === "skill" && item.skillId === exam.skillId && item.passed
        );
        await storage.setSkillProgress(req.session.user.id, exam.skillId, currentStatus =>
          passedSkillAssessment || currentStatus === "Completed" ? "Completed" : "In progress"
        );
      }
    } catch (persistError) {
      await storage.releaseExamSession(sessionId);
      throw persistError;
    }

    await storage.deleteExamSession(sessionId);
    return res.json(saved.result);
  } catch (error) {
    return next(error);
  }
});

router.get("/history", requireAuth, async (req, res, next) => {
  try {
    const results = (await req.app.locals.storage.getResultsByUser(req.session.user.id))
      .slice()
      .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
    res.json(results);
  } catch (error) {
    next(error);
  }
});

router.get("/results/:id", requireAuth, async (req, res, next) => {
  try {
    const results = await req.app.locals.storage.getResultsByUser(req.session.user.id);
    const result = results.find(item => item.id === req.params.id);
    if (!result) return res.status(404).json({ error: "Result not found" });
    res.json(result);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
