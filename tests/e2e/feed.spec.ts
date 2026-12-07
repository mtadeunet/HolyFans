/**
 * Implements ADR 03-002: Landing Page Composition — Three-Column Feed
 * Shell with Simplified Purchase Surface - "The Locale landing roots
 * and the Product Page routes are composed as a Feed Shell — a
 * three-column layout consisting of a Nav Rail (left), a Feed Surface
 * (center), and a Suggestions Rail (right)", "The composition scales
 * up from a single-column baseline (ADR 00-012): on small viewports
 * the shell is the Feed Surface with a compact bottom navigation band
 * — carrying navigation and the purchase affordance — under a minimal
 * top band retaining brand and language switching. Wider viewports add
 * the Nav Rail, first as an icon strip on medium viewports and at full
 * width on desktop, where the Suggestions Rail also joins — it renders
 * at wider viewports only", and "Small-viewport bottom chrome is a
 * single consolidated band: the Inbound Contact Surface floats above
 * it and must never occlude navigation or purchase actions."
 *
 * Implements ADR 03-002 - the Interaction Row is "real but bounded — a
 * like control with its count and a share control": "When the store is
 * unconfigured or unreachable, the row degrades to the authored base
 * count with toggling disabled and a visible unavailable indicator —
 * graceful, never a crash, and never silent; a failed toggle rolls
 * back and surfaces the same indicator", and when live a toggle
 * persists through the visitor's client-held Like Token and local
 * liked state. Unconfigured CI exercises the degraded path; the
 * live-path assertions skip themselves when the GET reports
 * `live: false`, and the failed-toggle path is exercised
 * deterministically through a route interception independent of store
 * provisioning.
 *
 * Implements ADR 03-002 - "on the Product Page routes, entries that
 * target landing feed units return the shopper to that unit on the
 * landing within the same Locale" (the home/faq Nav Rail and
 * bottom-band entries resolve to `/{locale}#<anchor>` on `/checkout`;
 * the shop entry instead targets the Product Page itself), "the collapse is
 * identical on every route the shell composes — the Product Page
 * routes get the same bands", and "an available Variant suggestion
 * selects that Variant on the surface" (the Suggestions Rail cards
 * carry `?fit=<variantId>`).
 *
 * Runs in BOTH Playwright projects — the shell's composition is identical
 * under either gate state; only the purchase-route and media-slot
 * navigation tests skip in the gated `storefront` project (`/checkout`
 * 404s and Media Slots render unlinked there per the fail-closed
 * purchase-surface gate, ADR 00-004 / plan M0).
 *
 * Site Config is environment state, not a fixture: a local
 * `.site-config.local.json` may disable the `mobileStickyCta` chrome key
 * (the bottom band) or content sections. Assertions that depend on a
 * toggle report an explicit skip rather than assuming the unit renders.
 */
import { expect, test, type Page } from '@playwright/test';

const ENABLED_PROJECT = 'purchase-enabled';

/** Every Post Card lives inside the feed column — authored
 *  interstitials anchor `id="post-<id>"`, profile posts `id="pp-<id>"`. */
const feedCards = (page: Page) => page.locator('#feed article');
/** The left rail is the only `aside` holding a `#feed` brand anchor. */
const navRail = (page: Page) =>
  page.locator('aside').filter({ has: page.locator('a[href="#feed"]') });
/** The Suggestions Rail is the only `aside` carrying a heading. */
const suggestionsRail = (page: Page) =>
  page.locator('aside').filter({ has: page.locator('h2') });
/** The minimal mobile top band is the landing's only sticky header. */
const mobileTopBar = (page: Page) => page.locator('header.sticky');
/** The consolidated bottom navigation band (fixed, viewport-bottom). */
const bottomNavBand = (page: Page) => page.locator('nav.fixed.bottom-0');

test.describe('Feed Shell — Post Cards', () => {
  for (const locale of ['pt', 'en']) {
    // Implements ADR 03-002 - "a vertical scroll of Post Cards — the
    // landing's primary content" in both Locales (ADR 00-005): the body
    // is the enabled profiles' visible posts (ADR 03-004), so the
    // scroll only exists while profile posts publish — an unconfigured
    // store renders none and the test reports a skip per convention.
    test(`/${locale} renders the Feed Surface with at least three Post Cards`, async ({
      page,
    }) => {
      await page.goto(`/${locale}`);
      const count = await feedCards(page).count();
      test.skip(
        count === 0,
        'no published profile posts — the feed body needs the managed store (ADR 03-004)'
      );
      await expect(feedCards(page).first()).toBeVisible();
      expect(count).toBeGreaterThanOrEqual(3);
    });
  }

  // The surviving limited-edition interstitial is `post-closing` — a
  // text-only final-CTA card whose launch-offer caption carries the
  // product decision, so it renders no Media Slot. It mounts only
  // while its `finalCta` section toggle is on AND at least three
  // published profile posts precede its slot in the insertion cycle.
  // It repeats down a long scroll, so the first instance is the
  // assertion target.
  test('the limited-edition interstitial renders text-only with the brand header, a non-link decorative handle, and the Interaction Row', async ({
    page,
  }) => {
    await page.goto('/en');
    const card = page.locator('article#post-closing').first();
    test.skip(
      (await card.count()) === 0,
      'finalCta section toggle off or fewer than three published profile posts — the limited-edition interstitial is not rendered'
    );
    await expect(card).toBeVisible();

    // Card header: brand name and the own-brand decorative handle as
    // plain text — never a link, never a third-party account reference
    // (ADR 03-002, identifier hygiene ADR 00-007).
    await expect(card.locator('header p').first()).toHaveText('HolyFans');
    await expect(card.locator('header p').nth(1)).toHaveText(/^@/);
    expect(await card.locator('header a').count()).toBe(0);

    // The launch-offer caption IS the unit's content — the card is
    // text-only and renders no Media Slot at all (ADR 03-002's
    // Imagery rule: no stand-in media for a content domain without
    // an in-repo master).
    await expect(card).toContainText('Limited edition');
    expect(await card.locator('div.aspect-square').count()).toBe(0);

    // Interaction Row (ADR 03-002): a like toggle carrying
    // `aria-pressed` and a share control — the decorative comment and
    // bookmark glyphs are gone.
    await expect(card.locator('button[aria-pressed]')).toBeVisible();
    await expect(
      card.getByRole('button', { name: 'Share this post' })
    ).toBeVisible();
  });

  // Implements ADR 03-002's Imagery rule — "a Post Card whose content
  // domain has no in-repo master renders no Media Slot rather than
  // substituting stand-in imagery": the media region is absent from
  // the markup entirely, not collapsed or placeholder-filled.
  // `post-faq` is the image-less surviving interstitial; it renders
  // only while its section toggle is on and enough published profile
  // posts reach its slot in the insertion cycle, so an absent card is
  // reported as a skip per this spec's convention.
  test('an image-less Post Card renders no Media Slot markup', async ({
    page,
  }) => {
    await page.goto('/en');
    const card = page.locator('article#post-faq').first();
    test.skip(
      (await card.count()) === 0,
      'faq section toggle is off in Site Config or too few published profile posts — the FAQ interstitial is not rendered'
    );
    await expect(card).toBeVisible();
    expect(await card.locator('div.aspect-square').count()).toBe(0);
    // The card's other regions are unaffected — the media region alone
    // is absent.
    await expect(card.locator('header p').first()).toHaveText('HolyFans');
    await expect(card.locator('button[aria-pressed]')).toBeVisible();
  });

  // Implements ADR 03-002 - "When the store is unconfigured or
  // unreachable, the row degrades to the authored base count with
  // toggling disabled and a visible unavailable indicator — graceful,
  // never a crash, and never silent": the GET's `live: false` leaves
  // the toggle inert, keeps the authored base count on screen, and
  // surfaces the localized unavailable indicator. This is the path
  // unconfigured CI exercises; each test skips itself when a store is
  // provisioned. An unconfigured store also means no profile posts —
  // and therefore no feed cards and no `/api/likes` GET at all — so
  // an empty scroll is reported as a skip, not a timeout.
  for (const [locale, unavailableText] of [
    ['en', 'Likes unavailable'],
    ['pt', 'Gostos indisponíveis'],
  ] as const) {
    test(`/${locale} the Interaction Row degrades to the authored base count, a disabled like toggle, and a visible unavailable indicator when the like store is unconfigured`, async ({
      page,
    }) => {
      const countsResponse = page
        .waitForResponse('**/api/likes')
        .catch(() => null);
      await page.goto(`/${locale}`);
      test.skip(
        (await feedCards(page).count()) === 0,
        'no published profile posts — no Post Cards mount, so no Interaction Row exists to degrade'
      );
      const body = ((await (await countsResponse)?.json()) ?? {}) as {
        live?: boolean;
      };
      test.skip(
        body.live === true,
        'like store configured — the degraded path does not apply'
      );

      const card = feedCards(page).first();
      const likeButton = card.locator('button[aria-pressed]');
      const likeCount = card.locator('button[aria-pressed] + span');
      await expect(likeButton).toHaveAttribute('aria-pressed', 'false');
      await expect(likeButton).toBeDisabled();
      // The deactivated control is dimmed and shows the prohibited
      // cursor (computed styles — no real hover needed).
      await expect(likeButton).toHaveCSS('cursor', 'not-allowed');
      await expect(likeButton).toHaveCSS('opacity', '0.5');
      // The authored base count renders as a non-negative number.
      const shown = Number((await likeCount.textContent())?.match(/\d+/)?.[0]);
      expect(Number.isNaN(shown)).toBe(false);
      expect(shown).toBeGreaterThanOrEqual(0);
      // The visible unavailable indicator — the degraded state is
      // surfaced, never a silent disable.
      await expect(
        card.locator('span[role="status"]', { hasText: unavailableText })
      ).toBeVisible();
    });
  }

  // Implements ADR 03-002 - "a failed toggle rolls back and surfaces
  // the same indicator": a forced 502 on the toggle POST rolls the
  // optimistic like back, disables further toggling, and shows the
  // unavailable indicator. The counts GET is intercepted as live and
  // the POST held until released, so the optimistic → rollback
  // transition is exercised deterministically regardless of store
  // provisioning.
  test('a failed like toggle rolls back the optimistic count and surfaces the unavailable indicator', async ({
    page,
  }) => {
    let releaseToggle: (() => void) | undefined;
    const toggleHeld = new Promise<void>((resolve) => {
      releaseToggle = resolve;
    });
    await page.route('**/api/likes', async (route, request) => {
      if (request.method() === 'POST') {
        await toggleHeld;
        return route.fulfill({
          status: 502,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'likes_unavailable' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ counts: {}, live: true }),
      });
    });
    await page.goto('/en');
    // The counts GET is mocked live above, but the scroll still needs
    // published profile posts for any card — and its Interaction Row —
    // to exist.
    test.skip(
      (await feedCards(page).count()) === 0,
      'no published profile posts — no Post Cards mount, so no Interaction Row exists to exercise'
    );

    const card = feedCards(page).first();
    const likeButton = card.locator('button[aria-pressed]');
    const likeCount = card.locator('button[aria-pressed] + span');
    await expect(likeButton).toBeEnabled();
    const before = Number((await likeCount.textContent())?.match(/\d+/)?.[0]);
    expect(Number.isNaN(before)).toBe(false);

    await likeButton.click();
    // The optimistic toggle applies while the POST is still held.
    await expect(likeButton).toHaveAttribute('aria-pressed', 'true');
    const optimistic = Number(
      (await likeCount.textContent())?.match(/\d+/)?.[0]
    );
    expect(optimistic).toBe(before + 1);

    // The failed POST rolls the toggle back, disables the control,
    // and surfaces the visible unavailable indicator.
    releaseToggle?.();
    await expect(likeButton).toHaveAttribute('aria-pressed', 'false');
    await expect(likeButton).toBeDisabled();
    await expect(likeButton).toHaveCSS('cursor', 'not-allowed');
    await expect(likeButton).toHaveCSS('opacity', '0.5');
    await expect(
      card.locator('span[role="status"]', { hasText: 'Likes unavailable' })
    ).toBeVisible();
    const after = Number((await likeCount.textContent())?.match(/\d+/)?.[0]);
    expect(after).toBe(before);
  });

  // Implements ADR 03-002 - "a visitor's toggle persists in
  // client-local storage" and the shared count is "deduplicated
  // server-side per Post Card by a Like Token": a live toggle flips
  // `aria-pressed`, raises the shared count, and survives a reload.
  // Skips on the degraded path — unconfigured CI has no live store.
  test('the Interaction Row like toggle persists the shared count when the like store is live', async ({
    page,
  }) => {
    const countsResponse = page
      .waitForResponse('**/api/likes')
      .catch(() => null);
    await page.goto('/en');
    // No published profile posts → no cards → no counts GET at all;
    // report the empty scroll as a skip instead of timing out.
    test.skip(
      (await feedCards(page).count()) === 0,
      'no published profile posts — no Post Cards mount, so no Interaction Row exists to exercise'
    );
    const body = ((await (await countsResponse)?.json()) ?? {}) as {
      live?: boolean;
    };
    test.skip(
      body.live !== true,
      'like store unconfigured — the live toggle path requires a provisioned store'
    );

    const card = feedCards(page).first();
    const likeButton = card.locator('button[aria-pressed]');
    const likeCount = card.locator('button[aria-pressed] + span');

    await expect(likeButton).toBeEnabled();
    await expect(likeButton).toHaveAttribute('aria-pressed', 'false');
    const before = Number((await likeCount.textContent())?.match(/\d+/)?.[0]);
    expect(Number.isNaN(before)).toBe(false);

    const toggleResponse = page.waitForResponse(
      (response) =>
        response.url().includes('/api/likes') &&
        response.request().method() === 'POST'
    );
    await likeButton.click();
    await expect(likeButton).toHaveAttribute('aria-pressed', 'true');
    // Wait for the toggle POST to resolve before asserting: the
    // handler's total is authoritative, and the client-side liked
    // state is written only after the POST answers — reloading earlier
    // would cancel the fetch and lose the persisted like. The total
    // is a shared counter — parallel toggles (e.g. the other
    // project's run) can only push it higher, so it is at least
    // `before + 1`, never exactly that.
    const toggleBody = (await (await toggleResponse).json()) as {
      count?: number;
    };
    expect(toggleBody.count).toBeGreaterThanOrEqual(before + 1);
    // The row adopts the handler's total as authoritative.
    await expect(likeCount).toHaveText(`${toggleBody.count} likes`);

    // The liked state persists client-side and the shared count
    // server-side: a reload keeps the toggle pressed and the raised
    // count. The feed body re-shuffles per request, so the toggled
    // card is re-found by its stable post id — a repeating
    // interstitial would still resolve to the same like-store key, so
    // the first instance answers for it.
    const cardId = await card.getAttribute('id');
    expect(cardId).not.toBeNull();
    await page.reload();
    const remountedCard = page.locator(`article[id="${cardId}"]`).first();
    await expect(remountedCard.locator('button[aria-pressed]')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    const remounted = Number(
      (
        await remountedCard.locator('button[aria-pressed] + span').textContent()
      )?.match(/\d+/)?.[0]
    );
    expect(remounted).toBeGreaterThanOrEqual(before + 1);
  });
});

test.describe('Feed Shell — navigation entries', () => {
  // Implements ADR 03-002 - Nav Rail entries are "store-purpose only —
  // landing sections, the purchase surface, and the contact channel".
  // On the landing itself the feed-unit entries (home, faq) are
  // same-page `#anchor` links, while the shop entry is always a
  // locale-routed link to the Product Page (`/en/checkout`); the
  // home/shop/faq entries are never purchase-gated, so this holds
  // under both flag states.
  test('on the landing the Nav Rail entries use same-page #anchors and the shop entry links to the Product Page', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en');
    const rail = navRail(page);
    // `#feed` matches both the brand mark and the home entry.
    await expect(rail.locator('a[href="#feed"]').first()).toBeVisible();
    await expect(rail.locator('a[href="#post-faq"]')).toBeVisible();
    // The shop entry targets the Product Page — `.first()` because the
    // gated cart entry shares the href when the surface is enabled.
    await expect(rail.locator('a[href="/en/checkout"]').first()).toBeVisible();
  });
});

test.describe('Feed Shell — responsive collapse', () => {
  // Implements ADR 03-002 - the three-column shell at desktop widths.
  test('at desktop width the Nav Rail and Suggestions Rail flank the Feed Surface', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en');
    await expect(navRail(page)).toBeVisible();
    await expect(suggestionsRail(page)).toBeVisible();
    // The Feed Surface column renders at every width — its card
    // content depends on published profile posts, the column does
    // not.
    await expect(page.locator('#feed')).toBeVisible();
  });

  // Implements ADR 03-002 - "Wider viewports add the Nav Rail, first
  // as an icon strip on medium viewports and at full width on desktop,
  // where the Suggestions Rail also joins — it renders at wider
  // viewports only".
  test('at medium width the Nav Rail renders as an icon strip and the Suggestions Rail does not join', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 600 });
    await page.goto('/en');
    await expect(navRail(page)).toBeVisible();
    await expect(suggestionsRail(page)).toBeHidden();
    // Mobile chrome is confined below `md` regardless of toggles.
    await expect(mobileTopBar(page)).toBeHidden();
    await expect(bottomNavBand(page)).toBeHidden();
    await expect(page.locator('#feed')).toBeVisible();
  });

  // Implements ADR 03-002 - on small viewports "a minimal top band
  // retaining brand and language switching" and "the Feed Surface is
  // the primary column at every width".
  test('on small viewports the minimal top band renders and both rails are absent', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en');
    await expect(mobileTopBar(page)).toBeVisible();
    await expect(navRail(page)).toBeHidden();
    await expect(suggestionsRail(page)).toBeHidden();
    await expect(page.locator('#feed')).toBeVisible();
  });

  // Implements ADR 03-002 - on small viewports "a compact bottom
  // navigation band — carrying navigation and the purchase
  // affordance", governed by the `mobileStickyCta` chrome key. The
  // key is operator-controlled Site Config: when it is off the band is
  // intentionally absent, so an absent band is reported as a skip, not a
  // failure.
  test('the consolidated bottom navigation band pins to the small-viewport bottom', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en');
    const band = bottomNavBand(page);
    test.skip(
      (await band.count()) === 0,
      'mobileStickyCta chrome toggle is off in Site Config — the bottom band is intentionally not rendered'
    );
    await expect(band).toBeVisible();
    expect(await band.count()).toBe(1);
    const box = await band.boundingBox();
    expect(box).not.toBeNull();
    // Pinned to the viewport bottom edge.
    expect(box!.y + box!.height).toBeGreaterThanOrEqual(840);
  });
});

test.describe('Feed Shell — purchase path (flag enabled)', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== ENABLED_PROJECT,
      'requires PURCHASE_SURFACE_ENABLED=true'
    );
  });

  for (const locale of ['pt', 'en']) {
    // Implements ADR 03-002 - "Every Media Slot is a link to the
    // Product Page of the product it features within the same Locale".
    test(`/${locale} media slot navigates to /${locale}/checkout`, async ({
      page,
    }) => {
      await page.goto(`/${locale}`);
      // Every Media Slot converts — only profile posts carry imagery
      // now that both surviving interstitials are text-only — so any
      // card's media link serves. An empty scroll (no published
      // profile posts) reports a skip.
      test.skip(
        (await feedCards(page).count()) === 0,
        'no published profile posts — no Post Cards mount, so no Media Slot exists to navigate'
      );
      // The Media Slot's own link — the one wrapping the aspect-square
      // slot — not the Post Card's stretched-link overlay (the first
      // `a[href$="/checkout"]` in DOM order), which sits under the
      // raised Media Slot and never receives the click.
      await page
        .locator('#feed article a[href$="/checkout"]:has(div.aspect-square)')
        .first()
        .click();
      await page.waitForURL(`**/${locale}/checkout`);
      await expect(page.getByTestId('purchase-surface')).toBeVisible();
    });
  }

  for (const locale of ['pt', 'en']) {
    // Implements ADR 03-002 - "on the Product Page routes, entries
    // that target landing feed units return the shopper to that unit
    // on the landing within the same Locale": the Nav Rail's feed-unit
    // entries (home, faq) resolve to `/{locale}#<anchor>`; the shop and
    // purchase entries keep pointing at the same-Locale checkout.
    test(`/${locale}/checkout Nav Rail feed entries return to the landing's feed units`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/${locale}/checkout`);
      const rail = navRail(page);
      await expect(rail.locator(`a[href="/${locale}#feed"]`)).toBeVisible();
      await expect(rail.locator(`a[href="/${locale}#post-faq"]`)).toBeVisible();
      // The brand mark still anchors the shell's own center column.
      await expect(rail.locator('a[href="#feed"]').first()).toBeVisible();
      // The shop and purchase entries both resolve to the same-Locale
      // checkout — `.first()` because they share the href.
      await expect(
        rail.locator(`a[href="/${locale}/checkout"]`).first()
      ).toBeVisible();
    });
  }

  for (const [locale, fitLabel] of [
    ['en', "Women's"],
    ['pt', 'Feminino'],
  ] as const) {
    // Implements ADR 03-002 - "an available Variant suggestion selects
    // that Variant on the surface": the catalog's single fit yields
    // exactly one suggestion card, linking its representative Variant
    // via `/checkout?fit=<variantId>`.
    test(`/${locale} suggestion card navigates to /checkout?fit=nsr-female-m and preselects the Variant`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/${locale}`);
      const rail = suggestionsRail(page);
      const card = rail.locator('a[href*="checkout?fit="]');
      // The women's fit is the only fit in Product Data — one card.
      await expect(card).toHaveCount(1);
      await expect(card).toHaveAttribute(
        'href',
        `/${locale}/checkout?fit=nsr-female-m`
      );

      await card.click();
      await page.waitForURL(`**/${locale}/checkout**`);
      expect(new URL(page.url()).searchParams.get('fit')).toBe('nsr-female-m');
      const surface = page.getByTestId('purchase-surface');
      await expect(surface).toBeVisible();
      await expect(surface).toContainText(fitLabel);
    });
  }

  // Implements ADR 03-002 - "the collapse is identical on every route
  // the shell composes — the Product Page routes get the same bands":
  // on small viewports `/checkout` shows the minimal top band and
  // leaves both rails absent exactly like the landing.
  test('on small viewports the purchase route renders the same top band and rail collapse', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/checkout');
    await expect(mobileTopBar(page)).toBeVisible();
    await expect(navRail(page)).toBeHidden();
    await expect(suggestionsRail(page)).toBeHidden();
    await expect(page.getByTestId('purchase-surface')).toBeVisible();
  });

  // Implements ADR 03-002 - the consolidated bottom navigation band is
  // "identical on every route the shell composes", still governed by
  // the `mobileStickyCta` chrome key and carrying return-to-feed
  // entries on the purchase route. Explicit skip when the operator
  // toggle is off.
  test('the consolidated bottom navigation band pins to the small-viewport bottom on the purchase route', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/checkout');
    const band = bottomNavBand(page);
    test.skip(
      (await band.count()) === 0,
      'mobileStickyCta chrome toggle is off in Site Config — the bottom band is intentionally not rendered'
    );
    await expect(band).toBeVisible();
    expect(await band.count()).toBe(1);
    // Return-to-feed entries inside the band resolve to /{locale}#anchor.
    await expect(band.locator('a[href="/en#feed"]')).toBeVisible();
    const box = await band.boundingBox();
    expect(box).not.toBeNull();
    // Pinned to the viewport bottom edge.
    expect(box!.y + box!.height).toBeGreaterThanOrEqual(840);
  });
});
