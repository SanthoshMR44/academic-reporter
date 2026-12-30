const { createHash } = require("crypto");

const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function hashSessionId(sid) {
  return createHash("sha256").update(String(sid)).digest("hex");
}

function computeExpiry(session) {
  if (session?.cookie?.expires) {
    const parsed = new Date(session.cookie.expires).getTime();
    if (Number.isFinite(parsed)) return parsed;
  }
  const maxAge = Number(session?.cookie?.maxAge);
  if (Number.isFinite(maxAge) && maxAge > 0) {
    return Date.now() + maxAge;
  }
  return Date.now() + DEFAULT_MAX_AGE_MS;
}

function createBlobSessionStore(sessionLib, getStore, storeName = "academic-sessions") {
  const BaseStore = sessionLib.Store;

  class BlobSessionStore extends BaseStore {
    constructor() {
      super();
    }

    _key(sid) {
      return `sess/${hashSessionId(sid)}`;
    }

    get(sid, callback) {
      if (typeof sid !== "string" || !sid) return callback(null, null);
      const store = getStore(storeName);
      store.get(this._key(sid), { type: "json" })
        .then(async record => {
          if (!record || typeof record !== "object" || !record.session) {
            return callback(null, null);
          }
          if (record.expiresAt && Date.now() >= Number(record.expiresAt)) {
            await store.delete(this._key(sid)).catch(() => {});
            return callback(null, null);
          }
          return callback(null, record.session);
        })
        .catch(error => callback(error));
    }

    set(sid, session, callback) {
      const done = typeof callback === "function" ? callback : () => {};
      if (typeof sid !== "string" || !sid) return done(null);
      const store = getStore(storeName);
      const payload = {
        session,
        expiresAt: computeExpiry(session),
        updatedAt: new Date().toISOString()
      };
      store.setJSON(this._key(sid), payload)
        .then(() => done(null))
        .catch(error => done(error));
    }

    touch(sid, session, callback) {
      const done = typeof callback === "function" ? callback : () => {};
      if (typeof sid !== "string" || !sid) return done(null);
      const store = getStore(storeName);
      const key = this._key(sid);
      store.getWithMetadata(key, { type: "json" })
        .then(async entry => {
          if (!entry?.data?.session) return done(null);
          const payload = {
            session: entry.data.session,
            expiresAt: computeExpiry(session),
            updatedAt: new Date().toISOString()
          };
          const options = entry.etag ? { onlyIfMatch: entry.etag } : undefined;
          await store.setJSON(key, payload, options);
          return done(null);
        })
        .catch(error => done(error));
    }

    destroy(sid, callback) {
      const done = typeof callback === "function" ? callback : () => {};
      if (typeof sid !== "string" || !sid) return done(null);
      const store = getStore(storeName);
      store.delete(this._key(sid))
        .then(() => done(null))
        .catch(error => done(error));
    }
  }

  return new BlobSessionStore();
}

module.exports = {
  createBlobSessionStore,
  hashSessionId
};
