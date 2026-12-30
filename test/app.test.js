const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createApp, resolveSessionSecret } = require("../backend/app");
const { createStorage } = require("../backend/utils/storage");

function createMockBlobStoreFactory() {
  const stores = new Map();

  function getOrCreateStore(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name);

    return {
      async get(key, options = {}) {
        const entry = map.get(key);
        if (!entry) return null;
        return options.type === "json" ? structuredClone(entry.data) : entry.data;
      },
      async getWithMetadata(key, options = {}) {
        const entry = map.get(key);
        if (!entry) return null;
        return {
          data: options.type === "json" ? structuredClone(entry.data) : entry.data,
          etag: entry.etag,
          metadata: structuredClone(entry.metadata || {})
        };
      },
      async setJSON(key, value, options = {}) {
        const existing = map.get(key);
        if (options.onlyIfNew && existing) {
          return { modified: false };
        }
        if (options.onlyIfMatch && (!existing || existing.etag !== options.onlyIfMatch)) {
          return { modified: false };
        }
        const etag = `"${randomUUID()}"`;
        map.set(key, {
          data: structuredClone(value),
          etag,
          metadata: options.metadata || {}
        });
        return { modified: true, etag };
      },
      async delete(key) {
        map.delete(key);
      }
    };
  }

  return getOrCreateStore;
}

function createServerHarness(blobStoreFactory, options = {}) {
  const storage = createStorage({ blobStoreFactory });
  const app = createApp({
    storage,
    isProduction: options.isProduction ?? true,
    sessionSecret: options.sessionSecret || "test-session-secret-with-more-than-32-chars!!",
    serveFrontend: options.serveFrontend ?? false
  });
  return new Promise(resolve => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise(done => server.close(done))
      });
    });
  });
}

function extractCookiePair(response) {
  const setCookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const first = setCookies.find(c => c.startsWith("ar.sid="));
  return { rawList: setCookies, cookie: first ? first.split(";")[0] : "" };
}

async function jsonRequest(baseUrl, path, { method = "GET", body, cookie, headers = {} } = {}) {
  const reqHeaders = {
    "x-forwarded-proto": "https",
    ...headers
  };
  if (cookie) reqHeaders.Cookie = cookie;
  if (body !== undefined) reqHeaders["Content-Type"] = "application/json";
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual"
  });
  const data = await res.json().catch(() => null);
  return { res, data, ...extractCookiePair(res) };
}

describe("Production config & security", () => {
  it("rejects missing or placeholder SESSION_SECRET in production", () => {
    const prev = process.env.SESSION_SECRET;
    try {
      delete process.env.SESSION_SECRET;
      assert.throws(() => resolveSessionSecret(true), /SESSION_SECRET/);
      process.env.SESSION_SECRET = "replace-this-with-a-long-random-value";
      assert.throws(() => resolveSessionSecret(true), /SESSION_SECRET/);
      process.env.SESSION_SECRET = "short";
      assert.throws(() => resolveSessionSecret(true), /SESSION_SECRET/);
      process.env.SESSION_SECRET = "a-valid-long-random-session-secret-value-123456";
      assert.equal(resolveSessionSecret(true), process.env.SESSION_SECRET);
    } finally {
      if (prev === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prev;
    }
  });

  it("sets security headers, blocks cross-origin POST, and enforces auth", async () => {
    const blobFactory = createMockBlobStoreFactory();
    const srv = await createServerHarness(blobFactory, { isProduction: true });
    try {
      const health = await jsonRequest(srv.baseUrl, "/api/health");
      assert.equal(health.res.status, 200);
      assert.equal(health.data.status, "ok");
      assert.equal(health.data.storage, "blobs");
      assert.equal(health.res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(health.res.headers.get("x-frame-options"), "DENY");
      assert.match(health.res.headers.get("strict-transport-security") || "", /max-age=31536000/);
      assert.match(health.res.headers.get("content-security-policy") || "", /default-src 'self'/);
      assert.equal(health.res.headers.get("cache-control"), "no-store");
      assert.equal(health.res.headers.get("x-powered-by"), null);

      const csrf = await jsonRequest(srv.baseUrl, "/api/auth/login", {
        method: "POST",
        headers: { Origin: "https://evil.example.com" },
        body: { email: "a@example.com", password: "password123" }
      });
      assert.equal(csrf.res.status, 403);

      for (const route of [
        "/api/auth/me",
        "/api/notes",
        "/api/questions",
        "/api/weekly/stages",
        "/api/skills",
        "/api/placement/resources",
        "/api/internships",
        "/api/analytics/overview",
        "/api/resume",
        "/api/exams/history",
        "/api/students/profile"
      ]) {
        const res = await jsonRequest(srv.baseUrl, route);
        assert.equal(res.res.status, 401, `Expected 401 for unauthenticated ${route}`);
      }
    } finally {
      await srv.close();
    }
  });
});

describe("Cross-container Blobs persistence, isolation, exams, resume, analytics", () => {
  it("persists sessions, accounts, exams, skills, resumes, and analytics across independent instances", async () => {
    const blobFactory = createMockBlobStoreFactory();
    const containerA = await createServerHarness(blobFactory, { isProduction: true });
    const containerB = await createServerHarness(blobFactory, { isProduction: true });

    try {
      // Simultaneous duplicate registration race across two containers
      const [reg1, reg2] = await Promise.all([
        jsonRequest(containerA.baseUrl, "/api/auth/register", {
          method: "POST",
          body: {
            name: "Alice Student",
            email: "alice@example.com",
            password: "password123",
            confirmPassword: "password123"
          }
        }),
        jsonRequest(containerB.baseUrl, "/api/auth/register", {
          method: "POST",
          body: {
            name: "Alice Duplicate",
            email: "alice@example.com",
            password: "password123",
            confirmPassword: "password123"
          }
        })
      ]);
      const statuses = [reg1.res.status, reg2.res.status].sort();
      assert.deepEqual(statuses, [201, 409]);
      const aliceReg = reg1.res.status === 201 ? reg1 : reg2;
      const aliceCookie = aliceReg.cookie;
      assert.ok(aliceCookie.startsWith("ar.sid="));
      assert.equal(aliceReg.data.user.passwordHash, undefined);
      assert.match(aliceReg.rawList.join(";"), /HttpOnly/i);
      assert.match(aliceReg.rawList.join(";"), /SameSite=Lax/i);
      assert.match(aliceReg.rawList.join(";"), /Secure/i);

      // Session created on one container is immediately valid on the other container
      const me = await jsonRequest(containerB.baseUrl, "/api/auth/me", { cookie: aliceCookie });
      assert.equal(me.res.status, 200);
      assert.equal(me.data.user.email, "alice@example.com");
      assert.equal(me.data.user.passwordHash, undefined);

      // Register Student B for isolation checks
      const bobReg = await jsonRequest(containerB.baseUrl, "/api/auth/register", {
        method: "POST",
        body: {
          name: "Bob Student",
          email: "bob@example.com",
          password: "password456",
          confirmPassword: "password456"
        }
      });
      assert.equal(bobReg.res.status, 201);
      const bobCookie = bobReg.cookie;

      // Profile update persists across containers & never exposes passwordHash or lets role escalate
      const updatedProfile = await jsonRequest(containerA.baseUrl, "/api/students/profile", {
        method: "PUT",
        cookie: aliceCookie,
        body: {
          branch: "CSE",
          scheme: "2022",
          semester: 5,
          college: "Test College",
          role: "admin"
        }
      });
      assert.equal(updatedProfile.res.status, 200);
      assert.equal(updatedProfile.data.branch, "CSE");
      assert.equal(updatedProfile.data.role, "student");
      assert.equal(updatedProfile.data.passwordHash, undefined);

      // Academic catalog filters work & questions strip answers
      const filtered = await jsonRequest(containerB.baseUrl, "/api/subjects?scheme=2022&branch=CSE&semester=5");
      assert.equal(filtered.res.status, 200);
      assert.equal(filtered.data.length, 1);
      assert.equal(filtered.data[0].id, "sub-22-cse-5-dbms");

      const badSem = await jsonRequest(containerB.baseUrl, "/api/subjects?semester=9");
      assert.equal(badSem.res.status, 400);

      const questions = await jsonRequest(containerB.baseUrl, "/api/questions", { cookie: aliceCookie });
      assert.equal(questions.res.status, 200);
      assert.ok(questions.data.every(q => q.answer === undefined && q.explanation === undefined));

      // Weekly stage enforcement: cannot skip Week 1
      const skipWeek = await jsonRequest(containerA.baseUrl, "/api/exams/start", {
        method: "POST",
        cookie: aliceCookie,
        body: { weekly: true, weeklyStage: 2, skillId: "skill-python", count: 1, durationMinutes: 5 }
      });
      assert.equal(skipWeek.res.status, 409);

      // Start skill exam on Container A, submit on Container B
      const examStart = await jsonRequest(containerA.baseUrl, "/api/exams/start", {
        method: "POST",
        cookie: aliceCookie,
        body: { skillId: "skill-c", count: 2, durationMinutes: 10 }
      });
      assert.equal(examStart.res.status, 200);
      assert.equal(examStart.data.questions.length, 2);
      assert.ok(examStart.data.questions.every(q => q.correctIndex === undefined && q.explanation === undefined));

      // Bob cannot submit Alice's active exam
      const bobHijack = await jsonRequest(containerB.baseUrl, "/api/exams/submit", {
        method: "POST",
        cookie: bobCookie,
        body: { sessionId: examStart.data.sessionId, answers: {} }
      });
      assert.equal(bobHijack.res.status, 404);

      const answers = {};
      for (const q of examStart.data.questions) answers[q.id] = 0;

      // Double submit race: only one succeeds
      const [sub1, sub2] = await Promise.all([
        jsonRequest(containerB.baseUrl, "/api/exams/submit", {
          method: "POST",
          cookie: aliceCookie,
          body: { sessionId: examStart.data.sessionId, answers }
        }),
        jsonRequest(containerA.baseUrl, "/api/exams/submit", {
          method: "POST",
          cookie: aliceCookie,
          body: { sessionId: examStart.data.sessionId, answers }
        })
      ]);
      const submitStatuses = [sub1.res.status, sub2.res.status].sort();
      assert.equal(submitStatuses[0], 200);
      assert.ok([404, 409].includes(submitStatuses[1]), `Unexpected second submit status: ${submitStatuses[1]}`);
      const examResult = sub1.res.status === 200 ? sub1.data : sub2.data;
      assert.equal(examResult.total, 2);

      // Result persistence & isolation
      const aliceResult = await jsonRequest(containerA.baseUrl, `/api/exams/results/${examResult.id}`, {
        cookie: aliceCookie
      });
      assert.equal(aliceResult.res.status, 200);
      const bobReadAliceResult = await jsonRequest(containerA.baseUrl, `/api/exams/results/${examResult.id}`, {
        cookie: bobCookie
      });
      assert.equal(bobReadAliceResult.res.status, 404);

      // Skill progress updated
      const aliceSkills = await jsonRequest(containerB.baseUrl, "/api/skills", { cookie: aliceCookie });
      const cSkill = aliceSkills.data.find(s => s.id === "skill-c");
      assert.ok(["In progress", "Completed"].includes(cSkill.progress));

      // Analytics reflect real saved result & remain isolated
      const aliceAnalytics = await jsonRequest(containerB.baseUrl, "/api/analytics/overview", { cookie: aliceCookie });
      assert.equal(aliceAnalytics.data.completedAssessments, 1);
      const bobAnalytics = await jsonRequest(containerB.baseUrl, "/api/analytics/overview", { cookie: bobCookie });
      assert.equal(bobAnalytics.data.completedAssessments, 0);
      assert.equal(bobAnalytics.data.averageScore, null);

      // Resume validation, persistence, and isolation
      const badResume = await jsonRequest(containerA.baseUrl, "/api/resume", {
        method: "POST",
        cookie: aliceCookie,
        body: { name: "Alice", email: "alice@example.com", github: "javascript:alert(1)" }
      });
      assert.equal(badResume.res.status, 400);

      const savedResume = await jsonRequest(containerA.baseUrl, "/api/resume", {
        method: "POST",
        cookie: aliceCookie,
        body: {
          name: "Alice Student",
          email: "alice@example.com",
          skills: "C, JavaScript",
          github: "https://github.com/alice-example"
        }
      });
      assert.equal(savedResume.res.status, 200);

      const loadedResume = await jsonRequest(containerB.baseUrl, "/api/resume", { cookie: aliceCookie });
      assert.equal(loadedResume.data.skills, "C, JavaScript");
      const bobResume = await jsonRequest(containerB.baseUrl, "/api/resume", { cookie: bobCookie });
      assert.equal(bobResume.data, null);

      // Logout destroys session across all containers
      const logoutRes = await jsonRequest(containerA.baseUrl, "/api/auth/logout", {
        method: "POST",
        cookie: aliceCookie,
        body: {}
      });
      assert.equal(logoutRes.res.status, 200);
      const afterLogout = await jsonRequest(containerB.baseUrl, "/api/auth/me", { cookie: aliceCookie });
      assert.equal(afterLogout.res.status, 401);

      // Login rate limiting (5 failed attempts -> 429 on 6th)
      for (let i = 0; i < 5; i++) {
        const fail = await jsonRequest(i % 2 === 0 ? containerA.baseUrl : containerB.baseUrl, "/api/auth/login", {
          method: "POST",
          body: { email: "alice@example.com", password: "wrong-password" }
        });
        assert.equal(fail.res.status, 401);
      }
      const locked = await jsonRequest(containerA.baseUrl, "/api/auth/login", {
        method: "POST",
        body: { email: "alice@example.com", password: "password123" }
      });
      assert.equal(locked.res.status, 429);
    } finally {
      await Promise.all([containerA.close(), containerB.close()]);
    }
  });
});

describe("Netlify Function v2 handler", () => {
  it("normalizes function paths, preserves cookies, and serves catalog APIs", async () => {
    const prevSecret = process.env.SESSION_SECRET;
    const prevDev = process.env.NETLIFY_DEV;
    process.env.SESSION_SECRET = "test-netlify-function-secret-value-1234567890";
    process.env.NETLIFY_DEV = "true";
    try {
      const { default: handler } = await import("../netlify/functions/api.mjs");

      const healthRes = await handler(
        new Request("https://example.netlify.app/.netlify/functions/api/health"),
        { ip: "203.0.113.10" }
      );
      assert.equal(healthRes.status, 200);
      const healthBody = await healthRes.json();
      assert.equal(healthBody.status, "ok");

      const subjectsRes = await handler(
        new Request("https://example.netlify.app/api/subjects?scheme=2022&semester=5"),
        { ip: "203.0.113.10" }
      );
      assert.equal(subjectsRes.status, 200);
      const subjects = await subjectsRes.json();
      assert.equal(subjects.length, 1);
      assert.equal(subjects[0].id, "sub-22-cse-5-dbms");

      const protectedRes = await handler(
        new Request("https://example.netlify.app/.netlify/functions/api/students/profile"),
        { ip: "203.0.113.10" }
      );
      assert.equal(protectedRes.status, 401);

      const logoutRes = await handler(
        new Request("https://example.netlify.app/api/auth/logout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}"
        }),
        { ip: "203.0.113.10" }
      );
      assert.equal(logoutRes.status, 200);
      const setCookies = logoutRes.headers.getSetCookie();
      assert.ok(setCookies.some(c => c.startsWith("ar.sid=")), "Expected ar.sid clear cookie");
    } finally {
      if (prevSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSecret;
      if (prevDev === undefined) delete process.env.NETLIFY_DEV;
      else process.env.NETLIFY_DEV = prevDev;
    }
  });
});
