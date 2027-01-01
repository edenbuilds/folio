import AlertCircle from "lucide-react/icons/alert-circle";
import AlignCenter from "lucide-react/icons/align-center";
import AlignJustify from "lucide-react/icons/align-justify";
import AlignLeft from "lucide-react/icons/align-left";
import AlignRight from "lucide-react/icons/align-right";
import Archive from "lucide-react/icons/archive";
import ArrowDown from "lucide-react/icons/arrow-down";
import ArrowRight from "lucide-react/icons/arrow-right";
import ArrowUp from "lucide-react/icons/arrow-up";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import Baseline from "lucide-react/icons/baseline";
import Bold from "lucide-react/icons/bold";
import Calendar from "lucide-react/icons/calendar";
import Camera from "lucide-react/icons/camera";
import Check from "lucide-react/icons/check";
import ChevronDown from "lucide-react/icons/chevron-down";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import ChevronUp from "lucide-react/icons/chevron-up";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import Code from "lucide-react/icons/code";
import Columns2 from "lucide-react/icons/columns-2";
import Command from "lucide-react/icons/command";
import Copy from "lucide-react/icons/copy";
import Crop from "lucide-react/icons/crop";
import ExternalLink from "lucide-react/icons/external-link";
import File from "lucide-react/icons/file";
import FileArchive from "lucide-react/icons/file-archive";
import FileCode from "lucide-react/icons/file-code";
import FileJson from "lucide-react/icons/file-json";
import FileSpreadsheet from "lucide-react/icons/file-spreadsheet";
import FileText from "lucide-react/icons/file-text";
import Filter from "lucide-react/icons/filter";
import FolderOpen from "lucide-react/icons/folder-open";
import FolderPlus from "lucide-react/icons/folder-plus";
import GripVertical from "lucide-react/icons/grip-vertical";
import Heading1 from "lucide-react/icons/heading-1";
import Heading2 from "lucide-react/icons/heading-2";
import Heading3 from "lucide-react/icons/heading-3";
import Highlighter from "lucide-react/icons/highlighter";
import Home from "lucide-react/icons/home";
import LucideImage from "lucide-react/icons/image";
import Info from "lucide-react/icons/info";
import Italic from "lucide-react/icons/italic";
import Keyboard from "lucide-react/icons/keyboard";
import LayoutGrid from "lucide-react/icons/layout-grid";
import Link2 from "lucide-react/icons/link-2";
import List from "lucide-react/icons/list";
import ListOrdered from "lucide-react/icons/list-ordered";
import ListTree from "lucide-react/icons/list-tree";
import Maximize2 from "lucide-react/icons/maximize-2";
import MessageSquare from "lucide-react/icons/message-square";
import Minus from "lucide-react/icons/minus";
import Monitor from "lucide-react/icons/monitor";
import Moon from "lucide-react/icons/moon";
import MoreHorizontal from "lucide-react/icons/more-horizontal";
import MoveHorizontal from "lucide-react/icons/move-horizontal";
import PanelLeft from "lucide-react/icons/panel-left";
import PanelRight from "lucide-react/icons/panel-right";
import PenLine from "lucide-react/icons/pen-line";
import PenTool from "lucide-react/icons/pen-tool";
import Pencil from "lucide-react/icons/pencil";
import Pin from "lucide-react/icons/pin";
import Plug from "lucide-react/icons/plug";
import Plus from "lucide-react/icons/plus";
import Presentation from "lucide-react/icons/presentation";
import Printer from "lucide-react/icons/printer";
import Quote from "lucide-react/icons/quote";
import Redo2 from "lucide-react/icons/redo-2";
import RotateCw from "lucide-react/icons/rotate-cw";
import Save from "lucide-react/icons/save";
import ScanSearch from "lucide-react/icons/scan-search";
import Search from "lucide-react/icons/search";
import Settings from "lucide-react/icons/settings";
import Share from "lucide-react/icons/share";
import ShieldCheck from "lucide-react/icons/shield-check";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import Smartphone from "lucide-react/icons/smartphone";
import Square from "lucide-react/icons/square";
import SquareArrowOutUpRight from "lucide-react/icons/square-arrow-out-up-right";
import SquareCheck from "lucide-react/icons/square-check";
import StickyNote from "lucide-react/icons/sticky-note";
import Strikethrough from "lucide-react/icons/strikethrough";
import Subscript from "lucide-react/icons/subscript";
import Sun from "lucide-react/icons/sun";
import Superscript from "lucide-react/icons/superscript";
import Table2 from "lucide-react/icons/table-2";
import Tablet from "lucide-react/icons/tablet";
import Tag from "lucide-react/icons/tag";
import Terminal from "lucide-react/icons/terminal";
import Trash2 from "lucide-react/icons/trash-2";
import Type from "lucide-react/icons/type";
import Underline from "lucide-react/icons/underline";
import Undo2 from "lucide-react/icons/undo-2";
import Wrench from "lucide-react/icons/wrench";
import X from "lucide-react/icons/x";
import ZoomIn from "lucide-react/icons/zoom-in";
import ZoomOut from "lucide-react/icons/zoom-out";
import folioLogoMasterUrl from "../../assets/brand/folio-logo-master.svg?url";
import folioLogoSmallUrl from "../../assets/brand/folio-logo-small.svg?url";
import type { FileBadgeKind } from "../lib/format";
import type { ThemeMode } from "../themes/presets";

export const ICON_SIZE = 16;
export const TOOLBAR_ICON_SIZE = 18;
export const ICON_STROKE_WIDTH = 1.5;

export type IconSize = typeof ICON_SIZE | typeof TOOLBAR_ICON_SIZE;

type FolioLucideIcon = typeof Search;

function normalizeIconSize(size?: number): IconSize {
  return size === TOOLBAR_ICON_SIZE ? TOOLBAR_ICON_SIZE : ICON_SIZE;
}

const iconProps = (size: number = ICON_SIZE) => {
  const resolvedSize = normalizeIconSize(size);
  return {
    size: resolvedSize,
    strokeWidth: ICON_STROKE_WIDTH,
    absoluteStrokeWidth: true,
    color: "currentColor",
    "aria-hidden": true as const,
  };
};

function createIcon(Icon: FolioLucideIcon) {
  return function FolioIcon({ size = ICON_SIZE }: { size?: IconSize }) {
    return <Icon {...iconProps(size)} />;
  };
}

export function FolioMark({ size = 32 }: { size?: number }) {
  const src = size >= 48 ? folioLogoMasterUrl : folioLogoSmallUrl;
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      style={{ display: "block", width: size, height: size, flexShrink: 0 }}
    />
  );
}

export function FileKindIcon({ kind, size = ICON_SIZE }: { kind: FileBadgeKind; size?: IconSize }) {
  const props = iconProps(size);
  switch (kind) {
    case "HOME":
      return <Home {...props} />;
    case "MD":
    case "DOCX":
    case "PDF":
      return <FileText {...props} />;
    case "XLSX":
    case "CSV":
    case "TSV":
      return <FileSpreadsheet {...props} />;
    case "PPTX":
      return <Presentation {...props} />;
    case "IMG":
      return <LucideImage {...props} />;
    case "JSON":
      return <FileJson {...props} />;
    case "ZIP":
      return <FileArchive {...props} />;
    default:
      return <File {...props} />;
  }
}

export function KindBadge({ kind, compact = false }: { kind: FileBadgeKind; compact?: boolean }) {
  const cls = `kind-badge kind-${kind.toLowerCase()} ${compact ? "is-compact" : ""}`;
  return <span className={cls}>{kind === "HOME" ? "NEW" : kind}</span>;
}

export const SidebarIcon = createIcon(PanelLeft);
export const InspectorRightIcon = createIcon(PanelRight);
export const FolderOpenIcon = createIcon(FolderOpen);
export const ChatIcon = createIcon(MessageSquare);
export const SearchIcon = createIcon(Search);
export const EditIcon = createIcon(Pencil);
export const CheckIcon = createIcon(Check);
export const SaveIcon = createIcon(Save);
export const SettingsIcon = createIcon(Settings);

export function ThemeModeIcon({ mode, size = ICON_SIZE }: { mode: ThemeMode; size?: IconSize }) {
  if (mode === "light") return <Sun {...iconProps(size)} />;
  if (mode === "dark") return <Moon {...iconProps(size)} />;
  return <Monitor {...iconProps(size)} />;
}

export const CloseIcon = createIcon(X);
export const PlusIcon = createIcon(Plus);
export const ChevronDownIcon = createIcon(ChevronDown);
export const ChevronUpIcon = createIcon(ChevronUp);
export const ChevronRightIcon = createIcon(ChevronRight);
export const ChevronLeftIcon = createIcon(ChevronLeft);
export const ArrowRightIcon = createIcon(ArrowRight);
export const ArrowUpIcon = createIcon(ArrowUp);
export const ArrowDownIcon = createIcon(ArrowDown);
export const AlertIcon = createIcon(AlertCircle);
export const HomeTabIcon = createIcon(Home);
export const FileEmptyIcon = createIcon(File);
export const KeyboardIcon = createIcon(Keyboard);
export const TerminalIcon = createIcon(Terminal);
export const UndoIcon = createIcon(Undo2);
export const RedoIcon = createIcon(Redo2);
export const TableIcon = createIcon(Table2);
export const CodeBlockIcon = createIcon(FileCode);
export const BoldIcon = createIcon(Bold);
export const ItalicIcon = createIcon(Italic);
export const StrikeIcon = createIcon(Strikethrough);
export const InlineCodeIcon = createIcon(Code);
export const Heading1Icon = createIcon(Heading1);
export const Heading2Icon = createIcon(Heading2);
export const Heading3Icon = createIcon(Heading3);
export const QuoteIcon = createIcon(Quote);
export const ListBulletIcon = createIcon(List);
export const ListOrderedIcon = createIcon(ListOrdered);
export const DividerIcon = createIcon(Minus);
export const SplitViewIcon = createIcon(Columns2);
export const FocusModeIcon = createIcon(Maximize2);
export const CommandIcon = createIcon(Command);
export const FileDocIcon = createIcon(FileText);
export const FileTextIcon = createIcon(FileText);
export const FileSpreadsheetIcon = createIcon(FileSpreadsheet);
export const PresentationIcon = createIcon(Presentation);
export const FileJsonIcon = createIcon(FileJson);
export const FileArchiveIcon = createIcon(FileArchive);
export const ExportIcon = createIcon(Share);
export const PrinterIcon = createIcon(Printer);
export const ZoomInIcon = createIcon(ZoomIn);
export const ZoomOutIcon = createIcon(ZoomOut);
export const ZoomResetIcon = createIcon(ScanSearch);
export const FilterIcon = createIcon(Filter);
export const SortNeutralIcon = createIcon(ChevronsUpDown);
export const CanvasGridIcon = createIcon(LayoutGrid);
export const OpenExternalIcon = createIcon(ExternalLink);
export const GripDotsIcon = createIcon(GripVertical);
export const ToolsIcon = createIcon(Wrench);
export const CopyIcon = createIcon(Copy);
export const ImageIcon = createIcon(LucideImage);
export const TrashIcon = createIcon(Trash2);
export const MoreHorizontalIcon = createIcon(MoreHorizontal);
export const HighlightIcon = createIcon(Highlighter);
export const UnderlineIcon = createIcon(Underline);
export const CommentIcon = createIcon(MessageSquare);
export const StickyNoteIcon = createIcon(StickyNote);
export const CameraIcon = createIcon(Camera);
export const CropIcon = createIcon(Crop);
export const RectIcon = createIcon(Square);
export const ArrowShapeIcon = createIcon(ArrowUpRight);
export const PenIcon = createIcon(PenTool);
export const TypeIcon = createIcon(Type);
export const InfoIcon = createIcon(Info);
export const SignatureIcon = createIcon(PenLine);
export const SquareCheckIcon = createIcon(SquareCheck);
export const CalendarIcon = createIcon(Calendar);
export const ArchiveIcon = createIcon(Archive);

export function PinIcon({ size = ICON_SIZE, filled = false }: { size?: IconSize; filled?: boolean }) {
  return <Pin {...iconProps(size)} fill={filled ? "currentColor" : "none"} />;
}

export const TagIcon = createIcon(Tag);
export const FolderPlusIcon = createIcon(FolderPlus);
export const RevealIcon = createIcon(SquareArrowOutUpRight);
export const PlugIcon = createIcon(Plug);
export const ShieldIcon = createIcon(ShieldCheck);
export const LinkIcon = createIcon(Link2);
export const AlignLeftIcon = createIcon(AlignLeft);
export const AlignCenterIcon = createIcon(AlignCenter);
export const AlignRightIcon = createIcon(AlignRight);
export const AlignJustifyIcon = createIcon(AlignJustify);
export const SubscriptIcon = createIcon(Subscript);
export const SuperscriptIcon = createIcon(Superscript);
export const SlidersIcon = createIcon(SlidersHorizontal);
export const ListTreeIcon = createIcon(ListTree);
export const BaselineIcon = createIcon(Baseline);
export const DesktopIcon = createIcon(Monitor);
export const TabletIcon = createIcon(Tablet);
export const PhoneIcon = createIcon(Smartphone);
export const RotateIcon = createIcon(RotateCw);
export const ResizeWidthIcon = createIcon(MoveHorizontal);
export const FitWidthIcon = createIcon(Maximize2);
