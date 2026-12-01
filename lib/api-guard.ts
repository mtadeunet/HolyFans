import type { NextRequest } from 'next/server';

/**
 * Implements ADR 00-002: Rendering and Hosting Model - "the Request-Time
 * Middleware and the Route Handlers are the attack surface; each must be
 * hardened (input caps, rate limiting, fail-closed auth)".
 *
 * Shared route-hardening primitives for the enumerated Route Handlers
 * (checkout, like counter, stock-notification): the per-IP rate-window
 * check, the client-IP extraction that feeds it, and the capped
 * request-body read plus JSON parse. Each endpoint's posture stays
 * local to its handler — its own request log, rate limit, and body cap
 * legitimately differ; only the mechanism is shared.
 */

/**
 * The shared rate window for the in-memory per-IP limit: one minute.
 * Per-instance state — on a serverless fleet each instance enforces
 * its own window, the bound the ADR accepts for these endpoints.
 */
const RATE_WINDOW_MS = 60_000;

/**
 * Prune `ip`'s log to hits inside `windowMs` and return them. Expired
 * entries are dropped in place; the whole log is reset when it grows
 * past an arbitrary bound so hostile IP churn cannot exhaust memory.
 *
 * @param ip - Client IP (see `clientIp`).
 * @param log - The endpoint's request log being enforced.
 * @param windowMs - The window's width in milliseconds.
 * @returns The live timestamps inside the window.
 */
function windowedHits(
  ip: string,
  log: Map<string, number[]>,
  windowMs: number
): number[] {
  const now = Date.now();
  if (log.size > 10_000) {
    log.clear();
  }
  const hits = (log.get(ip) ?? []).filter(
    (timestamp) => now - timestamp < windowMs
  );
  log.set(ip, hits);
  return hits;
}

/**
 * Check whether a client IP is within a rate window, recording the
 * request when it is.
 *
 * @param ip - Client IP (see `clientIp`).
 * @param log - The endpoint's request log being enforced.
 * @param limit - Maximum requests allowed inside the window.
 * @param windowMs - The window's width in milliseconds (defaults to the
 *   shared one-minute `RATE_WINDOW_MS`).
 * @returns `true` when the request may proceed.
 */
export function allowRequest(
  ip: string,
  log: Map<string, number[]>,
  limit: number,
  windowMs: number = RATE_WINDOW_MS
): boolean {
  const hits = windowedHits(ip, log, windowMs);
  if (hits.length >= limit) {
    return false;
  }
  hits.push(Date.now());
  log.set(ip, hits);
  return true;
}

/**
 * Whether `ip` has already spent `limit` hits inside `windowMs` — the
 * check-only half of `allowRequest`, for gates that must decide BEFORE
 * recording an outcome (the middleware auth throttle counts only failed
 * attempts, so a success must never spend a hit).
 *
 * @param ip - Client IP (see `clientIp`).
 * @param log - The gate's request log being enforced.
 * @param limit - Maximum hits allowed inside the window.
 * @param windowMs - The window's width in milliseconds (defaults to
 *   `RATE_WINDOW_MS`).
 * @returns `true` when the gate is exhausted.
 */
export function limitReached(
  ip: string,
  log: Map<string, number[]>,
  limit: number,
  windowMs: number = RATE_WINDOW_MS
): boolean {
  return windowedHits(ip, log, windowMs).length >= limit;
}

/**
 * Record one hit for `ip` without a verdict — the record-only half,
 * paired with `limitReached` for check-then-record gates.
 *
 * @param ip - Client IP (see `clientIp`).
 * @param log - The gate's request log being enforced.
 * @param windowMs - The window's width in milliseconds (defaults to
 *   `RATE_WINDOW_MS`).
 */
export function recordHit(
  ip: string,
  log: Map<string, number[]>,
  windowMs: number = RATE_WINDOW_MS
): void {
  const hits = windowedHits(ip, log, windowMs);
  hits.push(Date.now());
  log.set(ip, hits);
}

/**
 * Extract the client IP for rate limiting, least-spoofable source
 * first: on the Hosting Platform `x-vercel-forwarded-for` is set by the
 * platform itself (client-supplied entries cannot reach it), so its
 * first hop is the true client; `x-real-ip` is a proxy-set fallback;
 * the raw `x-forwarded-for` is client-influenced, so its RIGHTMOST
 * entry — the hop the last proxy observed — is the least-spoofable
 * signal it carries. With none of them (local dev), a fixed key keeps
 * every loopback caller under one bucket.
 *
 * @param request - The incoming request.
 * @returns The client IP string, or `'local'` off-platform.
 */
export function clientIp(request: NextRequest): string {
  const vercelIp = request.headers
    .get('x-vercel-forwarded-for')
    ?.split(',')[0]
    ?.trim();
  if (vercelIp) return vercelIp;

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const hops = request.headers
    .get('x-forwarded-for')
    ?.split(',')
    .map((hop) => hop.trim())
    .filter((hop) => hop.length > 0);
  return hops && hops.length > 0 ? hops[hops.length - 1] : 'local';
}

/**
 * Input cap: read and parse a JSON request body only when it fits the
 * endpoint's cap. The declared `content-length` is checked first, then
 * the actual body length after reading, so oversized bodies are
 * rejected both before and after the read.
 *
 * @param request - The incoming request.
 * @param maxBytes - The endpoint's body cap in bytes.
 * @returns The `JSON.parse` output (untrusted), or `null` when the body
 *   is oversized or not valid JSON.
 */
export async function readCappedJson(
  request: NextRequest,
  maxBytes: number
): Promise<unknown | null> {
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > maxBytes) {
    return null;
  }
  const raw = await request.text();
  if (raw.length > maxBytes) {
    return null;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}
