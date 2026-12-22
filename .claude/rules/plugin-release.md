---
paths:
  - "packages/plugin-code/scripts/**"
  - "packages/plugin-code/*.sdPlugin/manifest.json"
  - "packages/plugin-ci/**"
  - "scripts/pack.sh"
  - "scripts/plugin.mjs"
  - "docs/marketplace/**"
  - "docs/readme/**"
---

# Packaging and store media

- `pnpm plugin:pack` writes to `dist/<uuid>/` (git-ignored) and, with DejaVu Sans installed, refreshes the tracked `docs/readme/setup.png` (commit it if it changed). It packs a copy under `dist/stage/<uuid>`, because `streamdeck pack` rewrites the manifest of the packed folder. Uploading is the owner's job in the Maker Console.
- Version format: Elgato's manifest schema requires four numbers, `{major}.{minor}.{patch}.{build}` (`2.0.0.0`). Use all four in `manifest.json`, the release-notes headings and the Maker Console; running text may say "2.0". Each plugin has its own version.
- Which number goes up: major when users must change something, minor for new features, patch for fixes only; the numbers after it go back to 0. Build stays 0 unless a published version needs a new package without a change users notice.
- Versions in the Maker Console: a revision of a rejected version keeps the same number; a higher number needs "Create version". Each new build needs a higher `Version` than the last one published.
- The official MK.2 image (Elgato press kit, no licence text) never enters the repo raw; `assets-local/` is git-ignored. Tests create a small image themselves. Change nothing on the device (logo, housing, proportions), only the key screens.
- The two composites in `docs/readme/` (`hero.png`, `deck.png`) contain that photo on purpose; the README's licence note excludes the device in them. They come out again if Elgato objects. No other press-kit image goes there.
- All 15 keys in store images show only VibeTribe, no original Elgato symbol may stay visible (`DECK_TILES`, crop `BLEED` in `marketplace-deck.ts`). The key field is a homography from four measured corners (`FIELD`) and is valid only for this image.
- `renderPixels` and resvg's pixels are premultiplied; `encodePng` converts back.
