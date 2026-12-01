/**
 * Implements ADR 00-007: Quality Tooling and CI - "Unit tests cover logic
 * with real behavior."
 *
 * Implements ADR 00-002: Rendering and Hosting Model - "the Request-Time
 * Middleware and the Route Handlers are the attack surface; each must be
 * hardened." These regression tests pin the app-level response hardening
 * contract: baseline headers, Report-Only CSP, no app-level HSTS override,
 * and the development-only `'unsafe-eval'` escape hatch.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config.mjs';

type HeaderEntry = {
  key: string;
  value: string;
};

type HeaderRule = {
  source: string;
  headers: HeaderEntry[];
};

type SecurityConfig = {
  poweredByHeader?: boolean;
  headers?: () => Promise<HeaderRule[]>;
};

type ConfigSnapshot = {
  poweredByHeader: boolean;
  headerRules: HeaderRule[];
};

const importedConfig = nextConfig as unknown as SecurityConfig;
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

const CHILD_IMPORT_SCRIPT = `
const { default: config } = await import('./next.config.mjs');
const headerRules = await config.headers();
process.stdout.write(JSON.stringify({
  poweredByHeader: config.poweredByHeader,
  headerRules,
}));
`;

function headersFromRules(rules: HeaderRule[]): Map<string, string> {
  const rule = rules.find(({ source }) => source === '/:path*');
  if (!rule) {
    throw new Error('Expected a security-header rule for /:path*');
  }
  return new Map(
    rule.headers.map(({ key, value }) => [key.toLowerCase(), value])
  );
}

async function headersFromConfig(
  config: SecurityConfig
): Promise<Map<string, string>> {
  if (!config.headers) {
    throw new Error('Expected next.config.mjs to export a headers function');
  }
  return headersFromRules(await config.headers());
}

function requiredHeader(headers: Map<string, string>, key: string): string {
  const value = headers.get(key);
  if (value === undefined) {
    throw new Error(`Expected response header ${key}`);
  }
  return value;
}

function loadConfigInFreshNodeProcess(
  nodeEnv: 'development' | 'production' | 'test'
): ConfigSnapshot {
  const stdout = execFileSync(
    process.execPath,
    ['--input-type=module', '--eval', CHILD_IMPORT_SCRIPT],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: nodeEnv },
      maxBuffer: 1024 * 1024,
    }
  );
  return JSON.parse(stdout) as ConfigSnapshot;
}

describe('next.config.mjs security headers (ADR 00-002)', () => {
  it('disables framework powered-by disclosure', () => {
    expect(importedConfig.poweredByHeader).toBe(false);
  });

  it('emits the baseline hardening headers with their expected values', async () => {
    const headers = await headersFromConfig(importedConfig);

    expect(requiredHeader(headers, 'x-content-type-options')).toBe('nosniff');
    expect(requiredHeader(headers, 'x-frame-options')).toBe('DENY');
    expect(requiredHeader(headers, 'referrer-policy')).toBe(
      'strict-origin-when-cross-origin'
    );
    expect(requiredHeader(headers, 'permissions-policy')).toBe(
      'camera=(), microphone=(), geolocation=()'
    );
  });

  it('emits CSP only as report-only, never as an enforced CSP', async () => {
    const headers = await headersFromConfig(importedConfig);

    expect(headers.has('content-security-policy-report-only')).toBe(true);
    expect(headers.has('content-security-policy')).toBe(false);
  });

  it('omits the unsafe-eval escape hatch outside development', async () => {
    const headers = await headersFromConfig(importedConfig);
    const csp = requiredHeader(headers, 'content-security-policy-report-only');

    expect(csp).not.toContain("'unsafe-eval'");
  });

  it('does not emit an app-level Strict-Transport-Security override', async () => {
    const headers = await headersFromConfig(importedConfig);

    expect(headers.has('strict-transport-security')).toBe(false);
  });

  it('pins key CSP anti-framing and object-embedding directives', async () => {
    const headers = await headersFromConfig(importedConfig);
    const csp = requiredHeader(headers, 'content-security-policy-report-only');
    const directives = csp.split(';').map((directive) => directive.trim());

    expect(directives).toContain("frame-ancestors 'none'");
    expect(directives).toContain("object-src 'none'");
  });
});

describe('CSP environment split (ADR 00-002)', () => {
  it.each(['production', 'test'] as const)(
    'omits unsafe-eval in a fresh %s module load',
    (nodeEnv) => {
      const snapshot = loadConfigInFreshNodeProcess(nodeEnv);
      const headers = headersFromRules(snapshot.headerRules);
      const csp = requiredHeader(
        headers,
        'content-security-policy-report-only'
      );

      expect(snapshot.poweredByHeader).toBe(false);
      expect(csp).not.toContain("'unsafe-eval'");
    }
  );

  it('includes unsafe-eval in a fresh development module load', () => {
    const snapshot = loadConfigInFreshNodeProcess('development');
    const headers = headersFromRules(snapshot.headerRules);
    const csp = requiredHeader(headers, 'content-security-policy-report-only');
    const scriptSrc = csp
      .split(';')
      .map((directive) => directive.trim())
      .find((directive) => directive.startsWith('script-src '));

    expect(scriptSrc).toBeDefined();
    expect(scriptSrc).toContain("'unsafe-eval'");
  });
});
