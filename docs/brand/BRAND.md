# folio Brand Identity

## 1. Concept

**folio** is a tiny (8.8 MB) macOS document viewer and local MCP server. In bookbinding and typography, a *folio* is a single sheet of paper folded once. The brand stays honest, fast, and typographic: solid color blocks, clean white space, pill controls, and zero AI-slop flourishes.

### Logo Directions Explored

1. **Folded Sheet ("The Page"):** A portrait document silhouette with a 45-degree folded top-right corner and two horizontal text lines. Immediately legible, but too close to a generic operating system file icon.
2. **Standalone Folded "f" ("The Monogram"):** A geometric lowercase `f` whose top terminal folds at 45 degrees. Distinctive on its own, but loses the document context and reads like a capital `F` at 16px.
3. **Folded Folio Sheet with "f" Cutout ("The Folio", Chosen):** A portrait sheet in Cobalt Blue (`#3760F9`) with a 45-degree Acid Lime (`#D2FC59`) folded corner and a true negative-space lowercase `f` cutout (`fill-rule="evenodd"`).

### Why Direction 3 Wins

It combines the literal folded sheet and the initial `f` in a single geometric silhouette. Because the `f` is cut cleanly through to the bottom edge, it stays recognizable at 16px in a browser tab, at 32px in the macOS Dock, and at 1024px in Finder.

## 2. Wordmark and Typography

- **Name:** Always lowercase `folio` in brand lockups, headers, and UI chrome.
- **Wordmark Typeface:** **Plus Jakarta Sans** (SIL Open Font License 1.1), instantiated at weight `680` with `-0.036em` tracking and optical pair kerning.
- **Outlined SVGs:** All wordmark and lockup SVGs store the letters as exact `<path>` outlines so they render identically on GitHub, macOS, and the web without loading external fonts.
- **UI Type Stack:** `"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif` with `"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace` for code and metrics.

## 3. Color Palette

Flat solid color blocks only. No gradients, no glows, no beige.

| Role | Name | Hex | Usage |
|---|---|---|---|
| Primary | Cobalt Blue | `#3760F9` | Brand mark, app icon base, links, primary focus rings |
| Ink | Carbon Ink | `#17161B` | Primary text, dark surfaces, pill buttons, dark mode canvas |
| Accent | Acid Lime | `#D2FC59` | Sparingly for folded page corner, active highlights, circular arrow badges |
| Soft Fill | Cool Lavender | `#DAD9FB` | Selected states, secondary chips, soft surface blocks |
| Paper | Pure White | `#FFFFFF` | Light reading canvas and primary cards |
| Surface | Cool Gray | `#F1F2F6` | Sidebar, secondary containers, subtle chips |
| Line | Hairline | `#E4E6EE` | 1px structural dividers |

See `docs/brand/tokens.css` for the full light and dark CSS custom properties.

## 4. macOS App Icon

- Built on the macOS 26 1024x1024 icon grid: an 824x824 rounded square (`rx="185"`) centered with a 100px margin.
- Flat `#3760F9` Cobalt Blue base with a single subtle material shadow, a stark white folded folio sheet with an `f` cutout revealing the blue base, and a single `#D2FC59` Acid Lime folded corner.
- Tested in both Light and Dark macOS Docks at 32px and 48px alongside Finder, Preview, and Pages.

## 5. UI Style Cues

- Generous white space and crisp 1px cool-gray hairlines.
- Pill-shaped buttons and chips (`border-radius: 999px`).
- Soft rounded cards (`16px` to `22px` radius).
- Ink pill primary actions with a small Acid Lime circular arrow badge where appropriate.
- Hard bans: gradients, glows, orbs, border beams, sparkle or magic-wand icons, glassmorphism blobs, 3D renders, emoji, and beige paper tones.

## 6. Files

- `folio-mark-light.svg`, `folio-mark-dark.svg`, `folio-mark-ink.svg`, `folio-mark-mono-light.svg`, `folio-mark-mono-dark.svg`
- `folio-wordmark-light.svg`, `folio-wordmark-dark.svg`
- `folio-lockup-light.svg`, `folio-lockup-dark.svg`
- `favicon.svg`
- `app-icon-1024.svg`, `app-icon-1024.png`
- `social-preview.png` (1280x640, upload manually in GitHub repository Settings -> Social preview)
- `tokens.css`
