import { summarizeEvent, type SummaryEvent } from "@/lib/audit/format";

export function AuditEventSummary({ event }: { event: SummaryEvent }) {
  return <span className="line-clamp-2">{summarizeEvent(event)}</span>;
}
