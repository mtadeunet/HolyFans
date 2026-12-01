/**
 * Implements ADR 00-007: Quality Tooling and CI - "Unit tests cover logic
 * with real behavior."
 *
 * Implements ADR 00-003: Permanent QR Redirect Route — "MUST always
 * resolve successfully (never 404)", and the emitted destination is
 * constrained to an absolute `https:` URL: a stored value that fails
 * the scheme allowlist (hand-edited config, `javascript:`/`http:`/
 * garbage input) resolves the site-root fallback rather than a hostile
 * or broken `Location` header.
 *
 * Covers `app/qrcoderedirect/route.ts`: the `siteConfig.qrcoderedirect`
 * dotted-key read, the whole-document fallback read, the `https:`-only
 * enforcement on both, and the always-resolves fallback. The Edge
 * Config client is mocked at the module boundary; the destination
 * validation runs for real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/qrcoderedirect/route';

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }));

vi.mock('@vercel/edge-config', () => ({ get: getMock }));

const BASE_URL = 'https://example.test';
const SITE_ROOT = `${BASE_URL}/`;

function makeRequest(): NextRequest {
  return new NextRequest(`${BASE_URL}/qrcoderedirect`);
}

/**
 * Read script for the two Edge Config lookups the handler performs:
 * the dotted key first, then the whole `siteConfig` document when the
 * dotted value cannot produce a destination.
 */
function mockReads(dotted: unknown, document: unknown): void {
  getMock.mockImplementation(async (key: string) =>
    key === 'siteConfig.qrcoderedirect' ? dotted : document
  );
}

beforeEach(() => {
  getMock.mockReset();
  vi.stubEnv('EDGE_CONFIG', 'https://edge-config.example.test');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /qrcoderedirect (ADR 00-003)', () => {
  it('redirects to an https destination from the dotted key', async () => {
    mockReads('https://campaign.example.test/drop', undefined);
    const response = await GET(makeRequest());
    expect(response.headers.get('location')).toBe(
      'https://campaign.example.test/drop'
    );
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('redirects to an https destination inside the siteConfig document', async () => {
    mockReads(undefined, {
      sections: { qrcoderedirect: 'https://social.example.test/profile' },
    });
    const response = await GET(makeRequest());
    expect(response.headers.get('location')).toBe(
      'https://social.example.test/profile'
    );
  });

  it.each([
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a protocol-relative URL', '//evil.example.test/x'],
    ['an http: URL', 'http://insecure.example.test'],
    ['a relative path', '/pt'],
    ['garbage', 'not a url'],
  ])(
    'falls back to the site root when the dotted value is %s',
    async (_label, value) => {
      mockReads(value, undefined);
      const response = await GET(makeRequest());
      expect(response.headers.get('location')).toBe(SITE_ROOT);
      expect(response.headers.get('x-robots-tag')).toBe('noindex');
    }
  );

  it('rejects a non-https destination inside the siteConfig document too', async () => {
    mockReads(undefined, {
      sections: { qrcoderedirect: 'javascript:alert(1)' },
    });
    const response = await GET(makeRequest());
    expect(response.headers.get('location')).toBe(SITE_ROOT);
  });

  it('falls back to the site root when no destination is configured', async () => {
    mockReads(undefined, { sections: { qrcoderedirect: '' } });
    const response = await GET(makeRequest());
    expect(response.headers.get('location')).toBe(SITE_ROOT);
  });

  it('always resolves on a store read failure', async () => {
    getMock.mockRejectedValue(new Error('edge config down'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await GET(makeRequest());
      expect(response.headers.get('location')).toBe(SITE_ROOT);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('falls back to the site root when EDGE_CONFIG is unset', async () => {
    vi.stubEnv('EDGE_CONFIG', undefined);
    const response = await GET(makeRequest());
    expect(response.headers.get('location')).toBe(SITE_ROOT);
    expect(getMock).not.toHaveBeenCalled();
  });
});
