/**
 * Implements ADR 00-002: Rendering and Hosting Model — "the Request-Time
 * Middleware and the Route Handlers are the attack surface; each must be
 * hardened (input caps, rate limiting, fail-closed auth)" and "the
 * fail-closed password gate on the Admin Console".
 *
 * The single credential-verification module for the Admin Console's two
 * gatekeepers: the Request-Time Middleware's edge gate on `/admin` and
 * the Server Actions' own check — framework action POSTs can arrive on
 * ANY route path, so the middleware path gate never sees them and each
 * action re-verifies the same Basic credential. Both consume this pure
 * module (no `next/*` imports): it must stay runtime-agnostic — Web
 * Crypto only, so it bundles for the Edge runtime and Node alike.
 */

/**
 * Env-template and trivial values that can never be a real credential —
 * a configured password matching one fails closed exactly like an unset
 * one, so a placeholder deployment secret grants no admin access.
 */
const PLACEHOLDER_PASSWORDS: ReadonlySet<string> = new Set([
  'ADMIN_PASSWORD',
  'password',
  'changeme',
  'admin',
]);

/** Minimum entropy floor for the operator password. */
const MIN_ADMIN_PASSWORD_LENGTH = 12;

/**
 * Whether the configured `ADMIN_PASSWORD` is usable as a credential:
 * set, not a known placeholder, and at least the minimum length. Both
 * gatekeepers fail closed when this rejects.
 *
 * @param expected - `process.env.ADMIN_PASSWORD`.
 * @returns `true` when the configured password may authenticate.
 */
export function adminPasswordConfigured(
  expected: string | undefined
): expected is string {
  return (
    typeof expected === 'string' &&
    expected.length >= MIN_ADMIN_PASSWORD_LENGTH &&
    !PLACEHOLDER_PASSWORDS.has(expected)
  );
}

/**
 * Extract the password half of a Basic `Authorization` header value.
 *
 * @param header - The raw `authorization` header value, or `null`.
 * @returns The submitted password, or `null` when the header is absent,
 *   not Basic, undecodable, or carries no password segment.
 */
export function parseBasicPassword(header: string | null): string | null {
  if (!header || !header.toLowerCase().startsWith('basic ')) return null;
  try {
    const encoded = header.slice(6).trim();
    const decoded =
      typeof atob === 'function'
        ? atob(encoded)
        : Buffer.from(encoded, 'base64').toString('utf8');
    const separatorIndex = decoded.indexOf(':');
    if (separatorIndex === -1) return null;
    return decoded.slice(separatorIndex + 1);
  } catch {
    return null;
  }
}

/**
 * SHA-256 hex of a candidate — comparing fixed-length digests rather
 * than the raw strings makes the check constant-time: the comparison
 * can never short-circuit on a matching prefix of the real password.
 * Web Crypto keeps this valid in both the Edge and Node runtimes.
 */
async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(input)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

/**
 * Verify a Basic `Authorization` header against the configured
 * `ADMIN_PASSWORD` — fail-closed: an unset, placeholder, or too-short
 * configured password and any malformed header all deny.
 *
 * @param header - The raw `authorization` header value, or `null`.
 * @returns `true` only for a well-formed header carrying the configured
 *   password.
 */
export async function verifyAdminCredential(
  header: string | null
): Promise<boolean> {
  const expected = process.env.ADMIN_PASSWORD;
  if (!adminPasswordConfigured(expected)) return false;
  const password = parseBasicPassword(header);
  if (password === null) return false;
  const [candidateDigest, expectedDigest] = await Promise.all([
    sha256Hex(password),
    sha256Hex(expected),
  ]);
  return candidateDigest === expectedDigest;
}
