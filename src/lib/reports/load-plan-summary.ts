import { SAST_TIME_ZONE } from "./dates";

export type TripMileageValues = {
  openingKm: string;
  closingKm: string;
  actualKm: string;
};

export const TRIP_EXPORT_COLUMNS = [
  "id",
  "trip_id",
  "ordernumber",
  "status",
  "created_at",
  "startdate",
  "enddate",
  '"startDate"',
  '"endDate"',
  "end_date",
  "origin",
  "destination",
  "cargo",
  "estimated_distance",
  "total_distance",
  "start_mileage",
  "end_mileage",
  "stops_data",
  "status_history",
  "clientdetails",
  '"clientDetails"',
  "client_details",
  "selectedclient",
  '"selectedClient"',
  "selected_client",
  "pickuplocations",
  '"pickupLocations"',
  "dropofflocations",
  '"dropoffLocations"',
  "selectedstoppoints",
  '"selectedStopPoints"',
  "vehicleassignments",
  '"vehicleAssignments"',
  "vehicles",
  "vehicle",
  "driver",
  "accepted_at",
  "actual_start_time",
  "actual_end_time",
].join(",");

export const TRIP_SUMMARY_HEADERS = [
  "Load nr",
  "Load date",
  "Client",
  "Order number",
  "Commodity",
  "Pick Up",
  "Drop off",
  "Stop Points",
  "Horse",
  "Trailer",
  "Driver Name",
  "Expected KM",
  "Opening KM",
  "Closing KM",
  "Actual KM",
  "Trip Status 1 - Pending",
  "Trip Status 2 - Accepted",
  "Trip Status 3 - Arrived at Loading",
  "Trip Status 4 - Staging Area",
  "Trip Status 5 - Loading",
  "Trip Status 6 - On Trip",
  "Trip Status 7 - Offloading",
  "Trip Status 8 - End Trip After Offloading",
  "Total Time",
] as const;

export function parseJsonField(field: unknown): any {
  if (!field) return null;
  if (typeof field === "object") return field;
  try {
    return JSON.parse(String(field));
  } catch {
    return null;
  }
}

export function parseStatusHistory(raw: unknown): any[] {
  if (!raw) return [];
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];

  return value
    .map((entry) => {
      if (typeof entry !== "string") return entry;
      try {
        return JSON.parse(entry);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function parseDateValue(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  const text = String(value);
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  const hasTime = /T\d{2}:\d{2}/.test(text);
  const date = !hasZone && hasTime ? new Date(`${text}+02:00`) : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toIsoOrEmpty(value: unknown): string {
  const date = parseDateValue(value);
  return date ? date.toISOString() : "";
}

export function getLastStatusTimestamp(history: any[]): string {
  let latest: number | null = null;
  history.forEach((entry) => {
    const raw = entry?.timestamp || entry?.recorded_at;
    if (!raw) return;
    const date = parseDateValue(raw);
    if (!date) return;
    const ms = date.getTime();
    if (latest === null || ms > latest) latest = ms;
  });
  return latest !== null ? new Date(latest).toISOString() : "";
}

export function getVehicleRegistration(trip: any): string {
  const assignments =
    parseJsonField(trip.vehicleassignments ?? trip.vehicleAssignments) || [];
  const fromAssignment = assignments[0]?.vehicle?.name;
  if (fromAssignment) return String(fromAssignment).trim();
  if (typeof trip.vehicle === "string" && trip.vehicle.trim()) {
    return trip.vehicle.trim();
  }
  const vehicles = parseJsonField(trip.vehicles) || [];
  const fromVehicles = vehicles[0]?.name || vehicles[0]?.registration_number;
  return fromVehicles ? String(fromVehicles).trim() : "";
}

export function getTripMileageRequest(trip: any): {
  reg: string;
  openingAt: string;
  closingAt: string;
} {
  const reg = getVehicleRegistration(trip);
  const openingAt = toIsoOrEmpty(trip.created_at);
  const closingAt =
    getLastStatusTimestamp(parseStatusHistory(trip.status_history)) ||
    toIsoOrEmpty(trip.enddate || trip.end_date);
  return { reg, openingAt, closingAt };
}

function formatStatusTime(value: unknown): string {
  const date = parseDateValue(value);
  if (!date) return "";
  return date.toLocaleString("en-ZA", {
    timeZone: SAST_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function buildLoadPlanSummaryRow(
  trip: any,
  mileage: TripMileageValues
): Record<(typeof TRIP_SUMMARY_HEADERS)[number], string> {
  const assignments =
    parseJsonField(trip.vehicleassignments ?? trip.vehicleAssignments) || [];
  const vehicle = assignments[0]?.vehicle?.name || "";
  const trailer = assignments[0]?.trailer?.name || "";
  const driverName =
    assignments[0]?.drivers
      ?.map((d: any) => d.name || `${d.first_name} ${d.surname}`)
      .filter(Boolean)
      .join(", ") || "";
  const clientDetails = parseJsonField(trip.clientdetails ?? trip.clientDetails);
  const selectedClient = parseJsonField(trip.selectedclient || trip.selectedClient);
  const clientName =
    clientDetails?.name ||
    selectedClient?.name ||
    trip.client ||
    trip.selectedclient ||
    "";
  const pickupLocations =
    parseJsonField(trip.pickuplocations ?? trip.pickupLocations) || [];
  const dropoffLocations =
    parseJsonField(trip.dropofflocations ?? trip.dropoffLocations) || [];
  const selectedStopPoints =
    parseJsonField(trip.selectedstoppoints || trip.selectedStopPoints) || [];
  const stopsData = Array.isArray(trip.stops_data) ? trip.stops_data : [];

  const loadDate =
    trip.startdate ||
    trip.startDate ||
    (typeof trip.created_at === "string"
      ? trip.created_at.split("T")[0]
      : "") ||
    "";

  const pickup =
    pickupLocations[0]?.location ||
    pickupLocations[0]?.address ||
    trip.origin ||
    "";
  const dropoff =
    dropoffLocations[0]?.location ||
    dropoffLocations[0]?.address ||
    trip.destination ||
    "";
  const stopPoints =
    selectedStopPoints
      .map((sp: any) => sp.name || sp.location || sp.address || "")
      .filter(Boolean)
      .join("; ") || "-";

  const statusMap: Record<string, string> = {};
  stopsData.forEach((entry: any) => {
    const status = entry.status;
    const timestamp = entry.timestamp || entry.recorded_at;
    if (!statusMap[status] && timestamp) {
      statusMap[status] = formatStatusTime(timestamp);
    }
  });

  let totalTime = "";
  if (stopsData.length >= 2) {
    const first = parseDateValue(
      stopsData[0]?.timestamp || stopsData[0]?.recorded_at
    );
    const last = parseDateValue(
      stopsData[stopsData.length - 1]?.timestamp ||
        stopsData[stopsData.length - 1]?.recorded_at
    );
    if (first && last) {
      const diffMs = last.getTime() - first.getTime();
      const hours = Math.floor(diffMs / 3600000);
      const mins = Math.floor((diffMs % 3600000) / 60000);
      totalTime = `${hours}h ${mins}m`;
    }
  }

  return {
    "Load nr": trip.trip_id || "",
    "Load date": loadDate,
    Client: clientName,
    "Order number": trip.ordernumber || "",
    Commodity: trip.cargo || "",
    "Pick Up": pickup,
    "Drop off": dropoff,
    "Stop Points": stopPoints,
    Horse: vehicle,
    Trailer: trailer,
    "Driver Name": driverName,
    "Expected KM": trip.estimated_distance || "",
    "Opening KM": mileage.openingKm,
    "Closing KM": mileage.closingKm,
    "Actual KM": mileage.actualKm,
    "Trip Status 1 - Pending": statusMap["pending"] || "",
    "Trip Status 2 - Accepted": statusMap["accepted"] || "",
    "Trip Status 3 - Arrived at Loading": statusMap["arrived-at-loading"] || "",
    "Trip Status 4 - Staging Area": statusMap["staging-area"] || "",
    "Trip Status 5 - Loading": statusMap["loading"] || "",
    "Trip Status 6 - On Trip": statusMap["on-trip"] || "",
    "Trip Status 7 - Offloading": statusMap["offloading"] || "",
    "Trip Status 8 - End Trip After Offloading":
      statusMap["end-trip-after-offloading"] || "",
    "Total Time": totalTime,
  };
}
