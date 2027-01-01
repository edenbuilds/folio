# Document Chat implementation plan

**Goal**  Find evidence across Folio documents offline, with optional grounded answers in OSS.
**Data**  An index source has a document ID, display name and ordered pages, prose blocks, slides or sheets. Each in-memory chunk carries text, sparse TF-IDF weights and a citation. Pages are one-based, slide indices zero-based. A turn keeps the question and a snapshot of its ranked sources.

```text
scope -> selected tabs -> viewer text or sheet pages -> local index -> ranked excerpts
                                                        |                 |
                                               model enabled?             |
                                               yes -> Rust POST           |
                                                      |                   |
                                                      answer + numbered sources
                                                               -> tab + location
```

**Drawer brief (Operate)**  Keep the existing right drawer and Folio design tokens. Readers choose scope, see index and privacy status, then ask at the bottom. Keep excerpts readable and their source buttons adjacent. Show empty, partial, busy and failure states. Keep settings collapsed initially, allow keyboard use and reduced motion. Do not modify samples, entitlements or signing.

- [x] Test scope selection, blank pages, heading identity, slide order, sheet boundaries, phrase and cosine ranking in tests/reliability.test.mjs. Implement buildIndex and queryIndex in src/lib/docIndex.ts. Run node --test tests/reliability.test.mjs.
- [x] Test URL parsing, redirects and the completion protocol with loopback fixtures. Replace the previous provider commands in src-tauri/src/byok.rs, register through commands.rs and lib.rs, bind src/lib/ipc.ts. Run cargo test --workspace and check OSS and MAS.
- [x] Share PDF and slide readers in src/viewers and src/types/document.ts. Bridge prose and paged sheet data in src/lib/chatSources.ts. Wire src/App.tsx, src/lib/navigation.ts and the View menu. Verify closed or replaced documents cannot receive stale jumps.
- [x] Upgrade src/components/AiDrawer.tsx, SettingsDrawer, ShortcutsModal, Icons and drawer CSS. Verify offline behavior before opt-in, explicit key use per endpoint, source jumps, re-indexing and narrow windows on the rendered app.
- [x] Run typecheck, build, reliability, Rust tests, Clippy and feature checks. Audit source and staged diff before the requested single commit.
