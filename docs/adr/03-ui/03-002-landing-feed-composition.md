# ADR 03-002: Landing Page Composition — Three-Column Feed Shell with Simplified Purchase Surface

## Status

Proposed

## Related

ADR 00-001 (Application Framework — Next.js)
ADR 00-002 (Rendering and Hosting Model)
ADR 00-004 (Commerce and Checkout)
ADR 00-005 (Internationalization)
ADR 00-006 (Media and Asset Pipeline)
ADR 00-007 (Quality Tooling and CI)
ADR 00-008 (Analytics and Consent)
ADR 00-009 (WhatsApp Deep-Link Channels — withdrawn)
ADR 00-010 (Pre-order and Stock Notification)
ADR 00-011 (Page Model and Product Routes)
ADR 00-012 (Platform Posture)
ADR 00-014 (Contact Channel)
ADR 03-001 (Design System and Visual Identity)
ADR 03-004 (Model Profiles — Creator-Attributed Post Cards and Profile Routes)

## Context

The Storefront's landing began as a stacked sequence of marketing
sections (hero, social proof, product block, craftsmanship, FAQ,
closing call to action) beneath a classic header, above a classic
footer — a competent premium retail page that presented the small
catalog as a conventional marketing funnel rather than as editorial
content, with the path from product discovery to purchase passing
through a separate cart-review step.

The owner has approved a restyle that mirrors the three-column
social-feed composition used by a creator-subscription platform reference:
a left navigation rail, a center feed of post-style cards, and a right
suggestions rail. The owner has also decided that the Product Page
joins the composition, so discovery and conversion present inside one
chrome system rather than switching to a different page frame at the
decisive step. The Storefront takes the *pattern* only — HolyFans
branding, copy, and imagery exclusively. Identifier hygiene (ADR 00-007)
forbids carrying any third-party brand assets, names, copy, or account
references into tracked files; the reference layout is a composition
pattern, not a source of content.

The owner has since narrowed the feed's content model: the landing's
feed body is persona content — the visible posts of enabled Model
Profiles, shuffled per request (ADR 03-004) — and the authored Post
Card set is reduced to two surviving units carried as interstitials
inside that scroll: the limited-edition closing unit — the closing
call to action, a text-only card carrying the limited-edition
launch-offer copy — and the FAQ island. The remaining authored
units — the hero and the premium-features modal chrome it opened,
the leading product units, and the craftsmanship and social-proof
units — are retired from the landing.

The architecture constrains the shape the restyle can take. ADR 00-002
confines request-time compute to an enumerated dynamic surface; within
it, dedicated endpoints backed by a managed store give the feed's like
affordance a real, shared count and the purchase surface's Pre-order
state a consented email capture (ADR 00-010), while comments and other
attributed social mechanics remain outside the boundary. ADR 00-008
permits only Cookieless Analytics plus purpose-bound consented
collection, so the row emits no tracking signal, its per-visitor dedup
rests on an anonymous, self-generated client-held token feeding
aggregate counts only, and the capture stores nothing beyond the
consented email. ADR 00-004 fixes the
commerce contract (client-side
Cart, server-side re-validation, PSP Hosted Checkout), which any new
purchase presentation must preserve. ADR 00-005 requires every
user-facing string in both Locales. The canonical Brand Palette and
Design Tokens of ADR 03-001 remain the visual system; the restyle works
within them. The WhatsApp deep-link contact and share surfaces are
withdrawn in full (ADR 00-009) and impose no constraint on the
composition; the contact channel is served by the Contact Page of
ADR 00-014. Site Config's section
and chrome toggles — stored in
Edge Config and operated through the Admin Console — must keep working
for already-saved configurations; the mapping from toggles to visible
units needs a defined meaning under the new composition. ADR 00-011
fixes the page model: the conversion surface's canonical host is a
per-product Product Page route, so feed media and suggestions resolve
to the product they feature.

## Decision

The Locale landing roots and the Product Page routes are composed as a
**Feed Shell** — a three-column layout consisting of a **Nav Rail**
(left), a **Feed Surface** (center), and a **Suggestions Rail** (right).
Purchase intent raised anywhere in the shell resolves at a **Simplified
Purchase Surface** — the composition's single conversion endpoint,
rendered inside the shell on each Product Page route (ADR 00-011). One
decision: the
composition model of the browse-and-purchase flow and the rules the
composition obeys.

- **Scope.** The Feed Shell is the composition of the Locale landing
  roots and the Product Page routes — the browse-and-purchase flow. It is
  the entire chrome on those routes: the classic site header and footer
  do not render on either — the Nav Rail carries brand and navigation,
  and the Suggestions Rail carries the legal links. Every other route —
  the post-checkout success and cancel pages, auxiliary and legal
  pages, and the Admin Console — keeps the classic header/footer
  chrome, still governed by the existing Site Config chrome toggles.
  The post-checkout pages are PSP-return endpoints outside the browsing
  flow: they present a terminal payment outcome and keep the focused
  classic chrome rather than feed affordances.
- **Nav Rail.** A fixed column holding the brand mark, a store-adapted
  list of icon-and-label navigation entries, and language switching.
  Entries are
  store-purpose only — landing sections, the purchase surface, and the
  contact channel through the Contact Page of ADR 00-014.
  Social-platform concepts are not carried over,
  except creator profiles: a Model Profile is an authored persona and a
  route of attributed editorial content — creator attribution only, not
  a visitor account (ADR 03-004). Messages and notifications remain
  excluded. Every entry resolves wherever
  the shell renders: on the Product Page routes, entries that target
  landing feed units return the shopper to that unit on the landing within the
  same Locale.
- **Feed Surface.** The shell's center column and primary content
  region. On the landing roots its body is the profile post scroll —
  the visible posts of every enabled Model Profile, collected and
  shuffled per request (ADR 03-004) — into which the surviving
  authored units are inserted as **interstitials**: the authored
  Post Card registry carries only two units, the limited-edition
  closing unit and the FAQ island, and the scroll inserts one
  interstitial per every three profile posts, cycling through the
  section-enabled set in authored order — the limited-edition
  closing unit, the FAQ island, and around again; an interstitial
  whose section toggle is off leaves the cycle. Each Post Card —
  profile post or authored interstitial — is a self-contained unit:
  a header carrying the author's avatar, name, and a decorative
  handle string
  (own-brand attribution for authored units, the profile's
  attribution and Profile Route link per the author override of ADR
  03-004 — never a third-party account reference); localized caption
  copy; a **Media Slot** for posts carrying imagery; and an
  **Interaction Row**. On a Product Page
  route the Feed Surface carries a single occupant — the Simplified
  Purchase Surface, presented as a plain centered panel inside the
  column, not as a Post Card: the conversion surface carries no
  interaction affordances and no Media Slot link, because it is the
  destination those affordances resolve to. The column's measure and
  rhythm are shared across every route the shell composes, so a
  Product Page reads as the same composition.
- **Media Slots convert.** Every Media Slot is a link to the Product
  Page of the product it features within the same Locale (ADR 00-011)
  — seeing a product image and tapping it is the primary path to
  purchase.
- **Interaction Row.** Each Post Card carries a row of social-style
  affordances that is real but bounded — a like control with its
  count and a share control:
  - **Likes are shared counters.** The displayed like count is the
    sum of an authored base count — part of the Post Card's
    code-managed content — and a shared delta persisted server-side
    in the managed store of ADR 00-002. A visitor's toggle persists
    in client-local storage — an Island per ADR 00-001 — and is
    deduplicated server-side per Post Card by a **Like Token**: an
    anonymous, self-generated per-browser identifier held in
    client-side storage, never a cookie, sent only with the toggle
    request. The like counter Route Handler enumerated in ADR 00-002
    serves counts and records toggles; it is hardened like the
    checkout endpoint — input caps, IP rate limiting, fail-closed.
    When the store is unconfigured or unreachable, the row degrades
    to the authored base count with toggling disabled and a visible
    unavailable indicator — graceful, never a crash, and never
    silent; a failed toggle rolls back and surfaces the same
    indicator. The managed store additionally stamps each newly
    recorded like in a per-post last-like record — marking the last
    like event, never rewound by unlikes — exposed only as
    aggregates (per-post totals, last-like times, and store health)
    in the Admin Console, never as Like Token membership (ADR
    00-008).
  - **Share is a client-resolved affordance.** The comment and
    bookmark glyphs are replaced by a share control that invokes the
    visitor device's native share capability with the Post Card's
    anchored URL on the Store Domain, falling back to clipboard copy
    where the capability is unsupported. Sharing transmits nothing
    to the Storefront — it resolves entirely on the visitor's device.
  - **No comments, no attribution, no measurement.** The row feeds
    aggregate counts only and emits no analytics signal; the Like
    Token identifies no person and stays inside the cookieless,
    no-personal-data posture of ADR 00-008.
- **Suggestions Rail.** A column of product and Variant suggestion cards
  with a discovery call-to-action and the legal links (privacy, terms)
  at its foot. The rail renders on the Product Page routes as well,
  where
  its suggestion cards stay Variant-relevant: each card presents its
  fit's first purchasable Variant — an available Variant suggestion
  selects that Variant on the surface, while a fit with no
  purchasable Variant is shown badged but never offered as a
  purchasable path — its Variants' surface presence is the Pre-order
  state (ADR 00-010).
- **Simplified Purchase Surface.** The Product Page presents the single
  decision the shopper must make: Variant selection,
  quantity, the VAT-inclusive EUR price (display-only per ADR 00-004,
  not PSP tax semantics), and one purchase action that
  submits the selection into the existing checkout path — server-side
  re-validation and the PSP's Hosted Checkout per ADR 00-004, including
  its drift and degradation behaviors. There is no cart-review
  presentation; the Cart remains the shopper-held collection underneath
  (a single line), preserving cancel-preserved and drift-correction
  semantics. The Simplified Purchase Surface is the canonical purchase
  block. On its
  Product Page route it renders inside the Feed Shell as the center
  column's single occupant — a single focused decision block, minimal
  by design, not a browsing surface. When the selected Variant is not
  purchasable — an Availability Flag applying to it off, or its
  own Stock Flag in Site Config on (ADR 00-010) — the surface
  keeps rendering and presents the **Pre-order state** in place of the
  purchase action: a localized sold-out message and a notify-me
  control that captures the visitor's consented email into the Stock
  Notification List through the stock-notification Route Handler.
  Non-purchasable Variants remain visible and selectable so the
  capture can be scoped to the Variant the visitor wants restocked;
  the confirmation is an in-page state — no email is sent, the send
  being deferred per ADR 00-010 — and the consent statement rendered
  at the capture point is authored in both Locales. The Pre-order
  state lives inside the surface and shares the Purchase-Surface Gate
  (ADR 00-004): while the gate is closed, neither renders.
- **No composer, no search.** The pattern's create-post affordance and
  search bar are explicitly excluded by the owner: the feed is editorial
  store content, not user-generated, and the catalog is too small to
  merit search.
- **Responsive collapse.** The composition scales up from a single-
  column baseline (ADR 00-012): on small viewports the shell is the
  Feed Surface with a compact bottom navigation band — carrying
  navigation and the purchase affordance — under a minimal top band
  retaining brand and language switching. Wider viewports add the Nav
  Rail, first as an icon strip on medium viewports and at full width on
  desktop, where the Suggestions Rail also joins — it renders at wider
  viewports only. The Feed Surface is the primary column at every
  width, and the collapse is identical on every route the shell
  composes — the Product Page routes get the same bands.
  Small-viewport bottom chrome is a single consolidated band carrying
  navigation and the purchase affordance — nothing floats above it.
- **Existing sections.** Most authored feed content is retired
  outright: the hero unit — and the premium-features modal chrome it
  opened, whose Site Config key and trigger are deleted with it —
  the leading product units, the craftsmanship unit, and the
  social-proof unit leave the landing rather than surviving as feed
  units. Two authored units earn their place as the interstitials
  above: the closing unit — restored as a text-only limited-edition
  call to action carrying no Media Slot, which additionally inherits
  the `products` navigation anchor alias from the retired leading
  product unit — and the FAQ island. The
  on-landing purchase block stays retired, its role absorbed by the
  Simplified Purchase Surface. Content that maps to no feed unit is
  retired rather than parked.
- **Site Config mapping.** Section toggles are preserved and remapped
  at the semantic level, but their feed reach narrows to the surviving
  interstitials: each section toggle governs the interstitial
  carrying its content domain — a saved "hide FAQ" still hides FAQ
  content, now expressed as removing the FAQ island from the
  insertion cycle, and the closing unit answers to the closing-CTA
  (`finalCta`) toggle — and keeps governing the non-feed surfaces it
  already names; a toggle whose content domain left the landing
  governs nothing in the feed — the `products` toggle among them,
  the `products` anchor alias the closing unit carries being a
  navigation anchor only, never section governance. Toggle keys are
  retained so stored
  Site Config documents keep working without migration, and Admin
  Console labels are updated to feed vocabulary. Chrome toggles keep
  governing the chrome they name; the header and footer toggles
  remain meaningful on routes outside the shell and are inert
  wherever the Feed Shell renders, and the premium-features modal
  chrome key is removed with the hero unit that opened it — a stored
  document carrying it applies no chrome.
- **Visual system.** The restyle works entirely within the canonical
  Design Tokens and Brand Palette (ADR 03-001): the composition
  mirrors the platform's feed visual language — light surfaces, a
  bright blue accent, sans-serif reading with the serif voice retained
  on the brand mark and headings — expressed through bespoke
  components, with no generic feed-kit look.
- **Imagery.** Post Card media uses in-repo masters through the
  framework's image optimization (ADR 00-006) — product photography
  first. A Post Card whose content domain has no in-repo master
  renders no Media Slot rather than substituting stand-in imagery:
  the media region is earned photography, not filler.
- **Localization.** Every user-facing string in the shell — navigation,
  captions, card chrome, rail content, the Simplified Purchase Surface —
  is authored in both Locales through the versioned message catalogs
  (ADR 00-005); all in-shell navigation preserves the Locale prefix.
- **Hygiene and measurement.** The mirrored platform's name, marks,
  copy, and UI text never enter tracked files — the pattern is
  re-expressed in HolyFans' own vocabulary (ADR 00-007). The
  composition adds no analytics mechanism; the Interaction Row emits
  no analytics signal — the Like Token feeds aggregate counts only —
  and purchase conversion stays measured at the PSP (ADR 00-008).

## Consequences

**Positive:**
- The small catalog is presented as persona-attributed editorial
  content in a familiar scroll pattern — profile posts are the
  landing's body and the authored registry shrinks to two functional
  interstitials, a distinctive premium-social presence rather than a
  template retail page wearing a feed costume.
- The authored content surface shrinks to two units — less
  code-managed copy and imagery to keep localized, art-directed, and
  current; the landing's editorial weight moves to profile content
  the operator curates per post.
- The conversion path shortens and stays inside one composition: media
  impression → Simplified Purchase Surface → Hosted Checkout, removing
  the intermediate cart-review step and any chrome discontinuity at the
  purchase step.
- The Suggestions Rail remains useful on the Product Page routes as
  Variant context, and the mobile bands keep navigation and the
  contact channel reachable during checkout.
- Existing content, imagery, and Site Config toggles are preserved
  through remapping — no configuration migration, no lost operator
  controls, and stored configs keep their semantics.
- The feed, rails, and chrome remain static output plus client
  Islands; the Interaction Row's only request-time footprint is the
  single enumerated like counter Route Handler inside ADR 00-002's
  boundary, so the pages stay fast and the dynamic surface stays
  enumerated.
- The checkout contract of ADR 00-004 is preserved wholesale — server
  re-validation, Hosted Checkout, drift and degradation behavior — only
  the presentation that feeds it changes.
- Out-of-stock keeps the conversion surface alive: the Pre-order state
  captures demand as consented, per-Variant emails instead of
  dead-ending the shopper at the highest-intent moment.
- Mobile posture consolidates bottom chrome into one band.

**Negative / trade-offs:**
- The borrowed feed metaphor can read as imitative of the platform genre
  it mirrors; mitigated by bespoke tokens, brand, and copy, but the
  perception risk remains.
- The shared like count is a live store dependency: when the managed
  store is unconfigured or unreachable the row falls back to authored
  base counts with toggling disabled — graceful, with the outage
  surfaced to visitors by an inline indicator and to operators by the
  Admin Console's store health rather than silently.
- The Pre-order capture makes the surface depend on the
  stock-notification Route Handler and its store: when they are
  unavailable the capture answers a graceful unavailable state —
  honest failure, never a fake success — but the shopper's intent is
  lost for that attempt.
- The surface now renders consented personal-data capture: the
  sold-out message, the consent statement, and the confirmation are
  legal-bearing copy that must be authored and kept truthful in both
  Locales.
- The Like Token is self-minted on the visitor's device: clearing
  client storage or scripting fresh tokens inflates likes past honest
  dedup — an accepted vanity-metric bound, mitigated by per-post
  dedup and IP rate limiting; counts are a presentation signal,
  never a business metric.
- The native share capability is uneven across desktop browsers; the
  clipboard fallback keeps the affordance uniform but changes its
  feel.
- Two composition systems coexist: the Feed Shell across the
  browse-and-purchase flow and the classic chrome on post-checkout,
  auxiliary, legal, and admin routes — more layout variants to build,
  style, and keep consistent.
- The conversion step carries the shell's chrome weight — rails,
  suggestion content, mobile bands — rather than a bare focused page;
  accepted by owner decision for composition continuity.
- Landing-targeted shell navigation has no on-page target on the
  Product Page routes: feed-unit entries navigate back to the landing — an
  accepted wayfinding trade-off that keeps one entry set across the
  shell.
- The Suggestions Rail's suggestion, discovery, and legal content
  appears at wider viewports only; the single-column baseline does not
  carry those surfaces (the feed and purchase path remain full at every
  width).
- Section-toggle semantics drift further: operators must relearn that
  section toggles now gate only the surviving interstitials and the
  non-feed surfaces they name — toggles whose content domains left
  the landing are inert there — while the header/footer toggles
  silently doing nothing on the routes the shell composes can
  confuse.
- The feed's variety now rests entirely on the profiles roster: a
  one-product catalog still repeats one product across the models'
  media, and a thin enabled set leaves the scroll sparse — with the
  managed store down, the landing body is the surviving
  interstitials alone under ADR 03-004's fail-closed posture.

## Alternatives Considered

- **Keep the stacked-section landing** — Rejected: the owner approved
  the feed restyle. The stacked layout is a generic marketing pattern;
  the Feed Shell presents the small catalog as editorial content and
  shortens the path from impression to purchase.
- **Third-party social-feed UI kit, or cloning the reference platform's
  components/brand** — Rejected: a kit look contradicts the bespoke,
  token-driven identity of ADR 03-001, and copying brand assets, copy,
  or UI text breaches identifier hygiene (ADR 00-007).
- **Presentational-only interaction affordances** — Rejected: owner
  decision — likes carry a real shared counter and share performs a
  real action; purely decorative glyphs invited taps that led
  nowhere.
- **Full social-platform interactions (comments, attributed
  engagement)** — Rejected: comments and per-visitor attribution
  demand identified personal data incompatible with ADR 00-008 and
  request-time surfaces beyond ADR 00-002's enumerated boundary; the
  bounded version — aggregate counters plus a client-resolved share —
  delivers the pattern without them.
- **Server-issued identifiers for like dedup (cookie or session)** —
  Rejected: a server-set identifier enters cookie territory under
  ePrivacy and the no-consent-banner posture of ADR 00-008; the
  self-generated client-held Like Token dedups per visitor with no
  server-issued tracking surface.
- **Share tracking or share-count endpoints** — Rejected: the share
  affordance resolves entirely on the visitor's device; observing
  shares would introduce a tracking signal ADR 00-008 forbids.
- **Feed shell applied site-wide (all routes)** — Rejected: the shell
  serves the browse-and-purchase flow; post-checkout returns, legal,
  and admin surfaces are terminal or operational pages outside that
  flow and need focused minimal chrome, not feed affordances. Scope is
  the Locale landing roots and the Product Page routes.
- **Simplified Purchase Surface kept under the classic chrome** —
  Rejected: owner decision — the conversion endpoint joins the
  composition so discovery and purchase share one chrome system;
  classic header/footer chrome at the purchase step preserves a
  presentation discontinuity at the highest-value moment.
- **Simplified Purchase Surface presented as a Post Card** — Rejected:
  a conversion surface carrying social interaction affordances and a
  media link to itself would misrepresent engagement on a payment
  decision; it renders as a plain centered panel inside the Feed
  Surface instead.
- **Keep the cart-review purchase flow** — Rejected: the owner approved
  the simplification; a single-line direct purchase matches the
  one-product catalog. The Cart mechanism of ADR 00-004 remains
  underneath as the shopper-held collection.
- **Sold-out Variants kept hidden or unselectable** — Rejected: owner
  decision — out-of-stock is handled in place so the surface captures
  demand; a Variant that disappears teaches the shopper nothing and
  stores no interest.
- **Composer and search affordances for pattern completeness** —
  Rejected: explicit owner exclusion — no user-generated content exists
  to compose, and the catalog is too small to need search.
- **Authored Post Card scroll kept as the landing's feed body** —
  Rejected, superseded by owner decision: the landing is persona-content-led.
  The authored registry is reduced to the two interstitial units —
  the limited-edition closing unit carrying the `products`
  navigation anchor and the FAQ island — and the retired units (the
  hero with its premium-features modal, the leading product posts,
  craftsmanship, social proof) are recorded here as history: a
  leading authored block ahead of attributed creator content was a
  storefront wearing a feed costume, the exact presence profiles
  replaced.
