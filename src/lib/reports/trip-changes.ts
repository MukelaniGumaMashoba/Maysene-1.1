import { describeFieldText } from "@/lib/audit/format";

export type LoadChangeCategory =
  | "cancellations"
  | "reassignments"
  | "amendments";

export const LOAD_CHANGE_CATEGORIES: {
  value: LoadChangeCategory;
  label: string;
  description: string;
}[] = [
  {
    value: "cancellations",
    label: "Cancellations",
    description: "Loads cancelled or deleted.",
  },
  {
    value: "reassignments",
    label: "Reassignments",
    description: "Vehicle or driver assignment changes.",
  },
  {
    value: "amendments",
    label: "Amendments",
    description: "Other load field changes.",
  },
];

export function loadChangeCategoryLabel(
  category: LoadChangeCategory | null | undefined
): string {
  if (!category) return "Load changes";
  return (
    LOAD_CHANGE_CATEGORIES.find((item) => item.value === category)?.label ??
    "Load changes"
  );
}

export function loadChangeCategoryDescription(
  category: LoadChangeCategory | null | undefined
): string {
  if (!category) {
    return "Load cancellations, reassignments and amendments from the audit trail.";
  }
  return (
    LOAD_CHANGE_CATEGORIES.find((item) => item.value === category)
      ?.description ?? "Audit changes on loads."
  );
}

/** Plain-text summary built from the actual before/after field changes. */
export function summarizeLoadChangeChanges(
  changes: LoadChangeDiff[]
): string {
  if (!changes || changes.length === 0) return "—";

  const seen = new Set<string>();
  const parts: string[] = [];

  for (const change of changes) {
    const key = change.logical_key || change.field_name;
    if (seen.has(key)) continue;
    seen.add(key);

    const label = change.field_label || change.field_name;
    const before = describeFieldText(change.field_name, change.before_value);
    const after = describeFieldText(change.field_name, change.after_value);
    parts.push(`${label}: ${before} → ${after}`);
  }

  return parts.length > 0 ? parts.join("; ") : "—";
}

export function summarizeLoadChangeEvent(
  event: Pick<LoadChangeEvent, "action" | "changes">
): string {
  if (event.action === "delete") return "Load deleted";
  return summarizeLoadChangeChanges(event.changes);
}

export interface LoadChangeTotals {
  events: number;
  loads: number;
  users: number;
  days: number;
  avg_per_day: number;
  with_notes: number;
  distinct_fields: number;
}

export interface LoadChangeDailyRow {
  day: string;
  count: number;
}

export interface LoadChangeActorRow {
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  actor_role: string | null;
  count: number;
}

export interface LoadChangeFieldRow {
  logical_key: string;
  label: string;
  count: number;
}

export interface LoadChangeDiff {
  id: number;
  field_name: string;
  field_label: string | null;
  logical_key: string | null;
  before_value: unknown;
  after_value: unknown;
  value_type: string;
  is_derived: boolean;
  sort_order?: number;
}

export interface LoadChangeEvent {
  id: number;
  occurred_at: string;
  action: string;
  category: LoadChangeCategory;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  actor_role: string | null;
  entity_pk: string | null;
  entity_label: string | null;
  trip_id: string | null;
  load_ref: string | null;
  summary: string | null;
  source: string;
  reason: string | null;
  fields_changed: string[] | null;
  changes: LoadChangeDiff[];
}

export interface LoadChangeResponse {
  category: LoadChangeCategory | null;
  from: string;
  to: string;
  totals: LoadChangeTotals;
  daily: LoadChangeDailyRow[];
  byActor: LoadChangeActorRow[];
  byField: LoadChangeFieldRow[];
  events: LoadChangeEvent[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
  };
  filters: {
    fields: { key: string; label: string }[];
  };
}

/** Mirrors the logical keys/labels seeded in audit_trip_field_map. */
export const TRIP_CHANGE_FIELDS: { key: string; label: string }[] = [
  { key: "status", label: "Status" },
  { key: "status_notes", label: "Status notes" },
  { key: "vehicle_assignments", label: "Vehicle assignments" },
  { key: "drivers", label: "Drivers" },
  { key: "vehicles", label: "Vehicles" },
  { key: "vehicle", label: "Vehicle" },
  { key: "driver", label: "Driver" },
  { key: "order_number", label: "Order number" },
  { key: "trip_id", label: "Load nr" },
  { key: "rate", label: "Rate" },
  { key: "cargo", label: "Commodity" },
  { key: "cargo_weight", label: "Cargo weight" },
  { key: "origin", label: "Origin" },
  { key: "destination", label: "Destination" },
  { key: "start_date", label: "Start date" },
  { key: "end_date", label: "End date" },
  { key: "cost_centre", label: "Cost centre" },
  { key: "selected_client", label: "Selected client" },
  { key: "client_details", label: "Client details" },
  { key: "pickup_locations", label: "Pickup locations" },
  { key: "dropoff_locations", label: "Drop-off locations" },
  { key: "selected_stop_points", label: "Selected stop points" },
  { key: "stop_points", label: "Stop points" },
  { key: "waypoints", label: "Waypoints" },
  { key: "route", label: "Route" },
  { key: "trip_type", label: "Trip type" },
  { key: "selected_vehicle_type", label: "Selected vehicle type" },
  { key: "estimated_distance", label: "Estimated distance" },
  { key: "distance", label: "Distance" },
  { key: "approximate_fuel_cost", label: "Approximate fuel cost" },
  { key: "approximated_cpk", label: "Approximated CPK" },
  { key: "approximated_vehicle_cost", label: "Approximated vehicle cost" },
  { key: "approximated_driver_cost", label: "Approximated driver cost" },
  { key: "total_vehicle_cost", label: "Total vehicle cost" },
  { key: "goods_in_transit_premium", label: "Goods in transit premium" },
  { key: "fuel_price_per_liter", label: "Fuel price per liter" },
  { key: "notes", label: "Notes" },
  { key: "load_inspection_id", label: "Load inspection" },
];

export function sourceLabel(source: string | null | undefined): string {
  if (source === "app") return "Application";
  if (source === "db_trigger") return "Database trigger";
  if (source === "rpc") return "RPC";
  if (source === "system") return "System";
  return source || "—";
}
