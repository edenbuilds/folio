import { useEffect, useState } from "react";
import { CloseIcon, FolioMark, ShieldIcon } from "./Icons";

export type AboutModalTab = "overview" | "acknowledgements" | "privacy";

interface Props {
  open: boolean;
  initialTab?: AboutModalTab;
  onClose: () => void;
}

const ACKNOWLEDGEMENTS = [
  { name: "@extend-ai/react-xlsx", license: "MIT", note: "Local XLSX spreadsheet viewer, formula engine, and editor (Copyright (c) 2026 CrowdView Inc, dba Extend)." },
  { name: "extend-hq/ui", license: "MIT", note: "Layout block, confidence, and citation review UI patterns (Copyright (c) 2026 CrowdView Inc, dba Extend)." },
  { name: "shadcn-labs/mcpcn", license: "MIT", note: "MCP connection drawer and client card UI patterns (Copyright (c) 2026 Shadcn Labs)." },
  { name: "DavidHDev/react-bits", license: "MIT + Commons Clause v1.0", note: "Interactive UI inspiration (Copyright (c) 2026 David Haz)." },
  { name: "firecrawl/pdf-inspector", license: "MIT", note: "Local Rust PDF classification and Markdown extraction." },
  { name: "mindsurf0176/opendocs", license: "MIT", note: "English-only workspace inspiration. Zero code copied." },
  { name: "iib0011/omni-tools", license: "MIT", note: "Document tool concept inspiration. Implemented cleanly in TypeScript." },
  { name: "bzsanti/oxidizePdf", license: "MIT", note: "Audited during PDF tooling design; pdf-lib and pdfjs-dist used directly." },
  { name: "pdfjs-dist / pdf-lib / Tiptap / React / Tauri", license: "Apache-2.0 / MIT", note: "Core rendering, editing, and native macOS shell." },
] as const;

const ZERO_REUSE_NOTES = [
  "jgm/pandoc (GPL-2.0): never bundled or copied. Optional external PATH binary detection only.",
  "Stirling-Tools/Stirling-PDF (Mixed MIT + Proprietary): zero code reused.",
  "bhaskatripathi/pdfGPT (No OSS license): zero code reused.",
] as const;

export function AboutModal({ open, initialTab = "overview", onClose }: Props) {
  const [tab, setTab] = useState<AboutModalTab>(initialTab);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop about-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="About Folio"
      onClick={onClose}
    >
      <div className="modal-card about-modal" onClick={(e) => e.stopPropagation()}>
        <div className="about-header">
          <div className="about-brand-row">
            <FolioMark size={56} />
            <div>
              <h2>Folio v0.3.3</h2>
              <p className="about-version">Copyright (c) 2026-2027 Omkar Sonawane / edenbuilds</p>
              <span className="about-license-chip">MIT OR Apache-2.0</span>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close About Folio"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="about-tab-bar" role="tablist" aria-label="About Folio tabs">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "overview"}
            className={`about-tab-btn ${tab === "overview" ? "is-active" : ""}`}
            onClick={() => setTab("overview")}
          >
            Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "acknowledgements"}
            className={`about-tab-btn ${tab === "acknowledgements" ? "is-active" : ""}`}
            onClick={() => setTab("acknowledgements")}
          >
            Acknowledgements
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "privacy"}
            className={`about-tab-btn ${tab === "privacy" ? "is-active" : ""}`}
            onClick={() => setTab("privacy")}
          >
            Privacy
          </button>
        </div>

        <div className="about-tab-body">
          {tab === "overview" && (
            <div className="about-overview-pane">
              <p className="about-copy">
                Fast, local-first macOS document viewer, editor, annotator, PDF E-Sign studio, and stdio MCP server for Markdown, PDF, DOCX, CSV, TSV, XLSX, PPTX, JSON, ZIP archives, and images.
              </p>
              <div className="about-meta-grid">
                <div>
                  <span className="about-meta-label">Version</span>
                  <strong>0.3.3</strong>
                </div>
                <div>
                  <span className="about-meta-label">License</span>
                  <strong>MIT OR Apache-2.0</strong>
                </div>
                <div>
                  <span className="about-meta-label">Platform</span>
                  <strong>macOS 13+</strong>
                </div>
                <div>
                  <span className="about-meta-label">Runtime</span>
                  <strong>Local-first Rust + Tauri v2</strong>
                </div>
              </div>
              <p className="about-small-note">
                Full dependency licenses are bundled in <code>THIRD_PARTY_LICENSES.md</code> and <code>NOTICE</code>.
              </p>
            </div>
          )}

          {tab === "acknowledgements" && (
            <div className="about-ack-pane">
              <div className="about-ack-list">
                {ACKNOWLEDGEMENTS.map((item) => (
                  <div key={item.name} className="about-ack-row">
                    <div className="about-ack-head">
                      <strong>{item.name}</strong>
                      <span className="about-ack-license">{item.license}</span>
                    </div>
                    <p>{item.note}</p>
                  </div>
                ))}
              </div>
              <div className="about-zero-reuse">
                <h4>Zero-Code-Reuse Notes</h4>
                <ul>
                  {ZERO_REUSE_NOTES.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {tab === "privacy" && (
            <div className="about-privacy-pane">
              <div className="about-privacy-lead">
                <ShieldIcon size={16} />
                <strong>Strictly local-first. Zero telemetry.</strong>
              </div>
              <ul className="about-privacy-list">
                <li>No analytics, tracking pixels, crash uploads, or background cloud sync.</li>
                <li>Documents are parsed and rendered locally on your Mac via Rust and WKWebView.</li>
                <li>Nothing leaves your Mac unless you explicitly enable an external AI endpoint or invoke an external client via <code>folio-mcp</code>.</li>
                <li>Optional BYO API keys and saved E-Sign signatures are stored only in macOS Keychain.</li>
                <li>MCP auto-connect creates a timestamped <code>.folio-backup</code> before merging only the <code>folio</code> server entry.</li>
              </ul>
              <p className="about-small-note">
                Security contact: <code>omkar@affiniti.tech</code> or GitHub private advisories (<code>github.com/edenbuilds/folio/security/advisories/new</code>). See <code>PRIVACY.md</code> and <code>SECURITY.md</code> for details.
              </p>
            </div>
          )}
        </div>

        <div className="about-footer">
          <span className="about-license">edenbuilds · MIT OR Apache-2.0</span>
          <button type="button" className="mac-btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
