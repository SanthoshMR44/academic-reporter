import serverless from "serverless-http";
import "express";
import "express-session";
import "bcryptjs";
import "@netlify/blobs";
import appModule from "../../backend/app.js";

const { createApp } = appModule;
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

export default async function handler(req, context) {
  try {
    const hasBlobsContext = Boolean(
      globalThis.netlifyBlobsContext || process.env.NETLIFY_BLOBS_CONTEXT
    );

    const url = new URL(req.url);
    const normalizedPath = normalizeApiPath(url.pathname);

    const headers = {};
    for (const [key, value] of req.headers.entries()) {
      headers[key.toLowerCase()] = value;
    }
    if (!headers.host) headers.host = url.host;
    if (!headers["x-forwarded-proto"]) {
      headers["x-forwarded-proto"] = url.protocol.replace(":", "") || "https";
    }
    if (context?.ip && !headers["x-nf-client-connection-ip"]) {
      headers["x-nf-client-connection-ip"] = context.ip;
    }

    const queryStringParameters = {};
    const multiValueQueryStringParameters = {};
    for (const [key, value] of url.searchParams.entries()) {
      queryStringParameters[key] = value;
      if (!multiValueQueryStringParameters[key]) {
        multiValueQueryStringParameters[key] = [];
      }
      multiValueQueryStringParameters[key].push(value);
    }

    let body = "";
    let isBase64Encoded = false;
    if (req.method !== "GET" && req.method !== "HEAD") {
      const arrayBuf = await req.arrayBuffer();
      if (arrayBuf.byteLength > 0) {
        body = Buffer.from(arrayBuf).toString("base64");
        isBase64Encoded = true;
      }
    }

    const lambdaEvent = {
      httpMethod: req.method,
      path: normalizedPath,
      headers,
      queryStringParameters,
      multiValueQueryStringParameters,
      body,
      isBase64Encoded
    };

    const lambdaResponse = await getHandler(hasBlobsContext)(lambdaEvent, {});

    const responseHeaders = new Headers();
    for (const [key, value] of Object.entries(lambdaResponse.headers || {})) {
      if (value !== undefined && value !== null) {
        responseHeaders.set(key, String(value));
      }
    }
    for (const [key, values] of Object.entries(lambdaResponse.multiValueHeaders || {})) {
      if (!Array.isArray(values)) continue;
      if (key.toLowerCase() === "set-cookie") {
        responseHeaders.delete("set-cookie");
      }
      for (const value of values) {
        responseHeaders.append(key, String(value));
      }
    }

    const status = lambdaResponse.statusCode || 200;
    const isNullBody = req.method === "HEAD" || [204, 205, 304].includes(status);
    const responseBody = isNullBody
      ? null
      : lambdaResponse.isBase64Encoded
        ? Buffer.from(lambdaResponse.body || "", "base64")
        : (lambdaResponse.body ?? "");

    return new Response(responseBody, { status, headers: responseHeaders });
  } catch (error) {
    console.error("[Academic Reporter Function v2]", error);
    return new Response(
      JSON.stringify({
        error: "Server configuration error. Please check Netlify environment settings and logs."
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff"
        }
      }
    );
  }
}
