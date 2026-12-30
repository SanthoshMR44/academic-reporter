const express = require("express");
const session = require("express-session");
const path = require("path");
const { randomBytes } = require("crypto");

const authRoutes = require("./routes/auth");
const academicRoutes = require("./routes/academics");
const examRoutes = require("./routes/exams");
const studentRoutes = require("./routes/students");
const { createStorage } = require("./utils/storage");
const { SESSION_COOKIE_NAME, getSessionCookieOptions } = require("./middleware/auth");

const PLACEHOLDER_SECRET = "replace-this-with-a-long-random-value";

function detectProduction(explicitProduction) {
  if (typeof explicitProduction === "boolean") return explicitProduction;
  if (process.env.NETLIFY_DEV === "true") return false;
  return process.env.NODE_ENV === "production" || process.env.NETLIFY === "true";
}

function resolveSessionSecret(isProduction) {
  const configured = String(process.env.SESSION_SECRET || "").trim();
  if (isProduction) {
    if (!configured || configured === PLACEHOLDER_SECRET || configured.length < 24) {
      throw new Error(
        "SESSION_SECRET must be configured with a strong random value (at least 24 characters) in production"
      );
    }
    return configured;
  }
  return configured && configured !== PLACEHOLDER_SECRET
    ? configured
    : randomBytes(32).toString("hex");
}

function securityHeaders(isProduction) {
  return (req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://unpkg.com https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
    );
    if (isProduction) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  };
}

function originGuard(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (!origin) return next();
  try {
    const originUrl = new URL(origin);
    const forwardedHost = req.get("x-forwarded-host") || req.get("host") || "";
    const requestHost = forwardedHost.split(",")[0].trim().toLowerCase();
    const extraAllowed = String(process.env.ALLOWED_ORIGINS || "")
      .split(",")
      .map(item => item.trim().toLowerCase())
      .filter(Boolean);
    if (
      (requestHost && originUrl.host.toLowerCase() === requestHost) ||
      extraAllowed.includes(originUrl.origin.toLowerCase())
    ) {
      return next();
    }
  } catch {
    // Malformed Origin header is rejected below.
  }
  return res.status(403).json({ error: "Cross-origin request blocked" });
}

function createApp(options = {}) {
  const isProduction = detectProduction(options.isProduction);
  const serveFrontend = options.serveFrontend !== false;
  const storage = options.storage || createStorage({
    storageMode: options.storageMode,
    blobStoreFactory: options.blobStoreFactory
  });
  const sessionSecret = options.sessionSecret || resolveSessionSecret(isProduction);
  const sessionStore = options.sessionStore || storage.createSessionStore(session);
  const cookieOptions = getSessionCookieOptions(isProduction);

  const app = express();
  app.disable("x-powered-by");
  app.locals.storage = storage;
  app.locals.isProduction = isProduction;

  if (isProduction) {
    app.set("trust proxy", 1);
  }

  app.use(securityHeaders(isProduction));
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));

  // Prevent caching of API responses.
  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use("/api", originGuard);

  // Public health endpoint (exposes zero secrets or student data).
  app.get("/api/health", (req, res) => {
    res.json({
      status: "ok",
      storage: storage.mode,
      timestamp: new Date().toISOString()
    });
  });

  const sessionConfig = {
    name: SESSION_COOKIE_NAME,
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    proxy: isProduction,
    cookie: cookieOptions
  };
  if (sessionStore) {
    sessionConfig.store = sessionStore;
  }
  app.use(session(sessionConfig));

  app.use("/api/auth", authRoutes);
  app.use("/api", academicRoutes);
  app.use("/api/exams", examRoutes);
  app.use("/api/students", studentRoutes);

  app.use("/api", (req, res) => {
    res.status(404).json({ error: "API endpoint not found" });
  });

  if (serveFrontend) {
    const frontendDir = path.join(__dirname, "..", "frontend");
    app.use((req, res, next) => {
      if (req.path.startsWith("/js/") || req.path.endsWith(".html")) {
        res.setHeader("Cache-Control", "no-store");
      }
      next();
    });
    app.get(["/", "/index.html"], (req, res) => {
      if (!req.session?.user) return res.redirect("/login.html");
      return res.sendFile(path.join(frontendDir, "index.html"));
    });
    app.get("/login", (req, res) => res.sendFile(path.join(frontendDir, "login.html")));
    app.get("/register", (req, res) => res.sendFile(path.join(frontendDir, "register.html")));
    app.use(express.static(frontendDir));
    app.get(/^\/(?!api(?:\/|$)).*/, (req, res) => {
      if (!req.session?.user) return res.redirect("/login.html");
      return res.sendFile(path.join(frontendDir, "index.html"));
    });
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ error: "Invalid JSON request body" });
    }
    if (err.type === "entity.too.large") {
      return res.status(413).json({ error: "Request body is too large" });
    }
    console.error("[Academic Reporter]", err);
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600
      ? err.status
      : 500;
    return res.status(status).json({
      error: status < 500 ? err.message : "Internal server error"
    });
  });

  return app;
}

module.exports = {
  createApp,
  detectProduction,
  resolveSessionSecret
};
