import type { Sheet } from "write-excel-file/node";
import { describeFieldText } from "@/lib/audit/format";
import { formatDateTime } from "./dates";
import { buildSheet } from "./excel";
import {
  loadChangeCategoryLabel,
  sourceLabel,
  summarizeLoadChangeEvent,
  TRIP_CHANGE_FIELDS,
  type LoadChangeCategory,
  type LoadChangeResponse,
} from "./trip-changes";

export function buildLoadChangeSheets(
  result: LoadChangeResponse,
  filters: {
    actor?: string | null;
    field?: string | null;
    search?: string | null;
  }
): Sheet<any>[] {
  const category = result.category as LoadChangeCategory | null;
  const categoryTitle = loadChangeCategoryLabel(category);
  const totals = result.totals;

  const fieldLabel = filters.field
    ? TRIP_CHANGE_FIELDS.find((item) => item.key === filters.field)?.label ??
      filters.field
    : "";

  const summaryRows: (string | number)[][] = [
    ["Report", categoryTitle],
    ["Date range", `${result.from} to ${result.to}`],
    ["Events", totals.events],
    ["Loads affected", totals.loads],
    ["Users", totals.users],
    ["Avg per day", totals.avg_per_day],
    ["With notes", totals.with_notes],
    ["Distinct fields", totals.distinct_fields],
  ];

  if (filters.actor) summaryRows.push(["Changed by contains", filters.actor]);
  if (fieldLabel) summaryRows.push(["Field", fieldLabel]);
  if (filters.search) summaryRows.push(["Load search", filters.search]);

  const summarySheet = buildSheet({
    name: "Summary",
    headers: ["Metric", "Value"],
    rows: summaryRows,
    widths: [28, 36],
  });

  const eventsSheet = buildSheet({
    name: "Events",
    headers: [
      "When",
      "Load nr",
      "Event type",
      "Action",
      "Changed fields",
      "Summary",
      "Changed by",
      "Email",
      "Role",
      "Source",
      "Event ID",
      "Reason",
    ],
    rows: (result.events ?? []).map((event) => [
      formatDateTime(event.occurred_at),
      event.trip_id || event.load_ref || event.entity_pk || "",
      loadChangeCategoryLabel(event.category),
      event.action === "delete" ? "Deleted" : "Updated",
      (event.fields_changed ?? []).join(", "),
      summarizeLoadChangeEvent(event),
      event.actor_name || event.actor_email || "System",
      event.actor_email ?? "",
      event.actor_role ?? "",
      sourceLabel(event.source),
      event.id,
      event.reason ?? "",
    ]),
    widths: [20, 14, 14, 10, 36, 50, 24, 28, 16, 18, 10, 32],
  });

  const changeRows: (string | number)[][] = [];
  for (const event of result.events ?? []) {
    const when = formatDateTime(event.occurred_at);
    const load = event.trip_id || event.load_ref || event.entity_pk || "";
    const changedBy = event.actor_name || event.actor_email || "System";

    for (const change of event.changes ?? []) {
      changeRows.push([
        event.id,
        when,
        load,
        loadChangeCategoryLabel(event.category),
        change.field_label || change.field_name,
        change.field_name,
        describeFieldText(change.field_name, change.before_value),
        describeFieldText(change.field_name, change.after_value),
        changedBy,
      ]);
    }
  }

  const changesSheet = buildSheet({
    name: "Changed Data",
    headers: [
      "Event ID",
      "When",
      "Load nr",
      "Category",
      "Field",
      "Column",
      "Before",
      "After",
      "Changed by",
    ],
    rows: changeRows,
    widths: [10, 20, 14, 14, 22, 22, 40, 40, 24],
  });

  const byUserSheet = buildSheet({
    name: "By User",
    headers: ["User", "Email", "Role", "Changes"],
    rows: (result.byActor ?? []).map((actor) => [
      actor.actor_name || actor.actor_email || "System",
      actor.actor_email ?? "",
      actor.actor_role ?? "",
      actor.count,
    ]),
    widths: [24, 28, 16, 10],
  });

  const byFieldSheet = buildSheet({
    name: "By Field",
    headers: ["Field", "Changes"],
    rows: (result.byField ?? []).map((field) => [field.label, field.count]),
    widths: [24, 10],
  });

  return [
    summarySheet,
    eventsSheet,
    changesSheet,
    byUserSheet,
    byFieldSheet,
  ];
}
