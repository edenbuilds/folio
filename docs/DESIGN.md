# folio macOS Redesign & Design Engineering Spec

## 1. Design Direction
**folio** is a fast, native-feeling macOS document viewer and editor. The redesign fuses **Apple macOS Human Interface Guidelines (HIG)** with the **folio brand identity** (`docs/brand/BRAND.md`) and concrete **design engineering craft** (from `ui-skills.com` and Jakub Krehel's interface writing).

### Brand Guardrails (Non-Negotiable)
- **Palette (Flat, solid color blocks only):**
  - Primary Cobalt: `#3760F9` (brand mark, active focus rings, links, primary accents)
  - Carbon Ink: `#17161B` (primary text, primary ink pill buttons, dark mode canvas)
  - Acid Lime: `#D2FC59` (sparingly: folded mark corner, subtle active/dirty accent badges only)
  - Cool Lavender: `#DAD9FB` (light mode soft selection fills, secondary chips)
  - Light Surfaces: Pure White `#FFFFFF` canvas, Cool Gray `#F1F2F6` sidebar/chrome, Hairline `#E4E6EE`
  - True Dark Mode Surfaces: Canvas `#141318`, Elevated Card/Toolbar `#1C1B22`, Sidebar `#18171E`, Hairline `rgba(255, 255, 255, 0.09)`, Primary Text `#F4F4F6`, Muted Text `#9A9AA8`, Soft Selection `rgba(55, 96, 249, 0.18)`
- **Typography:** `Plus Jakarta Sans` for UI/headings (optical tracking `-0.025em` on display titles, `-0.01em` on UI labels), `Geist Mono` / `SF Mono` for code, metrics, and keyboard shortcuts. Always `-webkit-font-smoothing: antialiased`.
- **Hard Bans:** No gradients, no glows, no orbs, no border beams, no sparkle/magic-wand icons, no fake glassmorphism, no beige paper tones, **no em dashes (`—`) anywhere in UI copy**.

## 2. Apple macOS HIG Architecture
1. **Native Window Chrome & Unified Toolbar (52px height):**
   - Respect the macOS traffic-light safe zone (`78px` left padding when sidebar is collapsed; sidebar top header aligns cleanly with traffic lights when expanded).
   - Entire empty toolbar surface is `data-tauri-drag-region`; interactive controls opt out cleanly.
   - **Left group:** Sidebar toggle icon button (`Cmd+B`), Open File button (`Cmd+O`).
   - **Center group:** Document title + subtle format pill badge (e.g. `PDF`, `DOCX`, `XLSX`, `MD`, `PPTX`, `PNG`) + unsaved dot indicator when dirty + compact metadata subtitle (e.g. `15 pages · 2.1 MB`).
   - **Right group (clean, minimal, icon-forward with tooltips):** Find (`Cmd+F`), Edit / Done Editing pill toggle (`Cmd+E`) + Save (`Cmd+S`) when in edit mode or dirty, Appearance toggle (Light/Dark/System), Settings (`Cmd+,`). No cluttered row of 8 text buttons.
   - **Vibrancy:** Use native macOS vibrancy (`html.vibrant`) ONLY on the source-list sidebar when enabled by the OS; never fake blur on content surfaces.
2. **Mac Source-List Sidebar (236px default, resizable 190-340px):**
   - Clean grouped macOS source list with uppercase 11px tracked section headers (`0.06em`).
   - Context-aware primary section for the active document:
     - **MD / DOCX:** Document Outline (hierarchical heading tree with active scroll spy).
     - **PDF:** Page thumbnails / page list with active page highlight.
     - **XLSX / CSV:** Workbook Sheets list with row/column counts.
     - **PPTX:** Slide deck list with slide numbers and titles.
     - **Image:** Image inspector (dimensions, format, file size, color/zoom info).
   - Secondary collapsible section: **Recent Files** (compact rows with format badge + filename + parent folder).
   - Do NOT duplicate the top tab bar inside the sidebar as a redundant "Workspace / N open tabs" wall.
3. **Refined Tab Bar (34px height, shown when 2+ tabs are open or cleanly integrated below unified toolbar):**
   - Crisp macOS-style tabs with format dot/badge, truncated filename, dirty indicator dot, hover-revealed close `x` button, and trailing `+` New Tab button.
4. **Complete Native macOS Menu Bar (`src-tauri/src/lib.rs`):**
   - **Folio:** About Folio, Settings... (`Cmd+,`), Hide/Hide Others/Show All, Quit (`Cmd+Q`).
   - **File:** New Tab (`Cmd+T`), Open... (`Cmd+O`), Save (`Cmd+S`), Save As... (`Cmd+Shift+S`), Export HTML..., Close Tab (`Cmd+W`), Close Window (`Cmd+Shift+W`), Print... (`Cmd+P`).
   - **Edit:** Undo, Redo, Cut, Copy, Paste, Select All, Find... (`Cmd+F`), Find Next (`Cmd+G`), Find Previous (`Cmd+Shift+G`), Toggle Edit Mode (`Cmd+E`).
   - **View:** Toggle Sidebar (`Cmd+B`), Zoom In (`Cmd++`), Zoom Out (`Cmd+-`), Actual Size (`Cmd+0`), Toggle Dark Mode (`Cmd+Shift+D`), Keyboard Shortcuts (`Cmd+/`).
   - **Window:** Minimize, Zoom, Previous Tab (`Cmd+Shift+[`), Next Tab (`Cmd+Shift+]`).
   - **Help:** Keyboard Shortcuts (`Cmd+/`).
5. **Real States (Welcome, Empty, Loading, Error):**
   - **Welcome Screen:** Warm, purposeful, scannable layout: folded `folio` brand mark + concise subtitle ("Open, read, and edit any document instantly."), a refined flat dropzone card with primary Carbon Ink pill button ("Open File" with subtle Acid Lime arrow badge) + supported format chips (`MD`, `DOCX`, `PDF`, `XLSX`, `CSV`, `PPTX`, `Images`), a clean two-column lower grid for **Recent Files** and **Try a Sample** (curated samples from `~/Documents/folio-samples`, one per format).
   - **Loading State:** Subtle structured skeleton / progress indicator matching the document layout (never a blank white screen).
   - **Error State:** Clear icon, accurate human title ("Unable to read this file" vs "Unsupported file format"), concise technical detail in mono, and actionable pill buttons ("Open Another File", "Close Tab").
   - **Empty Document State:** Friendly empty state for 0-byte Markdown/CSV files with a direct "Start Editing" button.

## 3. Concrete Design Engineering Rules (`ui-skills.com` + `jakub.kr`)
1. **Spacing Scale:** Strict 4px base grid (`4, 8, 12, 16, 20, 24, 32, 40, 48px`). Consistent card padding (`16px` or `20px`) and aligned vertical edges across sidebar, toolbar, and canvas.
2. **Concentric Border Radius:** Whenever an element is nested inside a container, `outerRadius = innerRadius + padding`. Example: a `16px`-radius card with `6px` padding holds `10px`-radius inner items; a `12px`-radius popover with `4px` padding holds `8px`-radius menu rows.
3. **Typography Hierarchy & Wrapping:**
   - `text-wrap: balance` on all headings, modal titles, welcome headlines, and error titles.
   - `text-wrap: pretty` on descriptions and body paragraphs.
   - `font-variant-numeric: tabular-nums` on page counters, zoom percentages, row/column indices, and file sizes so numbers never jitter.
4. **Optical Alignment:**
   - Buttons with a leading icon + text label use slightly tighter padding on the icon side (e.g. `padding: 0 12px 0 10px`) so they look optically centered.
   - Match SVG icon stroke width (`1.6px` at `15-16px`) to adjacent `Plus Jakarta Sans` medium weight.
5. **Images & Embedded Media:**
   - Give rendered images and slide thumbnails a crisp `1px` inset outline (`outline: 1px solid rgba(0,0,0,0.08); outline-offset: -1px` in light mode; `rgba(255,255,255,0.08)` in dark mode) so light images never bleed into white backgrounds.
6. **Depth & Separation:**
   - Use 1px structural hairlines for window panes; use subtle layered `box-shadow` (`0 1px 2px rgba(0,0,0,0.06), 0 8px 24px rgba(0,0,0,0.08)`) on floating popovers, find bar, modals, and toasts instead of heavy borders.
7. **Motion Timing & Micro-Interactions:**
   - **Never use `transition: all`.** Always list explicit properties (`background-color`, `color`, `border-color`, `opacity`, `transform`).
   - Hover states on frequent controls (sidebar rows, tabs, toolbar buttons): instant or `100ms ease-out`.
   - Active/press tactile feedback on buttons: `transform: scale(0.97)` with `transition: transform 150ms cubic-bezier(0.2, 0, 0, 1)`.
   - Popovers/drawers animate from their trigger (`transform-origin` matched to anchor), fast open (`140ms`) and subtle exit (`110ms`).
   - **Disable transitions during theme switches:** Temporarily add a `.theme-switching` class for one frame when toggling Light/Dark mode so every surface snaps cleanly without laggy color crossfades.
   - Prevent animations on initial app boot.
8. **Accessibility (WCAG AA + macOS VoiceOver):**
   - Every icon-only button has an explicit `aria-label` and `title` with shortcut hint.
   - High-contrast `2px solid #3760F9` `:focus-visible` rings with `2px` offset on all interactive elements.
   - Full keyboard reachability (`Tab`, `Shift+Tab`, `Enter`, `Space`, `Escape`, arrow keys in lists/tabs).
   - Strict `@media (prefers-reduced-motion: reduce)` disabling transforms/animations.
   - Minimum 4.5:1 text contrast in both Light and Dark modes.

