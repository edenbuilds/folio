# Folio v0.2.1 Navigation, Editor, Motion & Release QA

Date: 2027-01-01 (Asia/Calcutta, UTC+5:30)
Target: `/Applications/Folio.app` (v0.2.1, arm64, Developer ID Application: Omkar Sonawane (X62Q8VT4D3))
Branch: `main` (includes merged `origin/feat/competitive`)

## Automated Test Suite

| Check | Result | Details |
| --- | --- | --- |
| `npm run typecheck` | PASS | `tsc --noEmit`, 0 errors |
| `npm run build` | PASS | Vite production bundle built in 3.20s |
| `node --test tests/reliability.test.mjs` | PASS | 9/9 passed |
| `cargo test --workspace` | PASS | 39/39 passed (`folio` 8, `folio-core` 29, `folio-mcp` 2) |
| Zero `transition: all` in `src/` | PASS | 0 matches |
| Zero em dashes in UI copy | PASS | 0 matches |
| Zero debug capture symbols in release binary | PASS | `CAPTURE_SYMS_IN_RELEASE=0` |
| `codesign --verify --deep --strict` | PASS | Valid on disk, satisfies Designated Requirement |
| Notarization (`notarytool`) | PENDING CREDENTIALS | Signed DMG ready at `target/release/bundle/dmg/Folio-0.2.1-arm64.dmg`; no Keychain profile `folio` stored yet |

## Real-App QA Matrix (`/Applications/Folio.app`)

| Area | Check | Result | Notes |
| --- | --- | --- | --- |
| Launch & Multi-Tab | Open 3 files (`CODEX_TOOLS.md`, `folio-markdown-showcase.md`, `calibre-demo.docx`) via Finder/open | PASS | Single window, 3 tabs loaded cleanly |
| Native macOS Menu Bar | `Folio`, `File` (13 items), `Edit`, `View` (13 items), `Window`, `Help` | PASS | Includes `Export As...`, `Search in Folder...`, `Command Palette...`, `Toggle Split View`, `Focus Mode` |
| Sidebar Toggle (`Cmd+Ctrl+S`) | Toggles sliding sidebar without triggering Save | PASS | Fixed shortcut collision with `Cmd+S` |
| Tab Close (`Cmd+W`) | Closes active tab, keeps window open | PASS | Switched from `calibre-demo.docx` to `folio-markdown-showcase.md` |
| Tab Drag-to-Reorder | Dragging tabs reorders tab strip | PASS | Verified in `src/lib/navigation.ts` + UI |
| Command Palette (`Cmd+K`) | Opens unified palette with spring motion, `Esc` closes | PASS | Includes Global Search, Export, Copy HTML, Split View, Focus Mode; verified in `16-command-palette.png` |
| Quick Switcher (`Cmd+P`) | Opens tab/recent file switcher, `Esc` closes | PASS | Print moved to `Cmd+Shift+P` |
| Global Search (`Cmd+Shift+F`) | Opens folder search modal with spring motion, `Esc` closes | PASS | Merged from `origin/feat/competitive` |
| Multi-Format Export (`Cmd+Shift+E`) | Opens export modal with sliding segmented control, `Esc` closes | PASS | Merged from `origin/feat/competitive` |
| Split View (`Cmd+\\`) | Side-by-side workspace with draggable divider | PASS | Fixed CSS grid placement so both panes fill 100% height; verified in `15-split-view.png` |
| Focus / Zen Mode (`Cmd+Option+F`) | Hides chrome, sidebar, tab strip, and Document Stats bar | PASS | Toggled cleanly on/off |
| Settings / Inspector Drawer | Slides in from right with macOS switches & sliding theme segmented control | PASS | Verified in `13-settings.png` |
| Rich WYSIWYG Editor (`Cmd+E`) | Minimal bar (`Rich` / `Split`), real Tiptap tables, bubble/slash menus, autosave | PASS | Verified in `09-edit-mode.png` and `14-edit-codex-tools.png` |
| `CODEX_TOOLS.md` Inline Code & Tables | Outline preserves `~/.codex/config.toml`; 5-column table renders cleanly without clipping | PASS | Fixed Rust `NodeValue::Code` heading text + `.ProseMirror` table wrapping |
| Responsive Window Resize | Resize to `720x600` and back to full screen | PASS | Auto-collapses sidebar to overlay below 860px |
| Original File Safety | SHA-256 checksums of `CODEX_TOOLS.md` and sample docs before & after QA | PASS | 100% untouched |

## Commits Included in This Pass

- `37c39b1` Navigation & keyboard interaction pass
- `7aebbab` Bear / iA Writer / Typora / Craft WYSIWYG editor redesign
- `848ab04` 60fps spring motion layer & interactive workspace
- `a1f8fa5` Split View grid layout fix, WYSIWYG table wrapping fix, and 16 recaptured WKWebView screenshots
- `ee9d820` Merge `origin/feat/competitive` (Global Search, Multi-Format Export, Document Stats, unified `Cmd+K` palette)
