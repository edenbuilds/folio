# Folio v0.3.3 Declutter Audit

Tracks always-visible interactive controls (buttons, icon buttons, toggles, pills, selects, and persistent filter bars) across every primary surface before and after the v0.3.3 Calm declutter pass (folding in v0.4 items #11 through #19).

Nothing is removed from Folio. Every moved action remains reachable via:
- The surface's overflow menu (`More`, `...`)
- Command Palette (`Cmd+K`) with fuzzy synonyms (`sign`, `redact`, `convert`, `zip`, `export`, `inspect`, `tools`)
- Native macOS menu bar (`src-tauri/src/lib.rs`)
- Contextual selection bar or right-click menu

## Surface Control Counts

| Surface | File(s) | BEFORE (Always-Visible) | AFTER (Always-Visible) | Reduction | Where Moved Actions Live |
| :--- | :--- | ---: | ---: | ---: | :--- |
| Main Toolbar (doc open) | `src/App.tsx` | 8 | 4 | -50% | More (`...`) menu, `Cmd+K`, Mac menu bar |
| Tab Bar (per tab chrome) | `src/App.tsx` | 2 per tab (always-visible close) | 1 per tab (close on hover/focus) | -50% | Close button appears on hover/focus; `Cmd+W` |
| Left Sidebar (doc open) | `src/App.tsx`, `src/components/SplitSidebar.tsx` | 26+ (Open, Pinned, 7 format chips, Groups, Open Tabs, Outline, Annotations, Recents) | 0 chrome controls (document nav only; hidden on Home) | -100% chrome | Tabs, Home, `Cmd+K`, Right Inspector, Experimental toggle |
| Right Inspector (at rest) | `src/components/RightInspector.tsx` | 6 rail buttons (always visible) | 0 (hidden by default) | -100% | More menu, `Cmd+K`, `Cmd+Option+0` |
| Home / Empty State | `src/App.tsx` | 18 (Hero button, Pinned cluster, Open, Browse Samples, 7 format chips, Sort, Clear, 7 filter chips) | 2 (1 drop area + 1 Recents list incl. samples) | -89% | `Cmd+O`, `Cmd+K` quick switcher |
| TiptapEditor Toolbar | `src/viewers/TiptapEditor.tsx` | 8 (Diff, Undo, Redo, Task, Table, Code, Image, count) | 4 (Undo, Redo, Block/Insert menu, More) | -50% | Bubble menu on selection, More dropdown, `/` slash menu |
| MarkdownEditor Bar | `src/viewers/MarkdownEditor.tsx` | 8 (Rich, Split, Diff, Undo, Redo, Table, Code, count) | 3 (Rich, Split, More) | -63% | More dropdown, `Cmd+Z`/`Cmd+Shift+Z` |
| PdfViewer Toolbar | `src/viewers/PdfViewer.tsx` | 10 main (+16 annotate subbar) | 3 groups: Page nav, Zoom, More (7 compact inputs/btns; subbar collapsed) | -30% main (-73% w/ annotate) | More menu (Pages, Annotate, Fill & Sign, Rotate, Form Fields), `Cmd+K` (Redact, Inspect) |
| PptxViewer Toolbar | `src/viewers/PptxViewer.tsx` | 8 read (+6 edit) | 4 (Prev, Next, Present, More) | -50% read (-71% edit) | More menu (Slides, Zoom, Notes, Edit slide actions), `Cmd+K` |
| TabularViewer Chrome | `src/viewers/TabularViewer.tsx` | 3 filter controls + N bottom sheet tabs (+5 edit) | 2 (Filter input, More toggle; 0 bottom sheet tabs) | -67%+ | Left sidebar (single sheet list), More toggle, `Cmd+K` |
| JsonViewer Toolbar | `src/viewers/JsonViewer.tsx` | 13 (3 modes, search, sort, expand, collapse, format, minify, undo, redo, schema, convert) | 5 (3 modes, search, More) | -62% | More menu (Sort, Expand/Collapse, Format, Minify, Undo, Redo, Schema, Convert), `Cmd+K` |
| ImageViewer Toolbar | `src/viewers/ImageViewer.tsx` | 5 read (+14 edit) | 4 (Zoom -, Fit/100%, Zoom +, More) | -20% read (-79% edit) | More menu (Transparency, Fit, 100%) |
| ZipViewer Controls | `src/viewers/ZipViewer.tsx` | 12+ (Extract All, search, clear, up to 9 ext chips) | 2 (Filter input, Extract All) | -83% | Table header sorting; ZIP export behind `Cmd+K` |
| SelectionActionBar (on select) | `src/components/SelectionActionBar.tsx` | 10 | 4 (Copy, Highlight, Comment, More) | -60% | More menu (Copy MD, Copy for AI, Edit, PNG, Crop, Ask/Exp, Connect AI) |
| ToolsDrawer Header | `src/components/ToolsDrawer.tsx` | 7 (Search, 5 filter pills, sort select) | 2 (Search, category select) | -71% | Direct `Cmd+K` tool launch |

## v0.4 Calm Items Folded In

- **#11 One Toolbar:** Single clean top bar with Sidebar toggle, document filename/title (with unsaved dot), Find (`Cmd+F`), Ask / Connect to AI, and More (`...`).
- **#12 Left Sidebar:** Document-only navigation (outline, pages, sheets, slides, or ZIP entries). Hidden on Home.
- **#13 Home / Empty State:** One drop area (click/Enter/drop) and one clean Recents list (first launch includes bundled samples labeled "Sample").
- **#14 Neutral Format Badges:** Single neutral muted badge token for all file formats. Lime (`#D2FC59`) reserved strictly for AI source citations and highlights (plus the approved Folio logo).
- **#15 Typography:** macOS system font (`-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`) for app UI chrome and default reading text. Geist (`"Geist", -apple-system, sans-serif`) for brand wordmark/headings only. Plus Jakarta Sans removed from active UI stacks.
- **#16 Excel / Tabular:** Columns labeled `A, B, C...` via `columnIndexToLabel`; row 1 stays worksheet row 1 data. Sheets listed strictly in the left sidebar (`.sheet-tabs` removed).
- **#17 Visual Polish:** Deduplicated `PinCluster` items by stable `id`, removed duplicate numbering in `Stepper` labels (`ConnectAiModal`, `PdfESignModal`), consistent 8px spacing grid.
- **#18 Behind `Cmd+K`:** E-sign, redaction, document conversions, and ZIP export removed from direct toolbar/sidebar/viewer buttons and accessible via `Cmd+K`, More menu, and Mac menu bar with fuzzy synonyms. ZIP browsing remains intact.
- **#19 Experimental Features Toggle:** Single "Experimental features" switch in `SettingsDrawer.tsx` (default OFF). Gates Workspace Canvas, user-installed Plugins, Groups & Tags, Custom CSS, and In-app Chat (`AiDrawer`, `ChatModelSettings`, `RightInspector` ask tab). Preserves all stored user data when OFF and labels enabled experimental items "Experimental".
