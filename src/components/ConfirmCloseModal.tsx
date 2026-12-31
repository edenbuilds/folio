import { useEffect } from "react";

interface Props {
  fileName: string | null;
  saving?: boolean;
  onCancel: () => void;
  onDiscard: () => void;
  onSaveAndClose: () => void;
}

export function ConfirmCloseModal({
  fileName,
  saving = false,
  onCancel,
  onDiscard,
  onSaveAndClose,
}: Props) {
  useEffect(() => {
    if (!fileName) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [fileName, onCancel]);

  if (!fileName) return null;

  return (
    <div
      className="modal-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-close-title"
      onClick={onCancel}
    >
      <div className="modal-card confirm-modal" onClick={(e) => e.stopPropagation()}>
        <h2 id="confirm-close-title">Unsaved changes in {fileName}</h2>
        <p className="modal-subtitle">
          Do you want to save your edits before closing this tab? If you discard, recent changes will be lost.
        </p>
        <div className="confirm-actions">
          <button className="mac-btn" type="button" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
          <span className="toolbar-spacer" />
          <button className="mac-btn danger-btn" type="button" disabled={saving} onClick={onDiscard}>
            Discard &amp; Close
          </button>
          <button className="mac-btn primary" type="button" disabled={saving} onClick={onSaveAndClose}>
            {saving ? "Saving..." : "Save & Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
