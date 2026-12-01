/**
 * Implements ADR 00-007: Quality Tooling and CI - "Unit tests cover logic
 * with real behavior."
 *
 * Implements ADR 00-002: Rendering and Hosting Model - "the Request-Time
 * Middleware and the Route Handlers are the attack surface; each must be
 * hardened (input caps, rate limiting, fail-closed auth)".
 *
 * Covers `lib/api-guard.ts`: `clientIp`'s least-spoofable-source
 * precedence — the platform-set `x-vercel-forwarded-for` first, then
 * `x-real-ip`, then the RIGHTMOST `x-forwarded-for` hop (the leftmost
 * is client-supplied and spoofable) — and the check-only/record-only
 * rate-window pair (`limitReached`/`recordHit`) the proxy auth throttle
 * composes.
 */
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import {
  allowRequest,
  clientIp,
  limitReached,
  recordHit,
} from '@/lib/api-guard';

function makeRequest(headers: Record<string, string>): NextRequest {
  return new NextRequest('https://example.test/api/endpoint', { headers });
}

describe('clientIp (ADR 00-002)', () => {
  it('prefers the first x-vercel-forwarded-for hop — the platform-set chain', () => {
    const request = makeRequest({
      'x-vercel-forwarded-for': '203.0.113.10, 198.51.100.1',
      'x-forwarded-for': '203.0.113.99',
    });
    expect(clientIp(request)).toBe('203.0.113.10');
  });

  it('ignores a client-supplied x-forwarded-for when the platform header is present', () => {
    // A spoofed leftmost XFF can never reach the rate-key on Vercel:
    // the platform header wins outright.
    const request = makeRequest({
      'x-vercel-forwarded-for': '203.0.113.10',
      'x-forwarded-for': '6.6.6.6, 203.0.113.10',
    });
    expect(clientIp(request)).toBe('203.0.113.10');
  });

  it('falls back to x-real-ip off-platform', () => {
    const request = makeRequest({
      'x-real-ip': '198.51.100.7',
      'x-forwarded-for': '203.0.113.10',
    });
    expect(clientIp(request)).toBe('198.51.100.7');
  });

  it('takes the RIGHTMOST x-forwarded-for hop — the least-spoofable signal', () => {
    // The client controls the leftmost entries; the rightmost is the
    // hop the last proxy observed.
    const request = makeRequest({
      'x-forwarded-for': '6.6.6.6, 198.51.100.20',
    });
    expect(clientIp(request)).toBe('198.51.100.20');
  });

  it("answers 'local' when no forwarding header is present", () => {
    expect(clientIp(makeRequest({}))).toBe('local');
  });
});

describe('limitReached / recordHit — the check-then-record pair', () => {
  it('lets only failures spend hits — check-only before the gate, record after', () => {
    const log = new Map<string, number[]>();
    // The throttle pattern: check before the expensive/secret work,
    // record only the denied outcome.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(limitReached('203.0.113.1', log, 10, 60_000)).toBe(false);
      recordHit('203.0.113.1', log, 60_000);
    }
    // The eleventh would exceed the window — denied before any work.
    expect(limitReached('203.0.113.1', log, 10, 60_000)).toBe(true);
    // A different IP keeps its own window.
    expect(limitReached('203.0.113.2', log, 10, 60_000)).toBe(false);
  });

  it('slides the window — expired hits free the key', () => {
    const log = new Map<string, number[]>();
    const now = Date.now();
    // Seed hits outside a one-second window directly.
    log.set('203.0.113.3', [now - 5_000, now - 4_000]);
    expect(limitReached('203.0.113.3', log, 1, 1_000)).toBe(false);
  });

  it('allowRequest keeps its record-and-verdict contract with a custom window', () => {
    const log = new Map<string, number[]>();
    expect(allowRequest('203.0.113.4', log, 2, 60_000)).toBe(true);
    expect(allowRequest('203.0.113.4', log, 2, 60_000)).toBe(true);
    expect(allowRequest('203.0.113.4', log, 2, 60_000)).toBe(false);
  });
});
