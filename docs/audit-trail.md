# Audit Trail

Append-only, hash-chained record of business data changes plus sign-in / sign-out.

- **Business writes** are captured by Postgres triggers. No page or component is modified.
- **Sign-in / sign-out** are the only app-code hook (`src/lib/audit/log-access.ts`).
- **Reports** are out of scope here; this is capture + the `/activity` history viewer.

## Objects

| Object | Purpose |
|---|---|
| `audit_events` | One row per change (who, what, on what, summary, hashes). |
| `audit_event_changes` | One row per changed field (`before_value` / `after_value`). |
| `audit_entity_registry` | Coverage config: enabled tables, labels, ignored/derived/sensitive columns, soft-delete mapping. |
| `audit_daily_rollup` | Materialized view for the viewer header. |
| `audit_append_event(...)` | Single writer used by triggers and auth events. Computes the hash chain. |
| `audit_log_change()` | Trigger function. Swallows its own errors so a failed audit never breaks a write. |
| `audit_log_access(...)` | RPC for login / logout / failed login. |
| `audit_verify_chain()` | Recomputes the chain and returns the first broken event. |
| `audit_enable_table(...)` / `audit_disable_table(...)` / `audit_disable_all()` | Coverage control. |
| `audit_prune(before)` | Deletes events older than the cutoff (cascades to changes). |

## Apply

```bash
supabase db push
```

Two migrations make up this feature, in order:

1. `20261214120000_audit_trail.sql` — tables, triggers, hash chain, registry.
2. `20261214130000_audit_summary_text.sql` — replaces `audit_log_change()` so
   future summaries describe complex values instead of dumping JSON.

If the first migration is already applied, run only the second. Both are safe to
re-run.

The first migration enables coverage for a curated list of tables and skips any
table that does not exist in the target database, so it is safe across
environments with schema drift.

## Scope

`audit_entity_registry.in_scope` controls which tables are visible in the
activity viewer and readable through RLS. The following shared / other-system
tables are excluded from scope completely (triggers dropped, hidden from
`/activity`, existing events retained only for hash-chain integrity):

- `client_quotes`, `invoices`, `payments`, `stock_payments`, `vehicles`
- `cost_centers`, `technicians`, `inventory_categories`

Maysene equivalents remain covered (`vehiclesc`, `technicians_maysene`,
`categories`, `breakdown_cost_centers`).

## Enable / disable a table

```sql
-- enable
select audit_enable_table(
  p_table      => 'trips',
  p_module     => 'fleet',
  p_label      => 'Trip',
  p_pk         => 'id',
  p_label_columns => '{trip_id,origin,destination}',
  p_href       => '/load-plan',
  p_ignored    => '{updated_at,route_points}'
);

-- disable one
select audit_disable_table('trips');

-- kill switch
select audit_disable_all();
```

Enabling adds an `audit_trg` trigger to that table. Disabling drops it. No
business table is altered.

## Verify integrity

```sql
select * from audit_verify_chain(10000);
```

An empty result means the chain is intact. Any row identifies the first event
whose `prev_hash` or `row_hash` no longer matches.

## Retention

```sql
-- keep 24 months (default)
select audit_prune();

-- custom cutoff
select audit_prune(now() - interval '12 months');
```

Both `audit_events` and its change rows are removed for events older than the
cutoff.

## Rollup

```sql
select refresh_audit_rollup();
```

Schedule this (Supabase Cron / pg_cron) every 5–15 minutes if the header cards
need to stay fresh.

## Auth events

`login` and `logout` are written by `src/lib/action/auth.tsx` and
`src/lib/action/logout.tsx` through `logAccessEvent()`, scheduled with Next's
`after()` so auth latency is unchanged. `login_failed` is recorded too.

They appear under **Module = Auth** in `/activity` and have no field diff.

## Display rules

The `/activity` viewer never renders JSON, arrays or code.

- Every value is text, a date, Yes/No, money, a link, a definition list, or a
  list of cards.
- Nested objects become subheaders and label/value rows.
- Arrays of objects become cards with a title derived from `name`,
  `registration_no`, `trip_id`, etc.
- Internal `id` / `uuid` values and `*_uuid` keys are hidden. `*_id` values are
  shown as text because they represent real relationship changes.
- Lists over 3 items, objects over 6 fields, and long text collapse with a
  "Show all" / "Show more" toggle.
- The collapsed summary is rebuilt when the stored summary contains JSON,
  identifiers, or concatenated field names.
- Raw record/event references live in a collapsed **Technical details** block.


## Coverage checker

```bash
node scripts/audit-coverage.mjs
node scripts/audit-coverage.mjs --strict
```

Compares tables the app writes to (detected from `supabase.from(...)` followed
by insert/update/upsert/delete) against the registry. Use it after adding new
features.

## Intentionally not audited

- **Derived / history tables** — `job_status_history`, `workshop_job_status_history`,
  `job_card_workflow_history`, `inventory_logs`, `stock_take_log`, `user_activities`.
  They are produced by the same writes and would double-count.
- **Telemetry / external data** — `live_vehicle_data`, `eps_*`, `monthly_*`,
  `vehicles_ip`, `schedule`.
- **Non-sidebar API surfaces** — the `job_cards` ecosystem (`job_cards`,
  `job_card`, `job_card_items`, `job_card_approvals`, `vehicle_invoices`).
  Add them with `audit_enable_table(...)` if those routes become user-facing.
- **Notifications** — `notifications.read` toggles are low-value noise.
- **Naming drift that may be a view or may not exist** — `companies`,
  `cost_centres`, `once_off_parts`, `part_orders`, `quotations`, `client`,
  `vehicles`, `assignements`. The seed includes them where they might be real
  tables; `audit_enable_table` skips non-table relations automatically.
- `workshop_drivers` uses `drivers_maysene` for writes and `drivers_maysenee`
  for reads/updates; both are registered separately where they exist.

Run the coverage checker after every feature branch. A table appearing under
"WRITTEN BUT NOT AUDITED" is either a deliberate exclusion above or a gap.


## Known issues to fix before trusting some tables

| Issue | Location | Effect |
|---|---|---|
| Render-time write | `src/app/(protected)/workshop/inventory/page.jsx:861` | Opening the page emits phantom `workshop_job.total_parts_cost` updates. |
| Driver table typo | `src/app/(protected)/workshop/drivers/page.tsx:268` | Updates target `drivers_maysenee`; they fail silently and never appear in the trail. |
| Unfiltered delete | `src/app/(protected)/workshop/jobWorkShop/page.tsx:767` | Dead code today, but one wiring away from deleting all `workshop_job` rows. |

## Guarantees

- Audit triggers are `AFTER`, `SECURITY DEFINER`, pinned `search_path`, and
  wrap the write in `EXCEPTION WHEN OTHERS`. A failed audit is logged as a
  warning; the business write still commits.
- Audit tables are append-only for clients: `SELECT` only, gated by
  `audit_can_read()`; `INSERT/UPDATE/DELETE` are revoked.
- `updated_at`-only writes are skipped, so touch updates don't create noise.
