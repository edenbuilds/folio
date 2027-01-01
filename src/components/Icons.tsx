import {
  AlertCircle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Baseline,
  Bold,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsUpDown,
  Code,
  Columns2,
  Command,
  Copy,
  Crop,
  ExternalLink,
  File,
  FileArchive,
  FileCode,
  FileJson,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Home,
  Image as LucideImage,
  Info,
  Italic,
  Keyboard,
  LayoutGrid,
  Link2,
  List,
  ListOrdered,
  ListTree,
  Maximize2,
  MessageSquare,
  Minus,
  Monitor,
  Moon,
  MoreHorizontal,
  MoveHorizontal,
  PanelLeft,
  PanelRight,
  PenLine,
  PenTool,
  Pencil,
  Pin,
  Plug,
  Plus,
  Presentation,
  Printer,
  Quote,
  Redo2,
  RotateCw,
  Save,
  ScanSearch,
  Search,
  Settings,
  Share,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Square,
  SquareArrowOutUpRight,
  SquareCheck,
  StickyNote,
  Strikethrough,
  Subscript,
  Sun,
  Superscript,
  Table2,
  Tablet,
  Tag,
  Terminal,
  Trash2,
  Type,
  Underline,
  Undo2,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import folioLogoMasterUrl from "../../assets/brand/folio-logo-master.svg?url";
import folioLogoSmallUrl from "../../assets/brand/folio-logo-small.svg?url";
import type { FileBadgeKind } from "../lib/format";
import type { ThemeMode } from "../themes/presets";

export const ICON_SIZE = 16;
export const TOOLBAR_ICON_SIZE = 18;
export const ICON_STROKE_WIDTH = 1.5;

const iconProps = (size = ICON_SIZE) => ({
  size,
  strokeWidth: ICON_STROKE_WIDTH,
  absoluteStrokeWidth: true,
  color: "currentColor",
  "aria-hidden": true as const,
});

function createIcon(Icon: LucideIcon) {
  return function FolioIcon({ size = ICON_SIZE }: { size?: number }) {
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

export function FileKindIcon({ kind, size = ICON_SIZE }: { kind: FileBadgeKind; size?: number }) {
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

export function ThemeModeIcon({ mode, size = ICON_SIZE }: { mode: ThemeMode; size?: number }) {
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

export function PinIcon({ size = ICON_SIZE, filled = false }: { size?: number; filled?: boolean }) {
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
