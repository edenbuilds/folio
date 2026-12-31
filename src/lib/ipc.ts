import { invoke } from "@tauri-apps/api/core";
import type { DocumentMetadata, OpenDocumentResponse, SheetPage } from "../types/document";

export const usesNativeVibrancy = () => invoke<boolean>("uses_native_vibrancy");

export const getSamplesDir = () => invoke<string | null>("get_samples_dir");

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

export const byokAvailable = () => invoke<boolean>("byok_available");

export const byokSetKey = (provider: string, apiKey: string) =>
  invoke<void>("byok_set_key", { provider, apiKey });

export const byokHasKey = (provider: string) =>
  invoke<boolean>("byok_has_key", { provider });

export const byokDeleteKey = (provider: string) =>
  invoke<void>("byok_delete_key", { provider });

export const byokComplete = (req: {
  provider: string;
  baseUrl: string;
  model: string;
  prompt: string;
  context: string;
}) =>
  invoke<{ text: string; model: string; contextChars: number }>("byok_complete", { req });
