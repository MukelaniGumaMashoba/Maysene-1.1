/**
 * Reporting colour tokens (light mode).
 * Keep in sync with the `--report-*` tokens in src/app/globals.css.
 */
export const REPORT_COLORS = {
  blue: "#2563eb",
  blueDark: "#1d4ed8",
  blueLight: "#60a5fa",
  blueSoft: "#eff6ff",
  issued: "#1d4ed8",
  accepted: "#2563eb",
  acceptedOnly: "#60a5fa",
  completed: "#16a34a",
  outstanding: "#d97706",
  delayed: "#92400e",
  onTime: "#16a34a",
  noPlan: "#94a3b8",
  inProgress: "#d97706",
  grid: "#e2e8f0",
  axis: "#94a3b8",
} as const;

export const CHART_ANIMATION_MS = 650;
