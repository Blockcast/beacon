# Changelog

## Unreleased

### Fixed

- RaptorQ recovery drops an unfinished object whose newest symbol is older than
  5 s, so a later object that reuses its TOI is no longer decoded from a mix of
  old and new symbols (BLO-65853).
- RaptorQ recovery from live (stream-mode) repair now rebuilds a short last
  block, and an object smaller than one block, to the exact bytes. It used to
  hand over wrong bytes with integrity 100 (BLO-67297). Finite and file-mode
  repair of a short block needs the block CRC, see the next entry.
- RaptorQ recovery can also use repair of a short block that is numbered from
  the block's own symbol count (finite and file-mode repair). This needs a
  `route.wasm` that exports the block CRC of repair symbols: the numbering is
  used only when the decoded block matches that CRC, and a decode that matches
  under neither numbering is not delivered. Repair without the CRC is read as
  numbered from MaxSbLen, as before.
- A RaptorQ source block of more than 8192 symbols is now refused.
- A RaptorQ symbol of the wrong size, truncated or oversized, no longer discards
  the symbols already collected for an object, and no longer blocks later good
  ones when it arrives first. Symbols are collected separately per symbol size
  and transfer length, up to three sets per object, and the first set that
  decodes is delivered. The size that arrives first is always collected. Any
  other size shorter than the declared one is used only while no full-size
  symbol of the object has arrived.
- Two objects that overlap on a reused TOI are both delivered if their transfer
  lengths differ, their symbols have the declared size, and both fit the byte
  limit of one object together.
- An object recovered after a symbol of another size keeps its own
  Content-Location; the one of the other size is used only when it has none.

## 0.3.0

### Added (opt-in, default OFF)

- `installTransparentAdapter(session)`: page-world `fetch` / `XMLHttpRequest`
  interception so an unmodified Shaka, hls.js or dash.js answers ordinary
  DASH/HLS URLs from ROUTE. See README "Transparent interception for
  unmodified players".
- `transparent` session option (`unauthenticatedSegments`, `verifyManifest`).
  Segments are served from ROUTE only for origins you list; the default serves none.
- Shared ROUTE lookup/respond contract (`respond.ts`) and the ordinary-player,
  manifest-derived init flow.
- Compatibility matrix (`tests/compat/`, `npm run test:compat`) and its CI
  workflow: Shaka, hls.js, dash.js on Chromium and Firefox.

### Unchanged

- Nothing is intercepted unless you call `installTransparentAdapter()`.
  `createRouteMabrSession()`, `installFetch()`, `proxy.fetch` and `resolve()`
  behave as in 0.2.x when the `transparent` option is not set.
- No production deployment or page enablement ships with this release.

### Known limits

See README "Unsupported combinations" (webkit/Safari, Safari native HLS,
Service Worker and extension packaging are not built or claimed).

## 0.2.3

Last published release before 0.3.0.
