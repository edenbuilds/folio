export type ToolCategory = "PDF" | "Convert" | "Text & Data" | "Image";
export type ToolCategoryFilter = "All" | ToolCategory;
export type ToolSortMode = "recommended" | "name" | "category";

export type ToolId =
  | "json-schema"
  | "json-yaml"
  | "pdf-json"
  | "pdf-inspect"
  | "pdf-redact"
  | "pdf-blank"
  | "json-table"
  | "pdf-merge"
  | "pdf-split"
  | "pdf-rotate-delete"
  | "pdf-compress"
  | "pdf-extract-text"
  | "pdf-to-png"
  | "pdf-watermark"
  | "pdf-sign"
  | "images-to-pdf"
  | "convert-pandoc"
  | "text-case"
  | "json-format"
  | "csv-json"
  | "image-convert";

export interface DocumentToolDef {
  id: ToolId;
  category: ToolCategory;
  name: string;
  description: string;
  keywords: string;
}

export const DOCUMENT_TOOLS: DocumentToolDef[] = [
  {
    id: "pdf-inspect",
    category: "PDF",
    name: "Inspect PDF",
    description: "Check page types, find pages needing OCR and extract Markdown or tables.",
    keywords: "pdf inspect scanned text image classification confidence markdown tables csv ocr",
  },
  {
    id: "pdf-json",
    category: "PDF",
    name: "Inspect PDF -> JSON",
    description: "Review pages, tables and metadata, then copy or save the JSON report.",
    keywords: "inspect structured report export",
  },
  {
    id: "json-schema",
    category: "Text & Data",
    name: "JSON Schema Validator",
    description: "Check JSON against a schema and locate problems by path.",
    keywords: "validate schema properties types required",
  },
  {
    id: "json-yaml",
    category: "Convert",
    name: "JSON <-> YAML Converter",
    description: "Convert structured data between JSON and YAML.",
    keywords: "yml import export",
  },
  {
    id: "pdf-redact",
    category: "PDF",
    name: "Redact PDF PII",
    description: "Find personal information and custom terms before saving a redacted copy.",
    keywords: "pdf privacy permanent redact email phone credit card ssn ipv4",
  },
  {
    id: "pdf-blank",
    category: "PDF",
    name: "Insert Blank Page",
    description: "Add a blank page anywhere in a new copy of your PDF.",
    keywords: "pdf insert page blank append a4 letter",
  },
  {
    id: "pdf-merge",
    category: "PDF",
    name: "Merge PDFs",
    description: "Combine two or more PDF files into a single new PDF.",
    keywords: "pdf merge combine join concat append",
  },
  {
    id: "pdf-split",
    category: "PDF",
    name: "Split / Extract Pages",
    description: "Extract page ranges like 1-3, 5 into a new PDF.",
    keywords: "pdf split extract pages range slice",
  },
  {
    id: "pdf-rotate-delete",
    category: "PDF",
    name: "Rotate / Delete Pages",
    description: "Rotate pages by 90, 180, or 270 degrees or remove pages.",
    keywords: "pdf rotate delete remove pages orientation",
  },
  {
    id: "pdf-compress",
    category: "PDF",
    name: "Compress PDF",
    description: "Re-serialize with object streams to reduce PDF size.",
    keywords: "pdf compress optimize shrink size",
  },
  {
    id: "pdf-extract-text",
    category: "PDF",
    name: "Extract PDF Text",
    description: "Extract selectable text from every page of a PDF.",
    keywords: "pdf text extract copy ocr txt",
  },
  {
    id: "pdf-to-png",
    category: "PDF",
    name: "Render PDF Pages to PNG",
    description: "Render chosen PDF pages to crisp PNG images.",
    keywords: "pdf png image render export pages",
  },
  {
    id: "pdf-watermark",
    category: "PDF",
    name: "Watermark PDF",
    description: "Stamp a diagonal text watermark across all pages.",
    keywords: "pdf watermark stamp draft confidential text",
  },
  {
    id: "pdf-sign",
    category: "PDF",
    name: "E-Sign PDF",
    description: "Fill & Sign with SHA-256 audit trail, Keychain signature, or prepare signature request placeholders.",
    keywords: "pdf sign esign signature draw handwrite stamp keychain audit trail",
  },
  {
    id: "images-to-pdf",
    category: "PDF",
    name: "Images to PDF",
    description: "Pack PNG or JPEG images into a multi-page PDF.",
    keywords: "images png jpg jpeg to pdf convert combine",
  },
  {
    id: "convert-pandoc",
    category: "Convert",
    name: "Document Conversions & Pandoc",
    description: "Quick MD, DOCX, HTML, PDF, CSV, XLSX launchers and optional external Pandoc.",
    keywords: "convert pandoc md docx html pdf csv xlsx export",
  },
  {
    id: "text-case",
    category: "Text & Data",
    name: "Text Case Converter",
    description: "Switch text between upper, lower, title, sentence, camel, snake, and kebab.",
    keywords: "text case upper lower title sentence camel snake kebab",
  },
  {
    id: "json-format",
    category: "Text & Data",
    name: "JSON Formatter / Validator",
    description: "Pretty-print, minify, sort keys, and validate JSON.",
    keywords: "json format pretty minify validate sort keys",
  },
  {
    id: "json-table",
    category: "Text & Data",
    name: "JSON Array to CSV / XLSX",
    description: "Turn an array of JSON objects into a CSV file or an Excel workbook.",
    keywords: "json table spreadsheet excel export convert csv xlsx",
  },
  {
    id: "csv-json",
    category: "Text & Data",
    name: "CSV <-> JSON Converter",
    description: "Convert delimited CSV or TSV tables to JSON and back.",
    keywords: "csv tsv json convert delimiter table data",
  },
  {
    id: "image-convert",
    category: "Image",
    name: "Image Resize / Convert / Compress",
    description: "Resize with aspect lock and export PNG, JPEG, or WebP.",
    keywords: "image resize convert compress png jpg jpeg webp quality",
  },
];
