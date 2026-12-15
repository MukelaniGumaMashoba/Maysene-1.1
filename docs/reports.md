# Reports

Route: `/reports-section` (sidebar **Reports**).

Access: `admin`, `fleet manager`, `fleet_manager`, `office`, `fc`.

All four reports share one UI date range. The range filters `trips.created_at`
by Africa/Johannesburg calendar date and applies to every chart, table and
export.

## Reports

1. **Load Overview** — Issued, Accepted, Completed, Outstanding.
   - Accepted = has an `accepted` status event.
   - Completed = has a `completed`, `delivered`, `offloading` or
     `end-trip-after-offloading` status event.
   - Outstanding = neither accepted nor completed.
   - Accepted and completed can overlap; counts are independent. The stacked
     trend chart uses Completed / Accepted only / Outstanding as a partition.
2. **Turnaround & Delays** — `trips.status` breakdown, planned vs actual times,
   turnaround, delay status. Delayed = actual completion after planned end.
   The daily trend chart uses weighted trailing 7-day rolling averages
   (turnaround hours ÷ completed loads, delay hours ÷ planned loads) so single
   outlier loads do not spike one day; week/month views show weighted averages
   per bucket. The chart CSV includes counts plus raw and rolling averages.
3. **Activity by Driver, Fleet & Customer** — grouped summaries. A load with
   multiple drivers counts for each driver.
4. **Load Plan Summary** — exact `/load-plan` Summary columns for all loads in
   range, plus a grouped view by driver, fleet (vehicle) and customer.

## Migrations

Run in order after the existing migrations:

```
20261215100000_trip_status_events.sql
20261215101000_trip_report_summary.sql
20261215102000_trip_report_schedule.sql
20261216110000_report_performance_accuracy.sql
```

`20261216110000` adds higher-precision summary columns, dirty-date freshness
refresh, the single-call `report_trip_dashboard` RPC, deterministic report
ordering, faster audit-change classification, and the shared mileage cache.

- `trip_status_events` is a normalized, indexed version of
  `trips.status_history` (JSON-text array), maintained by a trigger and
  backfilled once.
- `report_trip_daily_summary` stores one row per day × dimension × key.
  `report_trip_monthly_summary` is a view over it.
- `20261215101000` backfills historical summary rows up to yesterday.
- `20261215102000` schedules a nightly `refresh_trip_report_daily()` at
  00:05 SAST (22:05 UTC) via pg_cron. If pg_cron is not enabled, the migration
  raises a notice; enable pg_cron in the Supabase dashboard and re-run it, or
  schedule:
  ```sql
  select public.refresh_trip_report_daily();
  ```

## Performance & freshness

- **UI**: each of Overview, Turnaround, Activity and Summary calls
  `report_trip_dashboard` once. It refreshes dirty historical dates, reads the
  summary table and computes today live once for all requested dimensions.
- **Freshness**: triggers mark the created SAST date of past-dated trips whose
  report-relevant fields change; the next report request refreshes only those
  dates, so historical UI figures match raw data immediately.
- **Deterministic ordering**: `report_trip_base` and daily summary rows are
  ordered so paginated exports never miss or duplicate rows.
- **Load Plan Summary**: metadata (`/summary`) and exact detail page
  (`/summary/detail`) are separate APIs; page changes only refetch detail.
- **Mileage cache**: `report_mileage_cache` stores readings by
  `(registration, reading timestamp)` with shorter TTLs for recent/missing
  readings. Used by both the exact summary detail page and exports.
- **Client cache**: `useReportFetch` deduplicates in-flight requests and keeps
  a short-lived (15s) in-memory cache per URL; the Refresh button clears it.
- **User activity**: fetches Supabase Auth users with paginated `listUsers`
  instead of one call per user.

## Actual KM

Trips created from Load Plan usually have no stored `total_distance` /
odometer fields, so report Actual KM originally showed 0. Activity, Overview
and Load Plan Summary reports/exports now calculate actual KM per vehicle from
the mileage feed over the selected report range:

- opening reading at `from` 00:00:00 SAST
- closing reading at `to` 23:59:59 SAST
- vehicle actual KM = closing − opening

Vehicle period mileage is allocated across its trips in range weighted by
estimated KM (or equally when no estimates exist). Trips that already have a
stored actual distance keep it, and the vehicle total is reduced by that
amount so mileage is not double counted. Readings use the shared mileage cache
(`report_mileage_cache`), and missing/negative readings leave existing values
unchanged. The exact `Trip Summary` sheet keeps its per-trip mileage lookup.

## History vs today vs exports

- **UI**: `get_trip_report_daily(p_from, p_to, p_dimension)` returns summary
  rows for dates before today and computes today live from `trips` +
  `trip_status_events`.
- **Exports**: always query raw data (`report_trip_base` / `trips`), never the
  summary table.
- **Nightly refresh**: `refresh_trip_report_daily()` rebuilds up to yesterday.
  Manual range:
  ```sql
  select public.refresh_trip_report_daily('2026-12-01', '2026-12-31');
  ```

## Server API

Route handlers under `/api/reports/trips`:

| Endpoint | Purpose |
|---|---|
| `GET /overview?from=&to=` | Report 1 |
| `GET /turnaround?from=&to=` | Report 2 |
| `GET /activity?from=&to=&groupBy=driver\|fleet\|customer` | Report 3 |
| `GET /summary?from=&to=&groupBy=` | Report 4 metadata |
| `GET /summary/detail?from=&to=&page=&pageSize=` | Report 4 exact table page |
| `GET /export?report=overview\|turnaround\|activity\|summary&from=&to=&groupBy=` | `.xlsx` download |

Auth is checked with the user session (`requireReportUser`); report queries use
the service role after that check.

## Excel exports (`write-excel-file`)

- Node runtime, `write-excel-file/node`, returned as a binary response.
- Multi-sheet workbooks with frozen header rows, AutoFilter ranges, column
  widths and date formatting.
- Turnaround `Loads` sheet: **Delayed** cells are brown (`#92400E`, white
  text), **On time** cells are green (`#166534`, white text), and
  No plan / In progress get neutral / amber fills.
- Report 3 and Report 4 exports also include a `Trip Summary` sheet with the
  exact `/load-plan` columns for every load in range.
- Opening / Closing / Actual KM in that sheet come from the existing mileage
  service (`NEXT_PUBLIC_ROUTING`), in parallel with a bounded time budget. If
  the service is unavailable those cells stay blank, matching the existing
  single-load report.

## Indexes added

- `trip_status_events (event_at)`, `(status, event_at)`, `(trip_pk, event_at desc)`
- `trips (created_at)` and expression index on
  `report_created_date(created_at)`
- `report_trip_daily_summary` PK `(summary_date, dimension, dimension_key)` and
  index `(dimension, dimension_key, summary_date)`

## Roles

The sidebar item is shown for `fleet manager`, `fleet_manager`, `office`,
`admin`, `fc`. The API enforces the same list against `users.role`.

## Load Changes tab (audit trail)

One additional tab on `/reports-section`: **Load Changes**, with a **Change type**
filter (All changes / Cancellations / Reassignments / Amendments). It reads
`audit_events` + `audit_event_changes` for `entity_table = 'trips'` (updates and
deletes), filtered on the audit change date (`occurred_at`,
Africa/Johannesburg).

- Migration: `20261216100000_audit_trip_changes_report.sql`
  - updates the trips audit registry: captures `clientdetails` /
    `client_details` / `clientDetails`, cost centre and cost fields; ignores
    telemetry/system columns
  - adds `audit_trip_field_map` (physical column → logical field label)
  - adds `report_trip_changes(...)` RPC and supporting indexes
- Classification precedence: Cancellation (status → cancelled/canceled/rejected/
  stopped, or hard delete) → Reassignment (assignment fields changed) →
  Amendment (any other business field changed).
- Historical `clientdetails` / `client_details` / `costcentre` changes before
  this migration were ignored by the audit trigger and cannot be backfilled.
- Summary text is generated from the actual before/after field changes using
  the audit text formatter — raw JSON/arrays are never shown in the UI or Excel.
- API: `GET /api/reports/trips/changes?category=all|cancellations|reassignments|amendments&from=&to=&actor=&field=&search=&page=&pageSize=`
- Export: existing `/api/reports/trips/export` accepts `report=changes` (with
  `category`) and writes Summary, Events, **Changed Data** (field-level actual
  before/after), By User and By Field sheets. Existing report exports are
  unchanged.
- UI: `LoadChangeReport` with KPIs, trend/user/field charts (per-chart CSV) and
  a paginated change log with expandable before/after diffs.

## User Activity tab & Excel exports

One additional tab on `/reports-section`: **User Activity** (system utilisation
and user activity across drivers and office personnel). Uses the existing
`users` table plus Supabase Auth `last_sign_in_at` — no migration required.

- Classification (Africa/Johannesburg calendar dates):
  - **Logged in today** — last sign-in is today
  - **Active** — last sign-in was 1 to 7 days ago
  - **Inactive (> 7 days)** — last sign-in was more than 7 days ago
  - **Never** — no `last_sign_in_at`
- Default sort: **last login latest first**, users who never logged in last
  (email tie-break).
- Filters (shared filter rail, date range hidden): search, role, last login.
- UI (`UserActivityReport`): KPIs (total, logged in today, active last 7 days,
  never logged in), users by role bar chart, login activity donut, a
  **Logged in today** list, and a paginated user table with status badges.
- API: `GET /api/reports/users/activity` — returns sorted users, roles, today
  (SAST) and summary. Auth: `requireReportUser` roles.
- Excel export: `GET /api/users/export?search=&role=&status=` — also used by
  the **Export Excel** button on `/userManagement` and by the Reports top rail
  when the User Activity tab is active (current filters applied).
  Workbook sheets:
  1. **Users** — Email, Role, Company, Created, Last Login, Status; sorted
     latest first with Never last; Last Login is a real date cell; rows are
     coloured bright green (today `#7CEB8F`), lime green (active `#C6F68D`),
     yellow (inactive `#FFE45E`) and pink/red (never `#FFA3A3`); dark-blue
     header `#1F4E78` with white bold text; frozen header + AutoFilter.
  2. **Logged In Today** — users whose last sign-in was today (same columns
     and colours).
  3. **By Role** — Role, Total, Logged in today, Active last 7 days,
     Inactive (> 7 days), Never logged in, plus a totals row.
  4. **Summary** — report metadata, totals, drivers vs office/other, logged in
     today, active, inactive, never and applied filters.

