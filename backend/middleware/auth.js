const SESSION_COOKIE_NAME = "ar.sid";
const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function requireAuth(req, res, next) {
  if (!req.session?.user) {
    return res.status(401).json({ error: "Please log in to continue" });
  }
  next();
}

function getSessionCookieOptions(isProduction) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: Boolean(isProduction),
    path: "/",
    maxAge: SESSION_MAX_AGE_MS
  };
}

function getClientIp(req) {
  const netlifyIp = req.get("x-nf-client-connection-ip");
  if (netlifyIp) return netlifyIp.split(",")[0].trim();
  const forwarded = req.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.ip || req.socket?.remoteAddress || "unknown";
}

module.exports = {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_MS,
  requireAuth,
  getSessionCookieOptions,
  getClientIp
};
