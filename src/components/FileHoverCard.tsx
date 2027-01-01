import { createPortal } from "react-dom";
import { formatBytes, type FileBadgeKind } from "../lib/format";
import { KindBadge, PinIcon } from "./Icons";

export interface HoverCardPayload {
  badge: FileBadgeKind;
  name: string;
  path: string | null;
  sizeBytes?: number;
  modifiedLabel?: string;
  tags?: string[];
  pinned?: boolean;
  excerpt?: string;
  anchorRect: {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
}

const CARD_WIDTH = 276;
const CARD_EST_HEIGHT = 148;
const VIEWPORT_MARGIN = 12;

export function FileHoverCard({ data }: { data: HoverCardPayload | null }) {
  if (!data || typeof document === "undefined") return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Prefer placing right of sidebar rows, otherwise centered below tabs/cards.
  let left = data.anchorRect.right + 10;
  let top = data.anchorRect.top - 4;

  if (left + CARD_WIDTH > vw - VIEWPORT_MARGIN) {
    left = data.anchorRect.left;
    top = data.anchorRect.bottom + 8;
  }
  if (left + CARD_WIDTH > vw - VIEWPORT_MARGIN) {
    left = vw - CARD_WIDTH - VIEWPORT_MARGIN;
  }
  if (left < VIEWPORT_MARGIN) {
    left = VIEWPORT_MARGIN;
  }
  if (top + CARD_EST_HEIGHT > vh - VIEWPORT_MARGIN) {
    top = Math.max(VIEWPORT_MARGIN, data.anchorRect.top - CARD_EST_HEIGHT - 8);
  }
  if (top < VIEWPORT_MARGIN) {
    top = VIEWPORT_MARGIN;
  }

  return createPortal(
    <div
      className="file-hover-card"
      role="tooltip"
      style={{
        left: `${Math.round(left)}px`,
        top: `${Math.round(top)}px`,
        width: `${CARD_WIDTH}px`,
      }}
    >
      <div className="hover-card-head">
        <KindBadge kind={data.badge} compact />
        <span className="hover-card-name">{data.name}</span>
        {data.pinned && (
          <span className="hover-card-pin" aria-label="Pinned">
            <PinIcon size={11} filled />
          </span>
        )}
      </div>
      {data.path && (
        <p className="hover-card-path">{data.path}</p>
      )}
      <div className="hover-card-meta tabular-nums">
        {data.sizeBytes !== undefined && <span>{formatBytes(data.sizeBytes)}</span>}
        {data.sizeBytes !== undefined && data.modifiedLabel && <span>·</span>}
        {data.modifiedLabel && <span>{data.modifiedLabel}</span>}
      </div>
      {data.tags && data.tags.length > 0 && (
        <div className="hover-card-tags">
          {data.tags.slice(0, 4).map((tag) => (
            <span key={tag} className="hover-card-tag">
              #{tag}
            </span>
          ))}
        </div>
      )}
      {data.excerpt && (
        <p className="hover-card-excerpt">{data.excerpt}</p>
      )}
    </div>,
    document.body
  );
}
