export type CsvValue = string | number | boolean | null | undefined;

export interface ChartCsvColumn {
  key: string;
  label: string;
}

export interface ChartCsvConfig {
  title?: string;
  filename: string;
  columns: ChartCsvColumn[];
  rows: Record<string, CsvValue>[];
}

const FORMULA_START = /^[=+\-@\t\r]/;

export function escapeCsvValue(value: CsvValue): string {
  if (value === null || value === undefined) return "";

  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  let text = String(value);
  // Neutralise spreadsheet formulas in text fields.
  if (FORMULA_START.test(text)) {
    text = `'${text}`;
  }

  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

export function buildCsv(config: ChartCsvConfig): string {
  const header = config.columns
    .map((column) => escapeCsvValue(column.label))
    .join(",");

  const lines = config.rows.map((row) =>
    config.columns
      .map((column) => escapeCsvValue(row[column.key]))
      .join(",")
  );

  return [header, ...lines].join("\r\n");
}

export function downloadCsv(config: ChartCsvConfig): void {
  const csv = buildCsv(config);
  const blob = new Blob(["\uFEFF" + csv], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = config.filename.endsWith(".csv")
    ? config.filename
    : `${config.filename}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
