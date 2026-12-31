import { useEffect, useRef, useState } from "react";
import type { HeadingItem } from "../types/document";

interface Props {
  open: boolean;
  label: string;
  placeholder: string;
  maxValue?: number;
  headings?: HeadingItem[];
  onSubmitNumber: (n: number) => void;
  onSelectHeading?: (id: string) => void;
  onClose: () => void;
}

export function JumpPopover({
  open,
  label,
  placeholder,
  maxValue,
  headings,
  onSubmitNumber,
  onSelectHeading,
  onClose,
}: Props) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setValue("");
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  if (!open) return null;

  const filteredHeadings =
    headings && headings.length > 0
      ? value.trim()
        ? headings.filter((h) => h.text.toLowerCase().includes(value.trim().toLowerCase()))
        : headings.slice(0, 8)
      : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    if (headings && headings.length > 0 && filteredHeadings.length > 0 && onSelectHeading) {
      onSelectHeading(filteredHeadings[0].id);
      onClose();
      return;
    }
    const parsed = parseInt(trimmed, 10);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      onSubmitNumber(maxValue ? Math.min(maxValue, parsed) : parsed);
      onClose();
    }
  };

  return (
    <div className="jump-popover" role="dialog" aria-label={label}>
      <form className="jump-form" onSubmit={handleSubmit}>
        <span className="jump-label">{label}</span>
        <input
          ref={inputRef}
          className="jump-input"
          type="text"
          inputMode={headings && headings.length > 0 ? "text" : "numeric"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
        />
        {maxValue !== undefined && maxValue > 0 && (
          <span className="jump-max">of {maxValue.toLocaleString()}</span>
        )}
        <button className="mac-btn primary pill-tool" type="submit">
          Go
        </button>
      </form>
      {filteredHeadings.length > 0 && onSelectHeading && (
        <ul className="jump-heading-list">
          {filteredHeadings.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                className="jump-heading-btn"
                style={{ paddingLeft: `${(h.level - 1) * 10 + 10}px` }}
                onClick={() => {
                  onSelectHeading(h.id);
                  onClose();
                }}
              >
                {h.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
