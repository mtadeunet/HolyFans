# ADR 00-016: Search Surface — Localized Metadata, Canonical Origin, Structured Data, and Index Hygiene

## Status

Proposed

## Related

ADR 00-001 (Application Framework — Next.js)
ADR 00-002 (Rendering and Hosting Model)
ADR 00-003 (Permanent QR Redirect Route)
ADR 00-004 (Commerce and Checkout)
ADR 00-005 (Internationalization)
ADR 00-010 (Pre-order and Stock Notification)
ADR 00-011 (Page Model and Product Routes)
ADR 00-014 (Contact Channel)
ADR 03-002 (Landing Page Composition)
ADR 03-004 (Model Profiles)

## Context

The Storefront's primary market is Portugal, and search visibility must
support a premium Portuguese-first positioning. Market research places
mainstream Portuguese print-quality shirts in a roughly €10–26 cluster
while HolyFans occupies the premium position alone; search copy must
therefore target Portuguese demand without imitating commodity-price
competitors or weakening the premium, devotional brand voice. English is
the supported secondary Locale, not the primary keyword target.

ADR 00-005 requires SEO parity across the Locale trees but does not define
the machine-readable search and social presentation itself. The page model
spans the Landing Page, Product Page routes, the Contact Page, and
Profile Routes, while the post-checkout success and cancel pages are
session landings rather than crawlable content. ADR 00-011's
product-namespaced route migration is deferred by owner decision, so the
existing checkout-named purchase surface is the launch host of the
one-product Product Page role even though it is not the target canonical
route convention. Product price and availability are merchant data: any
structured-data representation that drifts from the purchasability and
pricing shown to shoppers can become a merchant-data violation. Enabled
Model Profiles are operator-controlled runtime state, so an index
inventory containing Profile Routes cannot be a purely static snapshot
of the repository. No existing ADR owns canonical host selection,
page-level search metadata, structured data, indexation rules, or
heading semantics as a coherent architectural surface.

## Decision

The Storefront treats its search and social crawler presentation as a
first-class **Search Surface**: localized, canonical, derived from
authoritative content and commerce data, and deliberately selective about
what may enter the index. One decision: how public pages identify,
describe, canonicalize, and expose themselves to search engines and social
crawlers.

- **Canonical Origin.** The secure `www` host form of the Store Domain is
  the canonical public origin. The apex host MUST redirect to the `www`
  host with a permanent 301 or 308 redirect. That redirect is the
  canonical-host-redirection duty of the Request-Time Middleware
  enumerated in ADR 00-002: it applies only to an exact-host match with
  the apex sibling of the configured Canonical Origin, preserves the
  request path and query string, and leaves preview hosts and every other
  non-matching or non-canonical host untouched by that duty. Every
  canonical link, hreflang alternate, sitemap URL, structured-data URL,
  and Open Graph or Twitter card URL emitted for public consumption MUST
  use the Canonical Origin. Request-supplied hosts and preview-deployment
  origins MUST NOT become canonical search metadata. This does not change
  the deployment-aware server-side return-origin resolution of the PSP
  checkout flow in ADR 00-004, which is not public search metadata.
- **Transitional Product Page binding.** Until ADR 00-011's
  product-namespaced route migration is implemented, the existing
  Locale-prefixed checkout-named purchase-surface route
  (`/<Locale>/checkout`) serves as the Product Page for every Search
  Surface purpose while the catalog holds exactly one product: canonical
  links, language alternates, structured-data URLs, sitemap entries,
  breadcrumb targets, and Open Graph or Twitter card URLs all bind to
  that route. This records the transitional host of the page role; it
  does not make the checkout-named path the target product-route
  convention or create a second Product Page. When ADR 00-011 is
  implemented, every one of those bindings moves with the Simplified
  Purchase Surface to `/<Locale>/product/<slug>` in the same migration.
- **Localized metadata ownership.** A single root metadata baseline owns
  site-wide title composition, brand-level description, and social-card
  defaults; every page supplies its page-specific search metadata within
  that baseline. Page search copy lives in a dedicated `metadata`
  namespace of the versioned per-Locale message catalogs, held to the
  same key-for-key parity as other localized copy. Every indexable public
  page kind — the Landing Page, each Product Page, the Contact Page, and
  each enabled Profile Route — MUST carry a unique localized title and
  description. Catalog- or profile-driven routes compose their
  page-specific values from localized catalog text plus the authoritative
  product or profile data they present, never from hard-coded per-instance
  copies. Product search copy is therefore authored as localized catalog
  templates or compositional fragments: those templates MAY interpolate
  authoritative Product Data values such as the product display name at
  metadata-generation time, and they MUST NOT hard-code a concrete product
  name, price, availability claim, Variant attribute, or other instance
  value that Product Data owns. Product Data owns instance facts, not
  Locale phrasing; localized editorial and search phrasing stays in the
  message catalogs. Title composition puts the page-specific title first
  and the brand suffix second, expressed as the title template
  `%s | HolyFans`.
  Open Graph and Twitter card metadata reuse the same localized title,
  description, canonical URL, and deliberately selected social imagery;
  blank, untranslated, or duplicated metadata is non-conforming.
- **Canonical and language alternates.** Every indexable Locale page MUST
  emit a self-referential canonical URL. Its language alternates MUST
  cross-link the `pt` and `en` versions of the same page and MUST include
  `x-default` pointing at the `pt` version, the Primary Locale. During
  the transitional Product Page binding the two Locale versions of the
  same purchase surface cross-link directly and no product slug is
  synthesized; after the ADR 00-011 migration, product identity remains
  the locale-neutral canonical slug of ADR 00-011 and the slug is not
  translated. Non-indexable pages MUST NOT be presented as
  language-alternate or sitemap targets.
- **Structured data.** Public pages carry machine-readable structured
  data in JSON-LD form. The Landing Page carries Organization and WebSite
  entities. Each Product Page carries a Product entity whose offer price,
  currency, and availability MUST be derived programmatically from Product
  Data and the same purchasability rules that govern the Product Page
  (including the Stock Flags of ADR 00-010 where applicable); those values
  MUST NEVER be hard-coded or duplicated into static metadata. The offer
  price is the effective charged price; a Compare-At Price MUST NOT become
  the structured-data offer price. The Product entity's `name` uses the
  authoritative product display name from Product Data. Its `description`
  and every other human-readable marketing description are localized in
  the page's Locale through the same catalog composition rule as the
  page's metadata; emitting one Locale's or one single-language Product
  Data description across both Locale pages is non-conforming. Non-root
  public pages carry BreadcrumbList structured data reflecting their real
  page hierarchy.
- **Index hygiene.** The post-checkout success and cancel pages are
  session landings, not crawlable content: they MUST be `noindex` and
  `nofollow`, MUST stay out of the sitemap, and MUST NOT be presented as
  indexable public pages. The QR Redirect Route and Admin Console remain
  excluded from indexing under their existing decisions. The robots
  policy advertises the sitemap and does not substitute for these per-page
  indexation controls.
- **Sitemap inventory.** The sitemap covers the indexable public route
  inventory in both Locales: the Landing Pages, Product Pages, the Contact
  Pages, and enabled Profile Routes. Each entry carries the same `pt`,
  `en`, and `x-default` language alternates as the page metadata. An
  entry either emits a truthful `lastModified` or omits the field; it MUST
  NEVER carry a fabricated value. When emitted, `lastModified` is the
  latest modification time across the authoritative sources of that
  entry's significant indexable editorial content and search copy — not
  interaction counters, navigation chrome, or volatile transaction state.
  Deploy-time content changes only through deployment in this
  architecture, so deploy-time sources use the filesystem modification
  time (`mtime`) of the relevant authoritative source files read at
  request time, taking the maximum when several files contribute: the
  entry Locale's own message catalog (`messages/pt.json` or
  `messages/en.json`) for catalog-authored marketing copy, the Product
  Data source file (currently `lib/constants.ts` while the catalog is a
  singleton) for product-owned values, and the profile folder itself plus
  its authoritative post/avatar image files and caption sidecars for
  filesystem-backed Profile Route content. A timestamp derived from one
  Locale, route, product, or profile MUST NOT be copied to another.
  Runtime operator state that only enables or disables a route affects
  the inventory, not the content's modification time. Runtime operator
  state that changes indexable content may contribute only when that
  state carries a truthful persisted modification time; the current
  Model Profile overlay documents carry none, so a stored profile
  document without such a timestamp forces omission for that Profile
  Route and for any Landing Page entry whose feed it contributes to,
  while a profile with no stored operator document may use the
  filesystem derivation alone. If any required authoritative source is
  unreadable or cannot supply a truthful source time, the entry omits
  `lastModified`. Omission is always preferred over fabrication: a
  hard-coded constant, a repository-wide date, a deployment timestamp,
  or the request time is non-conforming. Because enabled Profile Routes
  are runtime operator state, sitemap composition is part of the
  enumerated request-time metadata surface of ADR 00-002 and uses the
  already-enumerated profile data reads; it adds no new data source and
  no write path.
- **Heading semantics and editorial posture.** Every rendered page carries
  exactly one `h1`. The Landing Page's `h1` carries the primary localized
  keyword phrase for its Locale. Keyword targeting is Portuguese-first
  with English secondary, but copy MUST remain premium, devotional, and
  natural; keyword stuffing is non-conforming. The owner reviews and
  approves the final Portuguese search copy before release.

## Consequences

**Positive:**
- Search engines receive one canonical host, one canonical URL per Locale
  page, and consistent language alternates, concentrating authority instead
  of splitting it across apex/www hosts or duplicate localized metadata.
- Portuguese and English pages can rank in their own markets without
  sacrificing the Portuguese-first market strategy or the two-Locale
  routing model.
- The Search Surface can launch on the existing purchase surface while
  ADR 00-011's route migration remains deferred, without creating a
  second Product Page convention or weakening the migration target.
- Product rich results stay synchronized with the same commerce data that
  drives the Product Page and checkout re-validation, reducing the risk of
  merchant-data violations from stale or copied price/availability values.
- Session landings are prevented from polluting the index while the
  valuable public inventory — including enabled Profile Routes — remains
  discoverable.
- Social sharing inherits the same localized, canonical presentation as
  search, avoiding inconsistent titles, descriptions, images, or URLs.
- Heading semantics give each page a single accessible and search-visible
  subject, with the landing carrying the primary localized keyword phrase.

**Negative / trade-offs:**
- The transitional Product Page binding makes the eventual ADR 00-011
  migration a coordinated Search Surface migration: canonical links,
  alternates, structured-data URLs, breadcrumbs, sitemap entries, and
  social URLs must move together or the corpus's single-canonical
  guarantee breaks.
- Every new public page kind requires authored metadata in both Locales,
  increasing editorial and message-catalog parity work.
- Structured data is coupled to Product Data and purchasability rules:
  refactors of those sources must preserve the structured-data contract,
  and tests must catch desynchronization.
- The sitemap's dependence on enabled Model Profile state makes it part of
  the request-time surface rather than a pure build artifact, bounded by
  the already-enumerated profile reads and their fail-closed behavior.
- Truthful last-modified signals make modification time a required
  property of the authoritative content or operator state; sources that do
  not carry one cannot invent a synthetic timestamp.
- Portuguese-first copy requires owner review before release, adding a
  deliberate editorial gate.
- The canonical host choice makes apex traffic depend on a permanent
  redirect hop; accepted because it consolidates canonical authority on
  the `www` host.

## Alternatives Considered

- **Hard-coded page metadata and structured data** — Rejected: copied
  titles, prices, and availability drift from Product Data and localized
  copy, creating inconsistency and merchant-data risk.
- **A single metadata language with untranslated fallback** — Rejected:
  it violates the SEO parity requirement of ADR 00-005 and weakens both
  Portuguese-first targeting and English-market presentation.
- **The apex host as canonical, or apex and `www` both canonical** —
  Rejected: the owner selected the `www` host as the canonical public
  origin; serving both as equivalent splits canonical signals, while the
  apex remains only a permanent redirector.
- **No structured data** — Rejected: it forfeits machine-readable brand,
  navigation, and product signals and increases the chance that search
  result presentation is inferred incorrectly.
- **Indexing the post-checkout session pages** — Rejected: success and
  cancel pages are session-specific payment outcomes, not reusable content;
  indexing them exposes low-value or duplicate pages and degrades index
  hygiene.
- **A purely build-time sitemap snapshot** — Rejected: enabled Profile
  Routes are runtime operator state under ADR 03-004, so a static snapshot
  can omit newly enabled profiles or continue advertising disabled ones.
- **Implementing ADR 00-011 before exposing Product Page search
  metadata** — Deferred, not rejected, by owner decision: the route
  migration remains the target, but launch proceeds on the existing
  purchase surface. The transitional binding above keeps one Product
  Page role and one Search Surface target instead of leaving the present
  purchase surface outside the search architecture.
- **A single repository-wide sitemap date** — Rejected: copying one
  constant or deploy date onto every route claims unchanged content was
  modified and cannot represent per-Locale, per-product, or per-profile
  source changes. Truthful per-entry derivation or omission is the only
  conforming posture.
- **Filesystem mtimes as a complete operator-state revision source** —
  Rejected: Model Profile overlays can change indexable content without
  touching the profile filesystem. Filesystem mtimes are valid only for
  deploy-time authoritative files; untimestamped operator state forces
  omission unless and until that state carries a truthful persisted
  modification time.
- **Keyword-first copywriting** — Rejected: keyword stuffing would damage
  the premium, devotional brand voice and user trust; search copy must be
  natural Portuguese first, with English secondary.
