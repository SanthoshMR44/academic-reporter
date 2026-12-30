const express = require("express");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

router.get("/profile", requireAuth, async (req, res, next) => {
  try {
    const user = await req.app.locals.storage.findUserById(req.session.user.id);
    if (!user) return res.json(req.session.user);
    const { passwordHash, ...safe } = user;
    req.session.user = safe;
    return res.json(safe);
  } catch (error) {
    return next(error);
  }
});

router.put("/profile", requireAuth, async (req, res, next) => {
  try {
    const storage = req.app.locals.storage;
    const allowed = ["name", "college", "branch", "scheme", "semester", "careerGoal"];
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : null;
    if (!body) return res.status(400).json({ error: "Profile details must be sent as an object" });

    for (const field of allowed) {
      if (body[field] !== undefined && typeof body[field] !== "string" && field !== "semester") {
        return res.status(400).json({ error: `${field} must be text` });
      }
      if (typeof body[field] === "string" && body[field].length > 200) {
        return res.status(400).json({ error: `${field} must be 200 characters or fewer` });
      }
    }
    if (body.name !== undefined && !body.name.trim()) {
      return res.status(400).json({ error: "Name cannot be empty" });
    }
    if (body.semester !== undefined && (!Number.isInteger(Number(body.semester)) || Number(body.semester) < 1 || Number(body.semester) > 8)) {
      return res.status(400).json({ error: "Semester must be between 1 and 8" });
    }
    const branches = storage.readCatalog("branches.json", []);
    if (body.branch && !branches.includes(body.branch)) {
      return res.status(400).json({ error: "Choose a branch from the supported list." });
    }
    if (body.scheme && !storage.readCatalog("subjects.json", []).some(subject => subject.scheme === body.scheme)) {
      return res.status(400).json({ error: "That scheme has no catalog entry yet. Choose a scheme represented in the current catalog." });
    }

    const updated = await storage.updateUserProfile(req.session.user.id, current => {
      allowed.forEach(field => {
        if (body[field] !== undefined) {
          current[field] = field === "semester" ? Number(body[field]) : body[field].trim();
        }
      });
      return current;
    });

    if (!updated) return res.status(404).json({ error: "Student not found" });
    const { passwordHash, ...safe } = updated;
    req.session.user = safe;
    return res.json(safe);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
