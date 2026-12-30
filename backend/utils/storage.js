const { createHash } = require("crypto");
const { readJson, readCatalogJson, writeJson, withFileLock } = require("./jsonStore");
const { createBlobSessionStore } = require("./blobSessionStore");

const STORES = {
  users: "academic-users",
  results: "academic-results",
  skills: "academic-skills",
  resumes: "academic-resumes",
  marks: "academic-marks",
  examSessions: "academic-exam-sessions",
  sessions: "academic-sessions",
  rateLimits: "academic-rate-limits"
};

const MAX_OCC_RETRIES = 8;

function sha256(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function encodeKeySegment(value) {
  return encodeURIComponent(String(value || ""));
}

function shouldUseNetlifyBlobs(explicitMode) {
  const mode = explicitMode || process.env.STORAGE_MODE;
  if (mode === "local") return false;
  if (mode === "blobs") return true;
  return Boolean(
    process.env.NETLIFY === "true" ||
    process.env.NETLIFY_BLOBS_CONTEXT ||
    (process.env.SITE_ID && process.env.NETLIFY_API_TOKEN)
  );
}

function defaultBlobStoreFactory(storeName) {
  // Require lazily so local development without Netlify context does not fail on load.
  const { getStore } = require("@netlify/blobs");
  return getStore({
    name: storeName,
    consistency: "strong"
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function createConflictError() {
  const error = new Error("Data was updated simultaneously. Please try again.");
  error.status = 409;
  return error;
}

function createStorage(options = {}) {
  const useBlobs = options.blobStoreFactory
    ? true
    : shouldUseNetlifyBlobs(options.storageMode);
  const getBlobStore = options.blobStoreFactory || defaultBlobStoreFactory;

  // Local-only transient state (active exams and rate-limit buckets).
  const localActiveExams = new Map();
  const localRateLimits = new Map();

  async function updateBlobJson(storeName, key, fallback, updater) {
    const store = getBlobStore(storeName);
    for (let attempt = 0; attempt < MAX_OCC_RETRIES; attempt++) {
      const entry = await store.getWithMetadata(key, { type: "json" });
      const exists = Boolean(entry && entry.data !== null && entry.data !== undefined);
      const current = exists ? structuredClone(entry.data) : structuredClone(fallback);
      const decision = await updater(current, exists);
      if (decision && decision.abort) {
        return decision;
      }
      const writeOptions = exists && entry.etag
        ? { onlyIfMatch: entry.etag }
        : { onlyIfNew: true };
      const writeResult = await store.setJSON(key, decision.value, writeOptions);
      if (writeResult && writeResult.modified) {
        return decision;
      }
      await sleep(15 + Math.floor(Math.random() * 25));
    }
    throw createConflictError();
  }

  function readCatalog(fileName, fallback = []) {
    return readCatalogJson(fileName, fallback);
  }

  // ---- Users ----
  async function findUserByEmail(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    if (!useBlobs) {
      const users = readJson("users.json", []);
      return users.find(u => typeof u.email === "string" && u.email.toLowerCase() === normalized) || null;
    }
    const store = getBlobStore(STORES.users);
    const indexRecord = await store.get(`by-email/${sha256(normalized)}`, { type: "json" });
    if (!indexRecord?.userId) return null;
    return await store.get(`by-id/${encodeKeySegment(indexRecord.userId)}`, { type: "json" }) || null;
  }

  async function findUserById(userId) {
    if (!userId) return null;
    if (!useBlobs) {
      const users = readJson("users.json", []);
      return users.find(u => u.id === userId) || null;
    }
    const store = getBlobStore(STORES.users);
    return await store.get(`by-id/${encodeKeySegment(userId)}`, { type: "json" }) || null;
  }

  async function createUser(user) {
    const normalized = normalizeEmail(user.email);
    if (!useBlobs) {
      return withFileLock("users.json", () => {
        const users = readJson("users.json", []);
        if (users.some(u => typeof u.email === "string" && u.email.toLowerCase() === normalized)) {
          return { created: false, reason: "exists" };
        }
        users.push(user);
        writeJson("users.json", users);
        return { created: true, user };
      });
    }
    const store = getBlobStore(STORES.users);
    const userKey = `by-id/${encodeKeySegment(user.id)}`;
    const emailKey = `by-email/${sha256(normalized)}`;

    // Write user record first so a concurrent login never observes a dangling email index.
    const userWrite = await store.setJSON(userKey, user, { onlyIfNew: true });
    if (!userWrite?.modified) {
      throw createConflictError();
    }

    const emailWrite = await store.setJSON(
      emailKey,
      { userId: user.id, email: normalized, createdAt: user.createdAt },
      { onlyIfNew: true }
    );
    if (!emailWrite?.modified) {
      await store.delete(userKey).catch(() => {});
      return { created: false, reason: "exists" };
    }
    return { created: true, user };
  }

  async function updateUserProfile(userId, updater) {
    if (!useBlobs) {
      return withFileLock("users.json", () => {
        const users = readJson("users.json", []);
        const index = users.findIndex(u => u.id === userId);
        if (index < 0) return null;
        const updated = updater(structuredClone(users[index]));
        users[index] = updated;
        writeJson("users.json", users);
        return updated;
      });
    }
    const outcome = await updateBlobJson(
      STORES.users,
      `by-id/${encodeKeySegment(userId)}`,
      null,
      (current, exists) => {
        if (!exists || !current) return { abort: true, user: null };
        const updated = updater(current);
        return { value: updated, user: updated };
      }
    );
    return outcome.user || null;
  }

  // ---- Quiz results ----
  async function getResultsByUser(userId) {
    if (!userId) return [];
    if (!useBlobs) {
      return readJson("quiz-results.json", []).filter(item => item.userId === userId);
    }
    const store = getBlobStore(STORES.results);
    const data = await store.get(`results/${encodeKeySegment(userId)}`, { type: "json" });
    return Array.isArray(data) ? data : [];
  }

  async function appendResultIdempotent(userId, result) {
    if (!useBlobs) {
      return withFileLock("quiz-results.json", () => {
        const results = readJson("quiz-results.json", []);
        const existing = results.find(item => item.id === result.id && item.userId === userId);
        if (existing) {
          return {
            alreadyExists: true,
            result: existing,
            userResults: results.filter(item => item.userId === userId)
          };
        }
        results.push(result);
        writeJson("quiz-results.json", results);
        return {
          alreadyExists: false,
          result,
          userResults: results.filter(item => item.userId === userId)
        };
      });
    }
    const outcome = await updateBlobJson(
      STORES.results,
      `results/${encodeKeySegment(userId)}`,
      [],
      current => {
        const list = Array.isArray(current) ? current : [];
        const existing = list.find(item => item.id === result.id);
        if (existing) {
          return { abort: true, alreadyExists: true, result: existing, userResults: list };
        }
        list.push(result);
        return { value: list, alreadyExists: false, result, userResults: list };
      }
    );
    return {
      alreadyExists: Boolean(outcome.alreadyExists),
      result: outcome.result,
      userResults: outcome.userResults
    };
  }

  // ---- Skill progress ----
  async function getSkillProgressByUser(userId) {
    if (!userId) return [];
    if (!useBlobs) {
      return readJson("skill-progress.json", []).filter(item => item.userId === userId);
    }
    const store = getBlobStore(STORES.skills);
    const data = await store.get(`progress/${encodeKeySegment(userId)}`, { type: "json" });
    return Array.isArray(data) ? data : [];
  }

  async function setSkillProgress(userId, skillId, updater) {
    if (!useBlobs) {
      return withFileLock("skill-progress.json", () => {
        const progress = readJson("skill-progress.json", []);
        const existing = progress.find(item => item.userId === userId && item.skillId === skillId);
        const nextStatus = typeof updater === "function" ? updater(existing?.status || null) : updater;
        if (existing) existing.status = nextStatus;
        else progress.push({ userId, skillId, status: nextStatus });
        writeJson("skill-progress.json", progress);
        return nextStatus;
      });
    }
    const outcome = await updateBlobJson(
      STORES.skills,
      `progress/${encodeKeySegment(userId)}`,
      [],
      current => {
        const list = Array.isArray(current) ? current : [];
        const existing = list.find(item => item.skillId === skillId);
        const nextStatus = typeof updater === "function" ? updater(existing?.status || null) : updater;
        if (existing) existing.status = nextStatus;
        else list.push({ userId, skillId, status: nextStatus });
        return { value: list, status: nextStatus };
      }
    );
    return outcome.status;
  }

  // ---- Resumes ----
  async function getResumeByUser(userId) {
    if (!userId) return null;
    if (!useBlobs) {
      return readJson("resumes.json", []).find(item => item.userId === userId) || null;
    }
    const store = getBlobStore(STORES.resumes);
    return await store.get(`resume/${encodeKeySegment(userId)}`, { type: "json" }) || null;
  }

  async function saveResume(userId, resume) {
    const record = { ...resume, userId };
    if (!useBlobs) {
      return withFileLock("resumes.json", () => {
        const resumes = readJson("resumes.json", []);
        const index = resumes.findIndex(item => item.userId === userId);
        if (index >= 0) resumes[index] = record;
        else resumes.push(record);
        writeJson("resumes.json", resumes);
        return record;
      });
    }
    const outcome = await updateBlobJson(
      STORES.resumes,
      `resume/${encodeKeySegment(userId)}`,
      null,
      () => ({ value: record, resume: record })
    );
    return outcome.resume;
  }

  // ---- Marks (read-only currently) ----
  async function getMarksByUser(userId) {
    if (!userId) return null;
    if (!useBlobs) {
      return readJson("marks.json", []).find(item => item.userId === userId) || null;
    }
    const store = getBlobStore(STORES.marks);
    return await store.get(`marks/${encodeKeySegment(userId)}`, { type: "json" }) || null;
  }

  // ---- Active examination sessions ----
  async function createExamSession(sessionId, examData, lifetimeMs) {
    const payload = {
      ...examData,
      expiresAt: examData.startedAt + lifetimeMs,
      submittingAt: null
    };
    if (!useBlobs) {
      const now = Date.now();
      for (const [id, active] of localActiveExams) {
        if (now > active.expiresAt) localActiveExams.delete(id);
      }
      localActiveExams.set(sessionId, payload);
      return;
    }
    const store = getBlobStore(STORES.examSessions);
    await store.setJSON(`exam/${encodeKeySegment(sessionId)}`, payload, { onlyIfNew: true });
  }

  async function claimExamSession(sessionId, userId, now = Date.now()) {
    if (!useBlobs) {
      const active = localActiveExams.get(sessionId);
      if (!active || active.userId !== userId) {
        return { ok: false, reason: "not_found" };
      }
      if (now > active.expiresAt) {
        localActiveExams.delete(sessionId);
        return { ok: false, reason: "expired" };
      }
      if (active.submittingAt && now - active.submittingAt < 30_000) {
        return { ok: false, reason: "in_progress" };
      }
      active.submittingAt = now;
      return { ok: true, exam: structuredClone(active) };
    }
    const outcome = await updateBlobJson(
      STORES.examSessions,
      `exam/${encodeKeySegment(sessionId)}`,
      null,
      (current, exists) => {
        if (!exists || !current || current.userId !== userId) {
          return { abort: true, ok: false, reason: "not_found" };
        }
        if (now > Number(current.expiresAt)) {
          return { abort: true, ok: false, reason: "expired" };
        }
        if (current.submittingAt && now - Number(current.submittingAt) < 30_000) {
          return { abort: true, ok: false, reason: "in_progress" };
        }
        const claimed = { ...current, submittingAt: now };
        return { value: claimed, ok: true, exam: claimed };
      }
    );
    return outcome;
  }

  async function releaseExamSession(sessionId) {
    if (!useBlobs) {
      const active = localActiveExams.get(sessionId);
      if (active) active.submittingAt = null;
      return;
    }
    await updateBlobJson(
      STORES.examSessions,
      `exam/${encodeKeySegment(sessionId)}`,
      null,
      (current, exists) => {
        if (!exists || !current) return { abort: true };
        return { value: { ...current, submittingAt: null } };
      }
    ).catch(() => {});
  }

  async function deleteExamSession(sessionId) {
    if (!useBlobs) {
      localActiveExams.delete(sessionId);
      return;
    }
    const store = getBlobStore(STORES.examSessions);
    await store.delete(`exam/${encodeKeySegment(sessionId)}`).catch(() => {});
  }

  // ---- Rate limiting ----
  async function checkRateLimit(bucket, now = Date.now()) {
    const key = `limit/${sha256(bucket)}`;
    if (!useBlobs) {
      const record = localRateLimits.get(key);
      if (!record) return { blocked: false, retryAfterMs: 0 };
      if (record.until && now >= record.until) {
        localRateLimits.delete(key);
        return { blocked: false, retryAfterMs: 0 };
      }
      if (record.until && now < record.until) {
        return { blocked: true, retryAfterMs: record.until - now };
      }
      return { blocked: false, retryAfterMs: 0 };
    }
    const store = getBlobStore(STORES.rateLimits);
    const record = await store.get(key, { type: "json" });
    if (!record) return { blocked: false, retryAfterMs: 0 };
    if (record.until && now >= Number(record.until)) {
      await store.delete(key).catch(() => {});
      return { blocked: false, retryAfterMs: 0 };
    }
    if (record.until && now < Number(record.until)) {
      return { blocked: true, retryAfterMs: Number(record.until) - now };
    }
    return { blocked: false, retryAfterMs: 0 };
  }

  async function recordRateLimitAttempt(bucket, maxAttempts, windowMs, now = Date.now()) {
    const key = `limit/${sha256(bucket)}`;
    if (!useBlobs) {
      let record = localRateLimits.get(key) || { count: 0, windowStart: now, until: 0 };
      if ((record.until && now >= record.until) || now - record.windowStart > windowMs) {
        record = { count: 0, windowStart: now, until: 0 };
      }
      record.count += 1;
      if (record.count >= maxAttempts) {
        record.until = now + windowMs;
      }
      localRateLimits.set(key, record);
      return { blocked: Boolean(record.until && now < record.until), count: record.count, until: record.until };
    }
    const outcome = await updateBlobJson(
      STORES.rateLimits,
      key,
      { count: 0, windowStart: now, until: 0 },
      current => {
        let record = current && typeof current === "object" ? current : { count: 0, windowStart: now, until: 0 };
        if ((record.until && now >= Number(record.until)) || now - Number(record.windowStart || 0) > windowMs) {
          record = { count: 0, windowStart: now, until: 0 };
        }
        record.count = Number(record.count || 0) + 1;
        if (record.count >= maxAttempts) {
          record.until = now + windowMs;
        }
        return {
          value: record,
          blocked: Boolean(record.until && now < Number(record.until)),
          count: record.count,
          until: record.until
        };
      }
    );
    return { blocked: outcome.blocked, count: outcome.count, until: outcome.until };
  }

  async function clearRateLimit(bucket) {
    const key = `limit/${sha256(bucket)}`;
    if (!useBlobs) {
      localRateLimits.delete(key);
      return;
    }
    const store = getBlobStore(STORES.rateLimits);
    await store.delete(key).catch(() => {});
  }

  function createSessionStore(sessionLib) {
    if (!useBlobs) return undefined;
    return createBlobSessionStore(sessionLib, getBlobStore, STORES.sessions);
  }

  return {
    mode: useBlobs ? "blobs" : "local",
    STORES,
    readCatalog,
    findUserByEmail,
    findUserById,
    createUser,
    updateUserProfile,
    getResultsByUser,
    appendResultIdempotent,
    getSkillProgressByUser,
    setSkillProgress,
    getResumeByUser,
    saveResume,
    getMarksByUser,
    createExamSession,
    claimExamSession,
    releaseExamSession,
    deleteExamSession,
    checkRateLimit,
    recordRateLimitAttempt,
    clearRateLimit,
    createSessionStore
  };
}

module.exports = {
  createStorage,
  shouldUseNetlifyBlobs,
  STORES
};
