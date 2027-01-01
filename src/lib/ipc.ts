import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import type {
  CellEdit,
  DocumentMetadata,
  FileInfo,
  FolderSearchResponse,
  GlobalSearchHit,
  OpenDocumentResponse,
  PdfInspectionReport,
  PptxSlideEdit,
  SampleFileInfo,
  SaveResponse,
  SheetPage,
  ZipArchiveInfo,
  ZipExportResult,
} from "../types/document";

export const usesNativeVibrancy = () => invoke<boolean>("uses_native_vibrancy");

export const getSamplesDir = () => invoke<string | null>("get_samples_dir");

export const listSampleFiles = () => invoke<SampleFileInfo[]>("list_sample_files");

export const openSampleFile = (name: string) => invoke<string>("open_sample_file", { name });

export interface UpdateCheckResult {
  status: "available" | "up_to_date" | "offline" | "error" | "unavailable";
  currentVersion: string;
  availableVersion?: string | null;
  body?: string | null;
  date?: string | null;
  message: string;
}

export interface UpdateInstallResult {
  status: "up_to_date" | "error" | "offline" | "unavailable";
  version?: string | null;
  message: string;
}

export const updaterAvailable = () => invoke<boolean>("updater_available");

export const checkForUpdates = () => invoke<UpdateCheckResult>("check_for_updates");

export const installUpdate = () => invoke<UpdateInstallResult>("install_update");

export const drainPendingOpens = () => invoke<string[]>("drain_pending_opens");

export const openDocument = (path: string) =>
  invoke<OpenDocumentResponse>("open_document", { path });

export const getMetadata = (docId: string) =>
  invoke<DocumentMetadata>("get_metadata", { docId });

export const readSheetPage = (args: {
  docId: string;
  sheetIndex: number;
  offset: number;
  limit: number;
  filter?: string;
}) => invoke<SheetPage>("read_sheet_page", args);

export const closeDocument = (docId: string) =>
  invoke<void>("close_document", { docId });

export const exportHtml = (html: string) =>
  invoke<SaveResponse | null>("export_html", { html });

export const searchOpenDocuments = (query: string) =>
  invoke<GlobalSearchHit[]>("search_open_documents", { query });

export const searchFolder = (
  folderPath: string,
  query: string,
  maxResults?: number
) =>
  invoke<FolderSearchResponse>("search_folder", {
    folderPath,
    query,
    maxResults: maxResults ?? null,
  });

export const exportDocumentAs = (args: {
  docId: string;
  format: "markdown" | "text" | "csv" | "json";
  savePath: string;
  csvDelimiter?: string;
}) =>
  invoke<SaveResponse>("export_document_as", {
    docId: args.docId,
    format: args.format,
    savePath: args.savePath,
    csvDelimiter: args.csvDelimiter ?? null,
  });

export const saveJson = (docId: string, content: string, saveAsPath?: string) =>
  invoke<SaveResponse>("save_json", { docId, content, saveAsPath: saveAsPath ?? null });

export const importJsonTable = (path: string) => invoke<string>("import_json_table", { path });

export const saveMarkdown = (args: {
  docId: string;
  markdown: string;
  saveAsPath?: string;
}) =>
  invoke<SaveResponse>("save_markdown", {
    docId: args.docId,
    markdown: args.markdown,
    saveAsPath: args.saveAsPath ?? null,
  });

export const saveDocx = (args: {
  docId: string;
  html: string;
  saveAsPath?: string;
}) =>
  invoke<SaveResponse>("save_docx", {
    docId: args.docId,
    html: args.html,
    saveAsPath: args.saveAsPath ?? null,
  });

export const saveTabular = (args: {
  docId: string;
  sheetIndex: number;
  edits: CellEdit[];
  fullRowsIfCsv?: string[][];
  addedSheets?: string[];
  deletedRows?: [number, number][];
  addedRows?: [number, string[]][];
  saveAsPath?: string;
}) =>
  invoke<SaveResponse>("save_tabular", {
    docId: args.docId,
    sheetIndex: args.sheetIndex,
    edits: args.edits,
    fullRowsIfCsv: args.fullRowsIfCsv ?? null,
    addedSheets: args.addedSheets ?? null,
    deletedRows: args.deletedRows ?? null,
    addedRows: args.addedRows ?? null,
    saveAsPath: args.saveAsPath ?? null,
  });

export const savePptx = (args: {
  docId: string;
  slides: PptxSlideEdit[];
  saveAsPath?: string;
}) =>
  invoke<SaveResponse>("save_pptx", {
    docId: args.docId,
    slides: args.slides,
    saveAsPath: args.saveAsPath ?? null,
  });

export const savePdfBytes = (args: {
  docId: string;
  bytesBase64: string;
  saveAsPath?: string;
}) =>
  invoke<SaveResponse>("save_pdf_bytes", {
    docId: args.docId,
    bytesBase64: args.bytesBase64,
    saveAsPath: args.saveAsPath ?? null,
  });

export const saveXlsxBytes = (args: {
  docId: string;
  bytesBase64: string;
  saveAsPath?: string;
}) =>
  invoke<SaveResponse>("save_xlsx_bytes", {
    docId: args.docId,
    bytesBase64: args.bytesBase64,
    saveAsPath: args.saveAsPath ?? null,
  });

export const readXlsxBytes = (docId: string) =>
  invoke<string>("read_xlsx_bytes", { docId });

export const saveImageBytes = (args: {
  docId: string;
  bytesBase64: string;
  saveAsPath?: string;
}) =>
  invoke<SaveResponse>("save_image_bytes", {
    docId: args.docId,
    bytesBase64: args.bytesBase64,
    saveAsPath: args.saveAsPath ?? null,
  });

export const inspectPdf = (path: string) =>
  invoke<PdfInspectionReport>("inspect_pdf", { path });

export const csvToXlsx = (csv: string) =>
  invoke<string>("csv_to_xlsx", { csv });

export const readPdfBytes = (docId: string) =>
  invoke<string>("read_pdf_bytes", { docId });

export const detectPandoc = () =>
  invoke<string | null>("detect_pandoc");

export const convertWithPandoc = (args: {
  inputPath: string;
  outputPath: string;
  toFormat: string;
}) =>
  invoke<string>("convert_with_pandoc", {
    inputPath: args.inputPath,
    outputPath: args.outputPath,
    toFormat: args.toFormat,
  });

export const readBinaryFile = (path: string) =>
  invoke<string>("read_binary_file", { path });

export const writeBinaryFile = (path: string, dataBase64: string, createNew = false) =>
  invoke<void>("write_binary_file", { path, dataBase64, createNew });

export async function promptSaveAs(args: {
  defaultPath?: string;
  filterName: string;
  extensions: string[];
}): Promise<string | null> {
  const result = await save({
    defaultPath: args.defaultPath,
    filters: [{ name: args.filterName, extensions: args.extensions }],
  });
  return typeof result === "string" && result.trim().length > 0 ? result : null;
}

export const byokAvailable = () => invoke<boolean>("byok_available");

export const chatKeychainSet = (key: string) => invoke<void>("chat_keychain_set", { key });
export const chatKeychainStatus = () => invoke<boolean>("chat_keychain_status");
export const chatKeychainDelete = () => invoke<void>("chat_keychain_delete");

export const esignKeychainSet = (data: string) => invoke<void>("esign_keychain_set", { data });
export const esignKeychainGet = () => invoke<string | null>("esign_keychain_get");
export const esignKeychainDelete = () => invoke<void>("esign_keychain_delete");

export const detectOllama = () =>
  invoke<{ available: boolean; models: string[] }>("detect_ollama");

export const chatWithEndpoint = (args: {
  endpointUrl: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  useKeychain: boolean;
}) => invoke<string>("chat_with_endpoint", args);

export const getFileInfo = (path: string) =>
  invoke<FileInfo>("get_file_info", { path });

export const revealInFinder = (path: string) =>
  invoke<void>("reveal_in_finder", { path });

export const openZipArchive = (path: string) =>
  invoke<ZipArchiveInfo>("open_zip_archive", { path });

export const extractZipEntryToTemp = (zipPath: string, entryPath: string) =>
  invoke<string>("extract_zip_entry_to_temp", { zipPath, entryPath });

export const extractZipAll = (zipPath: string, destDir: string) =>
  invoke<number>("extract_zip_all", { zipPath, destDir });

export const exportFilesToZip = (paths: string[], destZipPath: string) =>
  invoke<ZipExportResult>("export_files_to_zip", { paths, destZipPath });

export interface McpClientStatus {
  id: string;
  name: string;
  description: string;
  configPath: string | null;
  configFormat: "json" | "toml" | "snippet" | string;
  status: "connected" | "detected" | "not_installed" | string;
  canAutoConnect: boolean;
  cliCommand: string;
  configSnippet: string;
  note: string | null;
}

export interface McpMergePreview {
  clientId: string;
  clientName: string;
  configPath: string | null;
  before: string;
  after: string;
  cliCommand: string;
  snippet: string;
  willCreateFile: boolean;
  alreadyConnected: boolean;
  note: string | null;
}

export interface McpConnectResult {
  clientId: string;
  configPath: string;
  backupPath: string | null;
  message: string;
  restartHint: string | null;
}

export interface StaleMcpClientEntry {
  clientId: string;
  clientName: string;
  configPath: string;
  currentCommand: string;
  expectedCommand: string;
  scopePaths: string[];
  exportDir: string | null;
}

export const detectMcpClients = () =>
  invoke<McpClientStatus[]>("detect_mcp_clients");

export const detectStaleMcpEntries = () =>
  invoke<StaleMcpClientEntry[]>("detect_stale_mcp_entries");

export const updateStaleMcpEntries = (clientIds: string[]) =>
  invoke<McpConnectResult[]>("update_stale_mcp_entries", { clientIds });

export const previewMcpConfigMerge = (
  clientId: string,
  scopePaths?: string[] | null,
  exportDir?: string | null
) =>
  invoke<McpMergePreview>("preview_mcp_config_merge", {
    clientId,
    scopePaths: scopePaths && scopePaths.length > 0 ? scopePaths : null,
    exportDir: exportDir && exportDir.trim().length > 0 ? exportDir.trim() : null,
  });

export const connectMcpClient = (
  clientId: string,
  scopePaths?: string[] | null,
  exportDir?: string | null
) =>
  invoke<McpConnectResult>("connect_mcp_client", {
    clientId,
    scopePaths: scopePaths && scopePaths.length > 0 ? scopePaths : null,
    exportDir: exportDir && exportDir.trim().length > 0 ? exportDir.trim() : null,
  });

export const disconnectMcpClient = (clientId: string) =>
  invoke<string>("disconnect_mcp_client", { clientId });

export const installFolioCli = (targetDir?: string | null) =>
  invoke<string>("install_folio_cli", {
    targetDir: targetDir ?? null,
  });

export const installFolioSkills = (target: "claude" | "codex") =>
  invoke<string>("install_folio_skills", { target });
