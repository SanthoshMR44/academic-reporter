const serverless = require("serverless-http");
const { connectLambda } = require("@netlify/blobs");
const { createApp } = require("../../backend/app");

const FUNCTION_PREFIX = "/.netlify/functions/api";
let cachedHandler = null;
let cachedMode = null;

function normalizeApiPath(rawPath) {
  let pathname = String(rawPath || "/");
  if (pathname.startsWith(`${FUNCTION_PREFIX}/`)) {
    pathname = pathname.slice(FUNCTION_PREFIX.length);
  } else if (pathname === FUNCTION_PREFIX) {
    pathname = "/";
  }
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  if (pathname === "/api" || pathname.startsWith("/api/")) return pathname;
  return pathname === "/" ? "/api" : `/api${pathname}`;
}

function getHandler(hasBlobsContext) {
  const isNetlifyDev = process.env.NETLIFY_DEV === "true";
  const desiredMode = isNetlifyDev && !hasBlobsContext ? "local" : "blobs";
  if (!cachedHandler || cachedMode !== desiredMode) {
    const app = createApp({
      serveFrontend: false,
      storageMode: desiredMode
    });
    cachedHandler = serverless(app);
    cachedMode = desiredMode;
  }
  return cachedHandler;
}

exports.handler = async (event, context) => {
  try {
    const hasBlobsContext = Boolean(event && event.blobs);
    if (hasBlobsContext) {
      connectLambda(event);
    }

    const normalizedPath = normalizeApiPath(event?.path);
    const normalizedEvent = {
      ...event,
      path: normalizedPath
    };

    if (typeof event?.rawUrl === "string" && event.rawUrl) {
      try {
        const parsed = new URL(event.rawUrl);
        parsed.pathname = normalizedPath;
        normalizedEvent.rawUrl = parsed.toString();
      } catch {
        // Ignore malformed rawUrl and continue with normalized path.
      }
    }

    return await getHandler(hasBlobsContext)(normalizedEvent, context);
  } catch (error) {
    console.error("[Academic Reporter Function]", error);
    return {
      statusCode: 500,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
      },
      body: JSON.stringify({
        error: "Server configuration error. Please check Netlify environment settings and logs."
      })
    };
  }
};
