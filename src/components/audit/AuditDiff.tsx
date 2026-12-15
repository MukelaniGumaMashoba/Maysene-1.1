"use client";

import { describeField, humanizeKey, isHiddenField } from "@/lib/audit/format";
import { AuditValue } from "./AuditValue";

export interface AuditChangeRow {
  id: number;
  field_name: string;
  field_label: string | null;
  before_value: unknown;
  after_value: unknown;
  value_type: string;
  is_derived: boolean;
}

function DiffTable({ rows }: { rows: AuditChangeRow[] }) {
  return (
    <div className="overflow-hidden rounded-md border bg-white">
      <table className="w-full table-fixed text-sm">
        <thead className="bg-slate-100 text-[11px] uppercase text-slate-600">
          <tr>
            <th className="w-[22%] px-3 py-2 text-left font-semibold">Field</th>
            <th className="w-[39%] px-3 py-2 text-left font-semibold">Before</th>
            <th className="w-[39%] px-3 py-2 text-left font-semibold">After</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t align-top">
              <td className="px-3 py-2 text-sm font-medium text-slate-800">
                {humanizeKey(row.field_name)}
              </td>
              <td className="px-3 py-2 text-sm text-rose-700">
                <AuditValue
                  node={describeField(row.field_name, row.before_value)}
                />
              </td>
              <td className="px-3 py-2 text-sm text-emerald-700">
                <AuditValue
                  node={describeField(row.field_name, row.after_value)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AuditDiffTable({ changes }: { changes: AuditChangeRow[] }) {
  const visible = changes.filter(
    (change) => !isHiddenField(change.field_name)
  );
  const direct = visible.filter((change) => !change.is_derived);
  const derived = visible.filter((change) => change.is_derived);

  if (direct.length === 0 && derived.length === 0) {
    return (
      <div className="text-xs text-muted-foreground">
        No displayable field changes.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {direct.length > 0 && <DiffTable rows={direct} />}

      {derived.length > 0 && (
        <details className="rounded-md border bg-white px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            System-derived changes ({derived.length})
          </summary>
          <div className="mt-2">
            <DiffTable rows={derived} />
          </div>
        </details>
      )}
    </div>
  );
}
