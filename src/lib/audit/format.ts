/**
 * Audit display formatter.
 *
 * Turns arbitrary JSON-ish audit values into a structured, human-readable
 * model. Nothing here ever renders JSON, arrays or code: the renderer turns
 * this model into text, definition lists and collapsible cards.
 */

export type ValueNode =
  | { kind: "empty" }
  | { kind: "text"; text: string }
  | { kind: "date"; text: string }
  | { kind: "bool"; text: string }
  | { kind: "money"; text: string }
  | { kind: "link"; text: string; href: string }
  | { kind: "object"; title?: string; entries: FieldEntry[] }
  | { kind: "list"; title?: string; items: ListItem[]; total: number };

export interface FieldEntry {
  key: string;
  label: string;
  value: ValueNode;
}

export interface ListItem {
  key: string;
  title?: string;
  value: ValueNode;
}

export interface SummaryEvent {
  action: string;
  changed_fields?: string[] | null;
  derived_fields?: string[] | null;
  summary?: string | null;
  entity_label?: string | null;
  entity_table?: string | null;
  module?: string | null;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UUID_IN_TEXT_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const UPPER_WORDS = new Set([
  "id",
  "uuid",
  "cpk",
  "vat",
  "odo",
  "pdp",
  "url",
  "kpi",
  "vin",
  "sku",
]);

const COMPOUND_LABELS: Record<string, string> = {
  vehicleassignments: "Vehicle Assignments",
  vehicleassignment: "Vehicle Assignment",
  pickuplocations: "Pickup Locations",
  pickuplocation: "Pickup Location",
  dropofflocations: "Drop-off Locations",
  dropofflocation: "Drop-off Location",
  selectedstoppoints: "Selected Stop Points",
  clientdetails: "Client Details",
  selectedclient: "Selected Client",
  cargoweight: "Cargo Weight",
  costcentre: "Cost Centre",
  ordernumber: "Order Number",
  jobidworkshop: "Job ID Workshop",
  jobparts: "Job Parts",
  givenparts: "Given Parts",
  totalpartscost: "Total Parts Cost",
  fuelpriceused: "Fuel Price Used",
  estimateddistance: "Estimated Distance",
  statusnotes: "Status Notes",
  unauthorizedstopscount: "Unauthorized Stops Count",
  unauthorisedstopscount: "Unauthorised Stops Count",
  createdby: "Created By",
  updatedby: "Updated By",
};

const TITLE_KEYS = [  "name",
  "full_name",
  "title",
  "label",
  "company_name",
  "contact_person",
  "registration_no",
  "fleet_number",
  "trip_id",
  "jobid_workshop",
  "item_code",
  "part_name",
  "part_number",
  "invoice_number",
  "quotation_number",
  "work_name",
  "trading_name",
  "email",
  "description",
];

const MONEY_KEY_RE =
  /(cost|price|rate|amount|premium|revenue|balance|salary|subtotal|credit_limit|average_job_value|unit_cost|grand_total)/i;
const NON_MONEY_KEY_RE =
  /(count|qty|quantity|hours|minutes|km|distance|jobs|days|age|percent|percentage)/i;

export function isUuid(value: unknown): boolean {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

/** Keys that are internal identifiers and should not be shown as data. */
export function isInternalKey(key: string): boolean {
  const k = key.toLowerCase();
  return k === "id" || k === "uuid" || k.endsWith("_id") || k.endsWith("_uuid");
}

/** Top-level diff fields that are pure noise (the entity label identifies the record). */
export function isHiddenField(fieldName: string): boolean {
  const k = fieldName.toLowerCase();
  return k === "id" || k === "uuid" || k.endsWith("_uuid");
}

export function humanizeKey(key: string): string {
  const compact = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (COMPOUND_LABELS[compact]) return COMPOUND_LABELS[compact];

  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

  return words
    .map((word) => {
      const lower = word.toLowerCase();
      if (lower === "jobid") return "Job ID";
      if (UPPER_WORDS.has(lower)) return word.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  const looksLikeJson =
    (first === "{" && last === "}") || (first === "[" && last === "]");
  if (!looksLikeJson) return value;
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function isNumericString(value: string): boolean {
  return value !== "" && !Number.isNaN(Number(value));
}

function isMoneyKey(key: string): boolean {
  if (!key) return false;
  if (NON_MONEY_KEY_RE.test(key)) return false;
  return MONEY_KEY_RE.test(key) || /(^|_)total$/i.test(key);
}

function formatMoney(value: number): string {
  return `R ${value.toLocaleString("en-ZA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateString(value: string): string | null {
  if (!ISO_DATE_RE.test(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const dateOnly = value.length === 10;
  return date.toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "short",
    day: "2-digit",
    ...(dateOnly
      ? {}
      : { hour: "2-digit", minute: "2-digit" }),
  });
}

function toSafeUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") return value;
  } catch {
    // not a URL
  }
  return null;
}

function firstInternalValue(obj: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(obj)) {
    if (!isInternalKey(key)) continue;
    if (isUuid(value)) continue;
    if (value === null || value === undefined || String(value).trim() === "") {
      continue;
    }
    return String(value);
  }
  return null;
}

function deriveTitle(obj: Record<string, unknown>): string | undefined {
  for (const key of TITLE_KEYS) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }

  const first = obj.first_name;
  const last = obj.surname ?? obj.last_name;
  if (typeof first === "string" && first.trim()) {
    const name = `${first} ${typeof last === "string" ? last : ""}`.trim();
    if (name) return name;
  }

  return undefined;
}

export function describeValue(
  value: unknown,
  key = "",
  depth = 0
): ValueNode {
  const parsed = parseMaybeJson(value);
  if (parsed !== value) return describeValue(parsed, key, depth);

  if (value === null || value === undefined) return { kind: "empty" };

  if (typeof value === "boolean") {
    return { kind: "bool", text: value ? "Yes" : "No" };
  }

  if (typeof value === "number") {
    if (isMoneyKey(key)) return { kind: "money", text: formatMoney(value) };
    return { kind: "text", text: value.toLocaleString("en-ZA") };
  }

  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return { kind: "empty" };
    if (isUuid(text)) return { kind: "empty" };

    const date = formatDateString(text);
    if (date) return { kind: "date", text: date };

    const url = toSafeUrl(text);
    if (url) return { kind: "link", text: "Open file", href: url };

    if (isMoneyKey(key) && isNumericString(text)) {
      return { kind: "money", text: formatMoney(Number(text)) };
    }

    return { kind: "text", text };
  }

  if (Array.isArray(value)) return describeArray(value, key, depth);

  if (typeof value === "object") {
    return describeObject(value as Record<string, unknown>, depth);
  }

  return { kind: "text", text: String(value) };
}

function describeArray(
  values: unknown[],
  key: string,
  depth: number
): ValueNode {
  if (values.length === 0) return { kind: "empty" };

  const items: ListItem[] = values.map((raw, index) => {
    const parsed = parseMaybeJson(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      return {
        key: String(index),
        title: deriveTitle(obj),
        value: describeObject(obj, depth + 1),
      };
    }
    return {
      key: String(index),
      value: describeValue(parsed, key, depth + 1),
    };
  });

  if (items.every((item) => item.value.kind === "empty")) {
    return { kind: "empty" };
  }

  return { kind: "list", items, total: values.length };
}

function describeObject(
  obj: Record<string, unknown>,
  depth: number
): ValueNode {
  const title = deriveTitle(obj);
  const nameValue =
    typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : null;
  const entries: FieldEntry[] = [];

  for (const [entryKey, value] of Object.entries(obj)) {
    if (isInternalKey(entryKey)) {
      // Hide ids/UUIDs whenever there is a readable field. If there is none,
      // the id is used as the whole display value below.
      continue;
    }
    if (isUuid(value)) continue;
    if (value === null || value === undefined) continue;
    if (typeof value === "string" && !value.trim()) continue;

    // A readable name already carries these parts.
    if (
      nameValue &&
      ["first_name", "surname", "last_name", "full_name"].includes(entryKey)
    ) {
      continue;
    }

    // Don't repeat the title as a field.
    if (
      title &&
      ["name", "full_name", "title", "label"].includes(entryKey) &&
      String(value) === title
    ) {
      continue;
    }

    entries.push({
      key: entryKey,
      label: humanizeKey(entryKey),
      value: describeValue(value, entryKey, depth + 1),
    });
  }

  if (entries.length === 0) {
    if (title) return { kind: "object", title, entries: [] };
    const fallback = firstInternalValue(obj);
    if (fallback) return { kind: "text", text: fallback };
    return { kind: "empty" };
  }

  return { kind: "object", title, entries };
}

function describeCoordinates(value: unknown): ValueNode {
  const parsed = parseMaybeJson(value);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    const lat = obj.lat ?? obj.latitude;
    const lng = obj.lng ?? obj.lon ?? obj.longitude;
    if (typeof lat === "number" && typeof lng === "number") {
      return { kind: "text", text: `Latitude ${lat}, Longitude ${lng}` };
    }
  }
  if (Array.isArray(parsed) && parsed.length >= 2) {
    return {
      kind: "text",
      text: `Latitude ${parsed[0]}, Longitude ${parsed[1]}`,
    };
  }
  return describeValue(value, "coordinates");
}

function describePolygon(value: unknown): ValueNode {
  const parsed = parseMaybeJson(value);
  if (Array.isArray(parsed)) {
    return {
      kind: "text",
      text: `Area defined (${parsed.length} point${parsed.length === 1 ? "" : "s"})`,
    };
  }
  return describeValue(value, "polygon");
}

function describePhotos(value: unknown): ValueNode {
  const parsed = parseMaybeJson(value);
  if (Array.isArray(parsed)) {
    const items: ListItem[] = parsed.map((photo, index) => ({
      key: String(index),
      title: `Photo ${index + 1}`,
      value: describeValue(photo, "photo"),
    }));
    return { kind: "list", items, total: parsed.length };
  }
  return describeValue(value, "photos");
}

function describeVehicleAssignments(value: unknown): ValueNode {
  const parsed = parseMaybeJson(value);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const obj = list.find(
    (item) => item && typeof item === "object" && !Array.isArray(item)
  ) as Record<string, unknown> | undefined;

  if (!obj) return describeValue(value, "vehicle_assignments");

  const node = describeObject(obj, 0);
  if (node.kind === "object") return { ...node, title: "Vehicle Assignment" };
  return node;
}

/** Field-aware rendering: applies known shapes, then falls back to generic. */
export function describeField(fieldName: string, value: unknown): ValueNode {
  const normalized = fieldName.toLowerCase().replace(/[^a-z0-9]/g, "");

  if (normalized === "coordinates") return describeCoordinates(value);
  if (normalized === "polygon") return describePolygon(value);
  if (normalized === "photos") return describePhotos(value);
  if (normalized === "vehicleassignments" || normalized === "vehicleassignment") {
    return describeVehicleAssignments(value);
  }

  return describeValue(value, fieldName);
}

/** Plain-text rendering of a ValueNode for tables/exports (never raw JSON). */
export function valueNodeToText(node: ValueNode): string {
  switch (node.kind) {
    case "empty":
      return "—";
    case "text":
    case "date":
    case "bool":
    case "money":
    case "link":
      return node.text;
    case "object": {
      const parts = node.entries.map(
        (entry) => `${entry.label}: ${valueNodeToText(entry.value)}`
      );
      const text = [node.title, ...parts].filter(Boolean).join(" · ");
      return text || "—";
    }
    case "list": {
      const items = node.items
        .map((item) => {
          const value = valueNodeToText(item.value);
          if (
            item.title &&
            item.value.kind === "object" &&
            item.value.title === item.title
          ) {
            return value;
          }
          return item.title ? `${item.title}: ${value}` : value;
        })
        .filter(Boolean);
      return items.join("; ") || "—";
    }
  }
}

export function describeFieldText(fieldName: string, value: unknown): string {
  return valueNodeToText(describeField(fieldName, value));
}

export function displayEntityLabel(
  label?: string | null,
  table?: string | null
): string {
  if (label && !isUuid(label) && !label.trim().startsWith("{")) {
    return label.trim();
  }
  return table ? humanizeKey(table) : "Record";
}

function isCleanSummary(summary?: string | null): boolean {
  if (!summary) return false;
  const text = summary.trim();
  if (!text) return false;
  if (text.includes("{") || text.includes("[") || text.includes('":')) {
    return false;
  }
  // Internal identifiers should never leak into the collapsed summary.
  if (/(^|;\s*)(id|uuid):/i.test(text)) return false;
  if (UUID_IN_TEXT_RE.test(text)) return false;
  // Long technical values belong in the expanded diff, not the one-liner.
  if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return false;
  if (/https?:\/\//i.test(text)) return false;
  const lower = text.toLowerCase();
  for (const compact of Object.keys(COMPOUND_LABELS)) {
    if (lower.includes(compact)) return false;
  }
  return true;
}

export function summarizeEvent(event: SummaryEvent): string {
  if (
    event.module === "auth" ||
    event.action === "login" ||
    event.action === "logout" ||
    event.action === "login_failed"
  ) {
    return event.summary?.trim() || humanizeKey(event.action);
  }

  if (isCleanSummary(event.summary)) return event.summary!.trim();

  const labels = Array.from(
    new Set(
      (event.changed_fields ?? [])
        .filter((field) => !isHiddenField(field))
        .map(humanizeKey)
    )
  );

  const entity = displayEntityLabel(event.entity_label, event.entity_table);

  if (event.action === "create") {
    return labels.length
      ? `Created ${entity} with ${labels.length} field${labels.length === 1 ? "" : "s"}`
      : `Created ${entity}`;
  }

  if (event.action === "delete") return `Deleted ${entity}`;
  if (event.action === "restore") return `Restored ${entity}`;

  if (labels.length === 0) return `Updated ${entity}`;

  const shown = labels.slice(0, 3).join(", ");
  return `Updated ${shown}${labels.length > 3 ? "…" : ""}`;
}
