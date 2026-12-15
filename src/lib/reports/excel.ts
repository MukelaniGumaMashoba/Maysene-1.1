import writeExcelFile from "write-excel-file/node";
import type { Cell, Sheet } from "write-excel-file/node";

export const HEADER_STYLE = {
  fontWeight: "bold" as const,
  backgroundColor: "#E2E8F0",
  textColor: "#0F172A",
  borderColor: "#CBD5E1",
  borderStyle: "thin" as const,
};

export const DELAYED_STYLE = {
  backgroundColor: "#92400E",
  textColor: "#FFFFFF",
  fontWeight: "bold" as const,
};

export const ON_TIME_STYLE = {
  backgroundColor: "#166534",
  textColor: "#FFFFFF",
  fontWeight: "bold" as const,
};

export const NO_PLAN_STYLE = {
  backgroundColor: "#E2E8F0",
  textColor: "#334155",
};

export const IN_PROGRESS_STYLE = {
  backgroundColor: "#FEF3C7",
  textColor: "#92400E",
};

export function delayStyle(status: string) {
  if (status === "delayed") return DELAYED_STYLE;
  if (status === "on_time") return ON_TIME_STYLE;
  if (status === "no_plan") return NO_PLAN_STYLE;
  if (status === "in_progress") return IN_PROGRESS_STYLE;
  return undefined;
}

export function delayLabel(status: string): string {
  if (status === "delayed") return "Delayed";
  if (status === "on_time") return "On time";
  if (status === "no_plan") return "No plan";
  if (status === "in_progress") return "In progress";
  return status;
}

export function styledCell(
  value: string | number | boolean | Date | null,
  style?: Record<string, unknown>
): Cell {
  if (!style) return value as Cell;
  return { value, ...style } as Cell;
}

export function headerRow(
  values: (string | number)[],
  style: Record<string, unknown> = HEADER_STYLE
): Cell[] {
  return values.map((value) => ({ value, ...style }) as Cell);
}

export interface SheetSpec {
  name: string;
  headers: (string | number)[];
  rows: Cell[][];
  widths?: number[];
  freezeHeader?: boolean;
  autoFilter?: boolean;
  dateFormat?: string;
  headerStyle?: Record<string, unknown>;
}

export function buildSheet(spec: SheetSpec): Sheet<any> {
  const data = [
    headerRow(spec.headers, spec.headerStyle),
    ...spec.rows,
  ] as any;
  const autoFilter =
    spec.autoFilter === false
      ? undefined
      : {
          from: { row: 1, column: 1 },
          to: {
            row: Math.max(1, spec.rows.length + 1),
            column: Math.max(1, spec.headers.length),
          },
        };

  return {
    sheet: spec.name,
    data,
    columns: spec.widths?.map((width) => ({ width })),
    orientation: "landscape",
    stickyRowsCount: spec.freezeHeader === false ? undefined : 1,
    autoFilter,
    dateFormat: spec.dateFormat ?? "dd/mm/yyyy hh:mm",
  } as Sheet<any>;
}

export async function workbookToBuffer(sheets: Sheet<any>[]): Promise<Buffer> {
  return writeExcelFile(sheets, {
    fontFamily: "Calibri",
    fontSize: 11,
  }).toBuffer();
}

export function xlsxResponse(buffer: Buffer, filename: string): Response {
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
