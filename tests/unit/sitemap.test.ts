/**
 * Implements ADR 00-016: Search Surface — sitemap inventory, purchase-gate
 * awareness, per-Locale truthful `lastModified` derivation, profile-overlay
 * omission, and index hygiene.
 *
 * The tests run entirely against synthetic filesystem and managed-store
 * fixtures. `fs/promises` is faked at the module boundary: `readdir` backs
 * the profile folder/post enumeration of `lib/profiles-server.ts`, while
 * `stat` supplies controlled mtimes for message catalogs, Product Data, and
 * profile media. The managed-store client factory is faked at its external
 * Redis boundary, but profile enumeration, overlay parsing, media derivation,
 * timestamp selection, and sitemap composition all run for real. No real
 * production filesystem state or Upstash data is read.
 *
 * Identifier hygiene (ADR 00-007): every host and profile slug below is
 * synthetic.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from '@upstash/redis';
import path from 'path';

const { readdirMock, lstatMock, readFileMock, statMock, getManagedStoreMock } =
  vi.hoisted(() => ({
    readdirMock: vi.fn(),
    lstatMock: vi.fn(),
    readFileMock: vi.fn(),
    statMock: vi.fn(),
    getManagedStoreMock: vi.fn(),
  }));

vi.mock('fs/promises', () => ({
  readdir: readdirMock,
  lstat: lstatMock,
  readFile: readFileMock,
  stat: statMock,
}));

vi.mock('@/lib/managed-store', () => ({
  getManagedStore: getManagedStoreMock,
}));

/** Synthetic secure `www` Canonical Origin used as configuration input. */
const ORIGIN = 'https://www.example.test';
const CWD = process.cwd();
const PROFILES_ROOT = path.join(CWD, 'public', 'images', 'profiles');

const PT_CATALOG_TIME = new Date('2024-01-10T10:00:00.000Z');
const PRODUCT_DATA_TIME = new Date('2024-01-15T10:00:00.000Z');
const EN_CATALOG_TIME = new Date('2024-01-20T10:00:00.000Z');
const PROFILE_FOLDER_TIME = new Date('2024-02-01T10:00:00.000Z');
const PROFILE_AVATAR_TIME = new Date('2024-02-03T10:00:00.000Z');
const PROFILE_POST_TIME = new Date('2024-02-05T10:00:00.000Z');
const PROFILE_CAPTION_TIME = new Date('2024-02-07T10:00:00.000Z');

/** A minimal `Dirent` stand-in for a directory entry. */
const dirEntry = (name: string) => ({
  name,
  isDirectory: () => true,
  isFile: () => false,
});

/** A minimal `Dirent` stand-in for a regular-file entry. */
const fileEntry = (name: string) => ({
  name,
  isDirectory: () => false,
  isFile: () => true,
});

/**
 * Build an `ErrnoException`-shaped filesystem failure.
 *
 * @param target - Path being read.
 * @param code - errno-style failure code.
 * @returns The synthetic filesystem error.
 */
function fsError(target: string, code: 'ENOENT' | 'ENOTDIR' | 'EACCES') {
  const error = new Error(`${code}: synthetic filesystem failure: ${target}`);
  (error as NodeJS.ErrnoException).code = code;
  return error;
}

/**
 * Baseline catalog/Product Data mtimes. Their ordering is deliberate:
 * `pt < constants < en`, so Product Data can be proven to raise the
 * Portuguese timestamp of every catalog-backed entry while the newer
 * English catalog remains the truthful maximum for the English entries.
 *
 * @returns Repo-relative required source path → controlled mtime.
 */
function catalogMtimes(): Record<string, Date> {
  return {
    [path.join('messages', 'pt.json')]: PT_CATALOG_TIME,
    [path.join('messages', 'en.json')]: EN_CATALOG_TIME,
    [path.join('lib', 'constants.ts')]: PRODUCT_DATA_TIME,
  };
}

/**
 * Filesystem mtimes for one synthetic model folder. The caption is newest so
 * tests can prove optional editorial sidecars participate in the maximum.
 *
 * @returns Repo-relative profile source path → controlled mtime.
 */
function modelMtimes(): Record<string, Date> {
  return {
    [path.join('public', 'images', 'profiles', 'model-one')]:
      PROFILE_FOLDER_TIME,
    [path.join('public', 'images', 'profiles', 'model-one', 'profile-1.jpg')]:
      PROFILE_AVATAR_TIME,
    [path.join('public', 'images', 'profiles', 'model-one', 'post-1.jpg')]:
      PROFILE_POST_TIME,
    [path.join('public', 'images', 'profiles', 'model-one', 'post-1.txt')]:
      PROFILE_CAPTION_TIME,
  };
}

/**
 * Install a synthetic filesystem. `readdir` exposes only the declared
 * profile folders/files; `stat` resolves exact repo-relative paths from
 * `mtimes` and otherwise raises `ENOENT`. Required-source absence and
 * optional-sidecar absence are therefore exercised through the same error
 * shapes as the real filesystem boundary.
 *
 * @param fixture - Synthetic folders and controlled mtimes to install.
 */
function installFilesystem(fixture: {
  folders?: Record<string, string[]>;
  mtimes?: Record<string, Date>;
  unreadable?: Record<string, 'ENOENT' | 'ENOTDIR' | 'EACCES'>;
}): void {
  const folders = fixture.folders ?? {};
  const mtimes = fixture.mtimes ?? {};
  const unreadable = fixture.unreadable ?? {};

  readdirMock.mockImplementation(async (directory: string) => {
    if (directory === PROFILES_ROOT) {
      return Object.keys(folders).map(dirEntry);
    }
    const slug = path.basename(directory);
    if (
      directory === path.join(PROFILES_ROOT, slug) &&
      folders[slug] !== undefined
    ) {
      return folders[slug].map(fileEntry);
    }
    throw fsError(directory, 'ENOENT');
  });

  lstatMock.mockImplementation(async (target: string) => {
    const slug = path.basename(target);
    if (
      target === path.join(PROFILES_ROOT, slug) &&
      folders[slug] !== undefined
    ) {
      return { isDirectory: () => true };
    }
    throw fsError(target, 'ENOENT');
  });

  readFileMock.mockImplementation(async (target: string) => {
    throw fsError(String(target), 'ENOENT');
  });

  statMock.mockImplementation(async (target: string) => {
    const key = path.relative(CWD, target);
    if (unreadable[key] !== undefined) {
      throw fsError(target, unreadable[key]);
    }
    const mtime = mtimes[key];
    if (mtime === undefined) {
      throw fsError(target, 'ENOENT');
    }
    return { mtime };
  });
}

/**
 * A fake managed-store client exposing exactly the pipelined `GET` surface
 * the profile enumeration uses.
 *
 * @param docs - Stored `profile:<slug>` documents in pipeline order.
 * @returns The fake Redis client.
 */
function makeStore(docs: unknown[]): Redis {
  const pipeline = {
    get: vi.fn(() => pipeline),
    exec: vi.fn(async () => docs),
  };
  return {
    pipeline: vi.fn(() => pipeline),
  } as unknown as Redis;
}

/**
 * A sparse operator overlay document for the synthetic model. Even when its
 * content equals the filesystem defaults, its mere presence is untimestamped
 * operator state under ADR 00-016.
 *
 * @param overrides - Fields to replace on the document.
 * @returns The stored document shape.
 */
function overlayDocument(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    avatar: '',
    posts: {},
    ...overrides,
  };
}

/** Install the one-model filesystem fixture and its baseline mtimes. */
function installModelFixture(
  options: {
    mtimes?: Record<string, Date>;
    omitMtimes?: string[];
    unreadable?: Record<string, 'ENOENT' | 'ENOTDIR' | 'EACCES'>;
  } = {}
): void {
  const mtimes = {
    ...catalogMtimes(),
    ...modelMtimes(),
    ...options.mtimes,
  };
  for (const omitted of options.omitMtimes ?? []) {
    delete mtimes[omitted];
  }
  installFilesystem({
    folders: {
      'model-one': ['post-1.jpg', 'post-1.txt', 'profile-1.jpg'],
    },
    mtimes,
    unreadable: options.unreadable,
  });
}

/**
 * Import and execute the sitemap with a deterministic Canonical Origin.
 * `SITE_CONFIG.url` is module-evaluation state, so the module registry is
 * reset before every import rather than depending on process-wide env state.
 *
 * @returns The generated sitemap entries.
 */
async function runSitemap() {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', ORIGIN);
  const { default: sitemap } = await import('@/app/sitemap');
  return sitemap();
}

/**
 * Find a sitemap entry by exact URL, failing the test if it is absent.
 *
 * @param entries - Generated sitemap entries.
 * @param url - Exact canonical entry URL.
 * @returns The matching entry.
 */
function entryFor(
  entries: Awaited<ReturnType<typeof runSitemap>>,
  url: string
) {
  const entry = entries.find((candidate) => candidate.url === url);
  if (entry === undefined) {
    throw new Error(`missing expected sitemap entry: ${url}`);
  }
  return entry;
}

beforeEach(() => {
  vi.resetModules();
  readdirMock.mockReset();
  lstatMock.mockReset();
  readFileMock.mockReset();
  statMock.mockReset();
  getManagedStoreMock.mockReset();
  getManagedStoreMock.mockReturnValue(null);
  vi.stubEnv('PURCHASE_SURFACE_ENABLED', undefined);
  installFilesystem({ mtimes: catalogMtimes() });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('sitemap inventory and purchase gate (ADR 00-016)', () => {
  it('omits every checkout entry while the purchase gate is closed', async () => {
    const entries = await runSitemap();

    expect(entries).toHaveLength(4);
    expect(entries.some((entry) => entry.url.endsWith('/checkout'))).toBe(
      false
    );
    expect(entryFor(entries, `${ORIGIN}/pt`)).toBeDefined();
    expect(entryFor(entries, `${ORIGIN}/en/contact`)).toBeDefined();
  });

  it('includes exactly the Locale purchase surfaces when the gate is open', async () => {
    vi.stubEnv('PURCHASE_SURFACE_ENABLED', 'true');
    const entries = await runSitemap();

    const checkoutUrls = entries
      .map((entry) => entry.url)
      .filter((url) => url.endsWith('/checkout'));
    expect(checkoutUrls).toEqual([
      `${ORIGIN}/pt/checkout`,
      `${ORIGIN}/en/checkout`,
    ]);
  });

  it('keeps success and cancel session landings out of the inventory even when checkout is open', async () => {
    vi.stubEnv('PURCHASE_SURFACE_ENABLED', 'true');
    const entries = await runSitemap();

    expect(
      entries.some(
        (entry) =>
          entry.url.includes('/checkout/success') ||
          entry.url.includes('/checkout/cancel')
      )
    ).toBe(false);
  });

  it('emits exactly pt/en/x-default language alternates on every entry', async () => {
    vi.stubEnv('PURCHASE_SURFACE_ENABLED', 'true');
    const entries = await runSitemap();

    for (const entry of entries) {
      const languages = entry.alternates?.languages ?? {};
      expect(Object.keys(languages).sort()).toEqual(['en', 'pt', 'x-default']);
      expect(languages['x-default']).toBe(languages.pt);
    }
    expect(
      entryFor(entries, `${ORIGIN}/pt/checkout`).alternates?.languages
    ).toEqual({
      pt: `${ORIGIN}/pt/checkout`,
      en: `${ORIGIN}/en/checkout`,
      'x-default': `${ORIGIN}/pt/checkout`,
    });
  });
});

describe('sitemap truthful lastModified derivation (ADR 00-016)', () => {
  it('derives catalog-backed entries per Locale from catalog plus Product Data — pt and en timestamps may differ', async () => {
    const entries = await runSitemap();

    // Ordering is pt catalog < Product Data < en catalog. Because landing
    // and contact copy both interpolate product-owned values, constants.ts
    // is authoritative for these entries too — not only for checkout.
    expect(entryFor(entries, `${ORIGIN}/pt/contact`).lastModified).toEqual(
      PRODUCT_DATA_TIME
    );
    expect(entryFor(entries, `${ORIGIN}/en/contact`).lastModified).toEqual(
      EN_CATALOG_TIME
    );
    expect(entryFor(entries, `${ORIGIN}/pt`).lastModified).toEqual(
      PRODUCT_DATA_TIME
    );
    expect(entryFor(entries, `${ORIGIN}/en`).lastModified).toEqual(
      EN_CATALOG_TIME
    );
  });

  it('includes lib/constants.ts in each product entry maximum without copying across Locales', async () => {
    vi.stubEnv('PURCHASE_SURFACE_ENABLED', 'true');
    const entries = await runSitemap();

    // Ordering is pt catalog < Product Data < en catalog. If constants.ts
    // were omitted, pt would incorrectly keep PT_CATALOG_TIME; if one
    // Locale were copied to the other, en would not keep EN_CATALOG_TIME.
    expect(entryFor(entries, `${ORIGIN}/pt/checkout`).lastModified).toEqual(
      PRODUCT_DATA_TIME
    );
    expect(entryFor(entries, `${ORIGIN}/en/checkout`).lastModified).toEqual(
      EN_CATALOG_TIME
    );
  });

  it('omits lastModified when a required catalog source is missing rather than fabricating or copying one', async () => {
    const mtimes = catalogMtimes();
    delete mtimes[path.join('messages', 'en.json')];
    installFilesystem({ mtimes });

    const entries = await runSitemap();
    const enContact = entryFor(entries, `${ORIGIN}/en/contact`);
    const enLanding = entryFor(entries, `${ORIGIN}/en`);

    expect('lastModified' in enContact).toBe(false);
    expect('lastModified' in enLanding).toBe(false);
    expect(entryFor(entries, `${ORIGIN}/pt/contact`).lastModified).toEqual(
      PRODUCT_DATA_TIME
    );
  });

  it('omits lastModified when Product Data is unreadable for every catalog-backed entry', async () => {
    vi.stubEnv('PURCHASE_SURFACE_ENABLED', 'true');
    const mtimes = catalogMtimes();
    delete mtimes[path.join('lib', 'constants.ts')];
    installFilesystem({ mtimes });

    const entries = await runSitemap();

    for (const url of [
      `${ORIGIN}/pt`,
      `${ORIGIN}/pt/checkout`,
      `${ORIGIN}/pt/contact`,
      `${ORIGIN}/en`,
      `${ORIGIN}/en/checkout`,
      `${ORIGIN}/en/contact`,
    ]) {
      expect('lastModified' in entryFor(entries, url)).toBe(false);
    }
  });
});

describe('sitemap profile overlay and filesystem rules (ADR 00-016)', () => {
  it('derives a no-overlay profile entry from filesystem media plus the Locale catalog and Product Data, including caption sidecars', async () => {
    installModelFixture();
    getManagedStoreMock.mockReturnValue(makeStore([null]));

    const entries = await runSitemap();
    const profilePt = entryFor(entries, `${ORIGIN}/pt/u/model-one`);
    const profileEn = entryFor(entries, `${ORIGIN}/en/u/model-one`);

    // The caption sidecar is newer than both catalogs and every other
    // filesystem source, so it is the truthful maximum in both Locales.
    expect(profilePt.lastModified).toEqual(PROFILE_CAPTION_TIME);
    expect(profileEn.lastModified).toEqual(PROFILE_CAPTION_TIME);
    expect(entryFor(entries, `${ORIGIN}/pt`).lastModified).toEqual(
      PROFILE_CAPTION_TIME
    );
  });

  it('treats an absent caption sidecar as optional while still using the newest required media source', async () => {
    installModelFixture({
      omitMtimes: [
        path.join('public', 'images', 'profiles', 'model-one', 'post-1.txt'),
      ],
    });
    getManagedStoreMock.mockReturnValue(makeStore([null]));

    const entries = await runSitemap();

    expect(entryFor(entries, `${ORIGIN}/pt/u/model-one`).lastModified).toEqual(
      PROFILE_POST_TIME
    );
  });

  it('includes Product Data in a profile entry maximum when the profile filesystem is older', async () => {
    const olderProfileTimes = {
      [path.join('public', 'images', 'profiles', 'model-one')]: new Date(
        '2024-01-11T10:00:00.000Z'
      ),
      [path.join('public', 'images', 'profiles', 'model-one', 'profile-1.jpg')]:
        new Date('2024-01-12T10:00:00.000Z'),
      [path.join('public', 'images', 'profiles', 'model-one', 'post-1.jpg')]:
        new Date('2024-01-13T10:00:00.000Z'),
      [path.join('public', 'images', 'profiles', 'model-one', 'post-1.txt')]:
        new Date('2024-01-14T10:00:00.000Z'),
    };
    installModelFixture({ mtimes: olderProfileTimes });
    getManagedStoreMock.mockReturnValue(makeStore([null]));

    const entries = await runSitemap();

    // pt catalog is older than Product Data while en catalog is newer,
    // proving the profile entry composes both per-Locale sources instead
    // of copying either a profile-only or cross-Locale timestamp.
    expect(entryFor(entries, `${ORIGIN}/pt/u/model-one`).lastModified).toEqual(
      PRODUCT_DATA_TIME
    );
    expect(entryFor(entries, `${ORIGIN}/en/u/model-one`).lastModified).toEqual(
      EN_CATALOG_TIME
    );
    expect(entryFor(entries, `${ORIGIN}/pt`).lastModified).toEqual(
      PRODUCT_DATA_TIME
    );
  });

  it('forces omission on profile entries and the landing when any stored overlay document exists', async () => {
    installModelFixture();
    getManagedStoreMock.mockReturnValue(makeStore([overlayDocument()]));

    const entries = await runSitemap();
    const profilePt = entryFor(entries, `${ORIGIN}/pt/u/model-one`);
    const profileEn = entryFor(entries, `${ORIGIN}/en/u/model-one`);
    const landingPt = entryFor(entries, `${ORIGIN}/pt`);
    const landingEn = entryFor(entries, `${ORIGIN}/en`);

    expect('lastModified' in profilePt).toBe(false);
    expect('lastModified' in profileEn).toBe(false);
    expect('lastModified' in landingPt).toBe(false);
    expect('lastModified' in landingEn).toBe(false);
    expect(entryFor(entries, `${ORIGIN}/pt/contact`).lastModified).toEqual(
      PRODUCT_DATA_TIME
    );
  });

  it('omits profile and landing timestamps when a required profile media source is unreadable', async () => {
    installModelFixture({
      unreadable: {
        [path.join('public', 'images', 'profiles', 'model-one', 'post-1.jpg')]:
          'EACCES',
      },
    });
    getManagedStoreMock.mockReturnValue(makeStore([null]));

    const entries = await runSitemap();
    const profilePt = entryFor(entries, `${ORIGIN}/pt/u/model-one`);
    const landingPt = entryFor(entries, `${ORIGIN}/pt`);

    expect('lastModified' in profilePt).toBe(false);
    expect('lastModified' in landingPt).toBe(false);
    expect(entryFor(entries, `${ORIGIN}/pt/contact`).lastModified).toEqual(
      PRODUCT_DATA_TIME
    );
  });

  it('omits disabled profiles from the route inventory entirely', async () => {
    installModelFixture();
    getManagedStoreMock.mockReturnValue(
      makeStore([overlayDocument({ enabled: false })])
    );

    const entries = await runSitemap();

    expect(entries.some((entry) => entry.url.includes('/u/model-one'))).toBe(
      false
    );
  });
});
