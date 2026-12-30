const express = require("express");
const bcrypt = require("bcryptjs");
const {
  SESSION_COOKIE_NAME,
  requireAuth,
  getSessionCookieOptions,
  getClientIp
} = require("../middleware/auth");

const router = express.Router();

const LOGIN_EMAIL_MAX_ATTEMPTS = 5;
const LOGIN_IP_MAX_ATTEMPTS = 25;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const REGISTER_IP_MAX_ATTEMPTS = 15;
const REGISTER_WINDOW_MS = 60 * 60 * 1000;

function publicUser(user) {
  const { passwordHash, ...safe } = user;
  return safe;
}

function establishSession(req, user) {
  return new Promise((resolve, reject) => {
    req.session.regenerate(error => {
      if (error) return reject(error);
      req.session.user = publicUser(user);
      resolve(req.session.user);
    });
  });
}

router.post("/register", async (req, res, next) => {
  try {
    const storage = req.app.locals.storage;
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const { name, email, password, confirmPassword } = body;

    if (typeof name !== "string" || typeof email !== "string" || typeof password !== "string" || !name.trim() || !email.trim()) {
      return res.status(400).json({ error: "Name, email and password are required" });
    }
    if (name.trim().length > 100) {
      return res.status(400).json({ error: "Name must be 100 characters or fewer" });
    }
    if (email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: "Enter a valid email address" });
    }
    if (password.length < 6 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ error: "Password must be 6 characters or more and no longer than 72 bytes" });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ error: "Passwords do not match" });
    }

    const ipBucket = `register-ip:${getClientIp(req)}`;
    const ipLimit = await storage.checkRateLimit(ipBucket);
    if (ipLimit.blocked) {
      return res.status(429).json({ error: "Too many registrations from this network. Try again later." });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await storage.findUserByEmail(normalizedEmail);
    if (existing) {
      return res.status(409).json({ error: "An account already exists for this email" });
    }

    const user = {
      id: `USR-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: name.trim(),
      email: normalizedEmail,
      passwordHash: await bcrypt.hash(password, 10),
      usn: "",
      college: "",
      branch: "",
      scheme: "",
      semester: 1,
      role: "student",
      careerGoal: "",
      createdAt: new Date().toISOString()
    };

    const outcome = await storage.createUser(user);
    if (!outcome.created) {
      return res.status(409).json({ error: "An account already exists for this email" });
    }

    await storage.recordRateLimitAttempt(ipBucket, REGISTER_IP_MAX_ATTEMPTS, REGISTER_WINDOW_MS);
    const sessionUser = await establishSession(req, outcome.user);
    if (req.is("application/x-www-form-urlencoded")) return res.redirect("/index.html");
    return res.status(201).json({ user: sessionUser });
  } catch (error) {
    return next(error);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const storage = req.app.locals.storage;
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const { email, password } = body;

    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const emailBucket = `login-email:${normalizedEmail}`;
    const ipBucket = `login-ip:${getClientIp(req)}`;

    const [emailLimit, ipLimit] = await Promise.all([
      storage.checkRateLimit(emailBucket),
      storage.checkRateLimit(ipBucket)
    ]);
    if (emailLimit.blocked || ipLimit.blocked) {
      return res.status(429).json({ error: "Too many attempts. Try again later." });
    }

    if (Buffer.byteLength(password, "utf8") > 72) {
      await Promise.all([
        storage.recordRateLimitAttempt(emailBucket, LOGIN_EMAIL_MAX_ATTEMPTS, LOGIN_WINDOW_MS),
        storage.recordRateLimitAttempt(ipBucket, LOGIN_IP_MAX_ATTEMPTS, LOGIN_WINDOW_MS)
      ]);
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const user = await storage.findUserByEmail(normalizedEmail);
    const passwordMatches = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!user || !passwordMatches) {
      await Promise.all([
        storage.recordRateLimitAttempt(emailBucket, LOGIN_EMAIL_MAX_ATTEMPTS, LOGIN_WINDOW_MS),
        storage.recordRateLimitAttempt(ipBucket, LOGIN_IP_MAX_ATTEMPTS, LOGIN_WINDOW_MS)
      ]);
      return res.status(401).json({ error: "Invalid email or password" });
    }

    await storage.clearRateLimit(emailBucket);
    const sessionUser = await establishSession(req, user);
    if (req.is("application/x-www-form-urlencoded")) return res.redirect("/index.html");
    return res.json({ user: sessionUser });
  } catch (error) {
    return next(error);
  }
});

router.post("/logout", (req, res) => {
  const isProduction = Boolean(req.app.locals.isProduction);
  const cookieOptions = getSessionCookieOptions(isProduction);
  const clearOptions = {
    path: cookieOptions.path,
    httpOnly: cookieOptions.httpOnly,
    sameSite: cookieOptions.sameSite,
    secure: cookieOptions.secure
  };
  req.session.destroy(error => {
    if (error) return res.status(500).json({ error: "Could not end session" });
    res.clearCookie(SESSION_COOKIE_NAME, clearOptions);
    res.clearCookie("connect.sid", clearOptions);
    res.clearCookie("academicReporterUser", clearOptions);
    return res.json({ message: "Logged out successfully" });
  });
});

router.get("/me", requireAuth, (req, res) => res.json({ user: req.session.user }));

module.exports = router;
