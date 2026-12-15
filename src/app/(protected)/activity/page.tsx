"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  History,
  RefreshCw,
  Search,
  ShieldCheck,
  User,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { AuditDiffTable, type AuditChangeRow } from "@/components/audit/AuditDiff";
import { AuditEventSummary } from "@/components/audit/AuditSummary";
import { displayEntityLabel } from "@/lib/audit/format";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";

const PAGE_SIZE = 25;
const HEAD_COLUMNS =
  "id,occurred_at,actor_id,actor_name,actor_email,actor_role,action,action_family,module,submodule,entity_table,entity_pk,entity_label,entity_href,changed_fields,derived_fields,summary,source";

type AuditEvent = {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  action_family: string;
  module: string;
  submodule: string | null;
  entity_table: string;
  entity_pk: string | null;
  entity_label: string | null;
  entity_href: string | null;
  changed_fields: string[] | null;
  derived_fields: string[] | null;
  summary: string | null;
  source: string;
};

type EntityOption = {
  table_name: string;
  entity_label_singular: string;
  module: string;
};

const MODULES = [
  "fleet",
  "workshop",
  "inventory",
  "users",
  "auth",
  "system",
];

const ACTIONS = [
  "create",
  "update",
  "delete",
  "restore",
  "login",
  "logout",
  "login_failed",
];

const ACTION_STYLES: Record<string, string> = {
  create: "bg-emerald-100 text-emerald-800 border-emerald-200",
  update: "bg-blue-100 text-blue-800 border-blue-200",
  delete: "bg-rose-100 text-rose-800 border-rose-200",
  restore: "bg-amber-100 text-amber-800 border-amber-200",
  login: "bg-slate-100 text-slate-700 border-slate-200",
  logout: "bg-slate-100 text-slate-700 border-slate-200",
  login_failed: "bg-rose-100 text-rose-800 border-rose-200",
};

function formatDateTime(value: string) {
  try {
    return new Date(value).toLocaleString("en-ZA", {
      timeZone: "Africa/Johannesburg",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return value;
  }
}

function formatClock(value: string) {
  try {
    return new Date(value).toLocaleTimeString("en-ZA", {
      timeZone: "Africa/Johannesburg",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function initials(name: string | null, email: string | null) {
  const source = (name || email || "?").trim();
  if (!source) return "?";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function titleCase(value: string) {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function rangeBounds(range: string) {
  const now = new Date();
  const start = new Date(now);
  if (range === "today") {
    start.setHours(0, 0, 0, 0);
  } else if (range === "7d") {
    start.setDate(start.getDate() - 7);
  } else if (range === "30d") {
    start.setDate(start.getDate() - 30);
  } else {
    start.setDate(start.getDate() - 90);
  }
  return {
    since: start.toISOString(),
    until: new Date(now.getTime() + 60_000).toISOString(),
  };
}

export default function ActivityPage() {
  const supabase = useMemo(() => createClient() as any, []);

  const [tab, setTab] = useState("activity");

  const [range, setRange] = useState("7d");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [entityFilter, setEntityFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);

  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [changes, setChanges] = useState<Record<number, AuditChangeRow[]>>({});

  const [entities, setEntities] = useState<EntityOption[]>([]);
  const [stats, setStats] = useState({
    today: 0,
    deletes: 0,
    logins: 0,
    total: 0,
  });

  const [recordTable, setRecordTable] = useState("workshop_job");
  const [recordPk, setRecordPk] = useState("");
  const [recordEvents, setRecordEvents] = useState<AuditEvent[]>([]);
  const [recordLoading, setRecordLoading] = useState(false);
  const [recordSearched, setRecordSearched] = useState(false);

  const loadEntities = useCallback(async () => {
    const { data, error } = await supabase
      .from("audit_entity_registry")
      .select("table_name,entity_label_singular,module")
      .eq("enabled", true)
      .eq("in_scope", true)
      .order("module", { ascending: true })
      .order("entity_label_singular", { ascending: true });

    if (!error && data) {
      setEntities(data as EntityOption[]);
    }
  }, [supabase]);

  const loadStats = useCallback(async () => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const sinceToday = startOfToday.toISOString();
    const sinceWeek = sevenDaysAgo.toISOString();

    const [today, deletes, logins, total] = await Promise.all([
      supabase
        .from("audit_events")
        .select("id", { count: "exact", head: true })
        .gte("occurred_at", sinceToday),
      supabase
        .from("audit_events")
        .select("id", { count: "exact", head: true })
        .eq("action", "delete")
        .gte("occurred_at", sinceWeek),
      supabase
        .from("audit_events")
        .select("id", { count: "exact", head: true })
        .eq("module", "auth")
        .eq("action", "login")
        .gte("occurred_at", sinceWeek),
      supabase
        .from("audit_events")
        .select("id", { count: "exact", head: true })
        .gte("occurred_at", sinceWeek),
    ]);

    setStats({
      today: today.count ?? 0,
      deletes: deletes.count ?? 0,
      logins: logins.count ?? 0,
      total: total.count ?? 0,
    });
  }, [supabase]);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    const { since, until } = rangeBounds(range);

    let query = supabase
      .from("audit_events")
      .select(HEAD_COLUMNS)
      .gte("occurred_at", since)
      .lt("occurred_at", until);

    if (moduleFilter !== "all") query = query.eq("module", moduleFilter);
    if (actionFilter !== "all") query = query.eq("action", actionFilter);
    if (entityFilter !== "all") query = query.eq("entity_table", entityFilter);
    if (search.trim()) {
      query = query.textSearch("search_vector", search.trim(), {
        type: "websearch",
        config: "simple",
      });
    }

    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await query
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);

    if (error) {
      console.error("audit events error:", error.message);
      setEvents([]);
    } else {
      setEvents((data ?? []) as AuditEvent[]);
    }
    setLoading(false);
  }, [
    supabase,
    range,
    moduleFilter,
    actionFilter,
    entityFilter,
    search,
    page,
  ]);

  useEffect(() => {
    loadEntities();
    loadStats();
  }, [loadEntities, loadStats]);

  useEffect(() => {
    if (tab === "activity") {
      loadEvents();
    }
  }, [tab, loadEvents]);

  async function toggleEvent(id: number) {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);

    if (!changes[id]) {
      const { data, error } = await supabase
        .from("audit_event_changes")
        .select("id,field_name,field_label,before_value,after_value,value_type,is_derived")
        .eq("event_id", id)
        .order("field_name", { ascending: true });

      if (!error && data) {
        setChanges((prev) => ({ ...prev, [id]: data as AuditChangeRow[] }));
      }
    }
  }

  async function loadRecord() {
    const pk = recordPk.trim();
    if (!pk) return;
    setRecordLoading(true);
    setRecordSearched(true);

    const { data, error } = await supabase
      .from("audit_events")
      .select(HEAD_COLUMNS)
      .eq("entity_table", recordTable)
      .eq("entity_pk", pk)
      .order("occurred_at", { ascending: false })
      .limit(100);

    if (!error && data) {
      setRecordEvents(data as AuditEvent[]);
    } else {
      setRecordEvents([]);
    }
    setRecordLoading(false);
  }

  function applySearch(event: React.FormEvent) {
    event.preventDefault();
    setPage(0);
    setSearch(searchInput);
  }

  function resetFilters() {
    setRange("7d");
    setModuleFilter("all");
    setActionFilter("all");
    setEntityFilter("all");
    setSearchInput("");
    setSearch("");
    setPage(0);
  }

  function renderActor(event: AuditEvent) {
    return (
      <div className="flex items-center gap-2">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-700">
          {initials(event.actor_name, event.actor_email)}
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-slate-900">
            {event.actor_name || event.actor_email || "System"}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {event.actor_role ? titleCase(event.actor_role) : event.actor_email || "—"}
          </div>
        </div>
      </div>
    );
  }

  function renderEventRow(event: AuditEvent, index: number) {
    const isOpen = expandedId === event.id;
    const rows = changes[event.id] ?? [];

    return (
      <div key={event.id} className="border-b last:border-b-0">
        <div
          role="button"
          tabIndex={0}
          onClick={() => toggleEvent(event.id)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggleEvent(event.id);
            }
          }}
          className="flex w-full cursor-pointer items-start gap-4 px-4 py-3 text-left transition-colors hover:bg-slate-50"
        >
          <div className="flex w-24 shrink-0 flex-col text-xs text-muted-foreground">
            <span className="font-mono text-slate-700">
              {formatClock(event.occurred_at)}
            </span>
            <span>{formatDateTime(event.occurred_at).split(",")[0]}</span>
          </div>

          <div className="w-44 shrink-0">{renderActor(event)}</div>

          <div className="w-24 shrink-0">
            <Badge
              variant="outline"
              className={ACTION_STYLES[event.action] ?? ""}
            >
              {titleCase(event.action)}
            </Badge>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-medium text-slate-900">
                {displayEntityLabel(event.entity_label, event.entity_table)}
              </span>
              <span className="text-xs text-muted-foreground">
                {titleCase(event.entity_table)}
              </span>
              <Badge variant="secondary" className="text-[10px]">
                {titleCase(event.module)}
              </Badge>
              {event.source === "db_trigger" && (
                <Badge variant="secondary" className="text-[10px]">
                  auto
                </Badge>
              )}
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              <AuditEventSummary event={event} />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {event.entity_href && (
              <a
                href={event.entity_href}
                onClick={(e) => e.stopPropagation()}
                className="text-xs text-blue-600 hover:underline"
              >
                Open
              </a>
            )}
            {isOpen ? (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
        </div>

        {isOpen && (
          <div className="bg-slate-50 px-4 py-4">
            {rows.length === 0 ? (
              <div className="text-xs text-muted-foreground">
                No field changes recorded for this event.
              </div>
            ) : (
              <AuditDiffTable changes={rows} />
            )}

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {formatDateTime(event.occurred_at)}
              </span>
              <span className="inline-flex items-center gap-1">
                <User className="h-3 w-3" />
                {event.actor_email || "system"}
              </span>
            </div>
            <details className="mt-1 text-[11px] text-muted-foreground">
              <summary className="cursor-pointer">Technical details</summary>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                <span>Record type: {titleCase(event.entity_table)}</span>
                {event.entity_pk && !/^[0-9a-f]{8}-/i.test(event.entity_pk) && (
                  <span>Record reference: {event.entity_pk}</span>
                )}
                <span>Event reference: {event.id}</span>
                <span>
                  Source:{" "}
                  {event.source === "db_trigger"
                    ? "Database trigger"
                    : event.source === "app"
                      ? "Application"
                      : titleCase(event.source)}
                </span>
              </div>
            </details>
          </div>
        )}
      </div>
    );
  }

  const statCards = [
    { label: "Events today", value: stats.today, icon: History },
    { label: "Deletions (7d)", value: stats.deletes, icon: ShieldCheck },
    { label: "Sign-ins (7d)", value: stats.logins, icon: User },
    { label: "Events (7d)", value: stats.total, icon: Database },
  ];

  return (
    <div className="container mx-auto space-y-6 p-4 md:p-6">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <History className="h-6 w-6" />
          Activity &amp; Audit Trail
        </h1>
        <p className="text-sm text-muted-foreground">
          Every create, update and delete, with who changed it and the before / after values.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {statCards.map((card) => (
          <Card key={card.label} className="py-4">
            <CardContent className="flex items-center justify-between px-4">
              <div>
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {card.label}
                </div>
                <div className="mt-1 text-2xl font-bold text-slate-900">
                  {card.value.toLocaleString("en-ZA")}
                </div>
              </div>
              <card.icon className="h-8 w-8 text-slate-300" />
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="w-full justify-start md:w-fit">
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="record">Record timeline</TabsTrigger>
        </TabsList>

        <TabsContent value="activity" className="space-y-4">
          <Card className="py-4">
            <CardContent className="px-4">
              <form onSubmit={applySearch} className="flex flex-wrap items-end gap-2">
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase text-muted-foreground">
                    Period
                  </span>
                  <Select
                    value={range}
                    onValueChange={(value) => {
                      setRange(value);
                      setPage(0);
                    }}
                  >
                    <SelectTrigger className="w-[120px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="today">Today</SelectItem>
                      <SelectItem value="7d">Last 7 days</SelectItem>
                      <SelectItem value="30d">Last 30 days</SelectItem>
                      <SelectItem value="90d">Last 90 days</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase text-muted-foreground">
                    Module
                  </span>
                  <Select
                    value={moduleFilter}
                    onValueChange={(value) => {
                      setModuleFilter(value);
                      setPage(0);
                    }}
                  >
                    <SelectTrigger className="w-[130px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All modules</SelectItem>
                      {MODULES.map((module) => (
                        <SelectItem key={module} value={module}>
                          {titleCase(module)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase text-muted-foreground">
                    Action
                  </span>
                  <Select
                    value={actionFilter}
                    onValueChange={(value) => {
                      setActionFilter(value);
                      setPage(0);
                    }}
                  >
                    <SelectTrigger className="w-[130px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All actions</SelectItem>
                      {ACTIONS.map((action) => (
                        <SelectItem key={action} value={action}>
                          {titleCase(action)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase text-muted-foreground">
                    Record type
                  </span>
                  <Select
                    value={entityFilter}
                    onValueChange={(value) => {
                      setEntityFilter(value);
                      setPage(0);
                    }}
                  >
                    <SelectTrigger className="w-[170px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All records</SelectItem>
                      {entities.map((entity) => (
                        <SelectItem key={entity.table_name} value={entity.table_name}>
                          {entity.entity_label_singular} · {titleCase(entity.module)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex min-w-[200px] flex-1 flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase text-muted-foreground">
                    Search
                  </span>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Actor, record, summary…"
                      className="pl-8"
                    />
                  </div>
                </div>

                <Button type="submit">Apply</Button>
                <Button type="button" variant="outline" onClick={resetFilters}>
                  Reset
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => {
                    loadEvents();
                    loadStats();
                  }}
                  title="Refresh"
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="overflow-hidden rounded-lg border bg-white">
            <div className="flex items-center justify-between border-b bg-slate-50 px-4 py-2.5">
              <div className="text-sm font-semibold text-slate-800">
                {loading ? "Loading…" : `Page ${page + 1}`}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 0 || loading}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loading || events.length < PAGE_SIZE}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>

            {loading ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 6 }).map((_, index) => (
                  <Skeleton key={index} className="h-12 w-full" />
                ))}
              </div>
            ) : events.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
                <History className="h-8 w-8 text-slate-300" />
                <div className="text-sm font-medium text-slate-700">
                  No activity found
                </div>
                <div className="text-xs text-muted-foreground">
                  Try a wider period or reset the filters.
                </div>
              </div>
            ) : (
              <div>{events.map(renderEventRow)}</div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="record" className="space-y-4">
          <Card className="py-4">
            <CardContent className="px-4">
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase text-muted-foreground">
                    Record type
                  </span>
                  <Select value={recordTable} onValueChange={setRecordTable}>
                    <SelectTrigger className="w-[220px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {entities.map((entity) => (
                        <SelectItem key={entity.table_name} value={entity.table_name}>
                          {entity.entity_label_singular} · {titleCase(entity.module)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex min-w-[180px] flex-col gap-1">
                  <span className="text-[11px] font-medium uppercase text-muted-foreground">
                    Record ID
                  </span>
                  <Input
                    value={recordPk}
                    onChange={(e) => setRecordPk(e.target.value)}
                    placeholder="e.g. 1042"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") loadRecord();
                    }}
                  />
                </div>

                <Button onClick={loadRecord} disabled={recordLoading || !recordPk.trim()}>
                  {recordLoading ? "Loading…" : "Show timeline"}
                </Button>
              </div>
            </CardContent>
          </Card>

          {!recordSearched ? (
            <div className="rounded-lg border bg-white py-16 text-center">
              <History className="mx-auto h-8 w-8 text-slate-300" />
              <div className="mt-2 text-sm text-muted-foreground">
                Pick a record type and ID to see its full change history.
              </div>
            </div>
          ) : recordEvents.length === 0 ? (
            <div className="rounded-lg border bg-white py-16 text-center text-sm text-muted-foreground">
              No audit history for this record.
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border bg-white">
              {recordEvents.map(renderEventRow)}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Separator />
      <p className="pb-4 text-[11px] text-muted-foreground">
        Audit records are append-only and hash-chained. Business data changes are captured
        by database triggers; sign-in and sign-out are recorded by the application.
      </p>
    </div>
  );
}
