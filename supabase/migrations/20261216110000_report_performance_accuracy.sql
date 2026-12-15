-- ============================================================================
-- Report performance, freshness and accuracy pass
-- ----------------------------------------------------------------------------
-- * Higher-precision summary columns so UI totals match raw exports.
-- * Dirty-date tracking so historical summary rows refresh when a past-dated
--   trip changes (instead of waiting for the nightly refresh).
-- * Single-call report_trip_dashboard() RPC returning daily rows for multiple
--   dimensions, computing today live once and refreshing dirty dates in range.
-- * Deterministic ordering on report_trip_base / get_trip_report_daily.
-- * Optimised report_trip_changes() classification (one pass over changes).
-- * Shared mileage cache table + RPC for fast UI detail pages and exports.
-- ============================================================================

-- 1. Summary precision + indexes --------------------------------------------

drop view if exists public.report_trip_monthly_summary;

alter table public.report_trip_daily_summary
  alter column estimated_km type numeric(18, 4),
  alter column actual_km type numeric(18, 4),
  alter column actual_hours type numeric(18, 4),
  alter column delay_hours type numeric(18, 4),
  alter column turnaround_hours type numeric(18, 4);

create or replace view public.report_trip_monthly_summary
with (security_invoker = true) as
select
  date_trunc('month', summary_date)::date as summary_month,
  dimension,
  dimension_key,
  sum(issued_count)::bigint as issued_count,
  sum(accepted_count)::bigint as accepted_count,
  sum(accepted_only_count)::bigint as accepted_only_count,
  sum(completed_count)::bigint as completed_count,
  sum(outstanding_count)::bigint as outstanding_count,
  sum(delayed_count)::bigint as delayed_count,
  sum(on_time_count)::bigint as on_time_count,
  sum(no_plan_count)::bigint as no_plan_count,
  sum(in_progress_count)::bigint as in_progress_count,
  sum(estimated_km) as estimated_km,
  sum(actual_km) as actual_km,
  sum(actual_hours) as actual_hours,
  sum(delay_hours) as delay_hours,
  sum(turnaround_hours) as turnaround_hours
from public.report_trip_daily_summary
group by 1, 2, 3;

revoke all on public.report_trip_monthly_summary from anon, authenticated;
grant select on public.report_trip_monthly_summary to service_role;

create index if not exists report_trip_daily_summary_dim_date_idx
  on public.report_trip_daily_summary (dimension, summary_date);

-- 2. Dependency functions with deterministic ordering / precision -----------

create or replace function public.report_trip_base(p_from date, p_to date)
returns table (
  trip_pk            bigint,
  created_date       date,
  trip_id            text,
  trip_status        text,
  cargo              text,
  origin             text,
  destination        text,
  customer           text,
  fleet              text,
  drivers            text[],
  driver_names       text,
  estimated_distance numeric,
  actual_distance    numeric,
  has_accepted       boolean,
  has_completed      boolean,
  accepted_at        timestamptz,
  completed_at       timestamptz,
  planned_start_at   timestamptz,
  planned_end_at     timestamptz,
  actual_start_at    timestamptz,
  actual_end_at      timestamptz,
  delay_hours        numeric,
  turnaround_hours   numeric,
  actual_hours       numeric,
  delay_status       text,
  category           text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with src as (
    select
      t.id,
      public.report_created_date(t.created_at) as created_date,
      t.trip_id,
      lower(btrim(coalesce(t.status, ''))) as trip_status,
      t.cargo,
      t.origin,
      t.destination,
      coalesce(
        nullif(btrim(coalesce(t.clientdetails ->> 'name', '')), ''),
        nullif(btrim(coalesce(t."clientDetails" ->> 'name', '')), ''),
        nullif(btrim(coalesce(t.client_details ->> 'name', '')), ''),
        nullif(btrim(coalesce(public.try_jsonb(t.selectedclient) ->> 'name', t.selectedclient, '')), ''),
        nullif(btrim(coalesce(public.try_jsonb(t."selectedClient") ->> 'name', t."selectedClient", '')), ''),
        nullif(btrim(coalesce(t.selected_client, '')), ''),
        'Unassigned'
      ) as customer,
      coalesce(
        nullif(btrim(coalesce(
          case
            when jsonb_typeof(t.vehicleassignments) = 'array' and jsonb_array_length(t.vehicleassignments) > 0
              then t.vehicleassignments -> 0
            when jsonb_typeof(t."vehicleAssignments") = 'array' and jsonb_array_length(t."vehicleAssignments") > 0
              then t."vehicleAssignments" -> 0
            else null
          end -> 'vehicle' ->> 'name', '')), ''),
        nullif(btrim(coalesce(t.vehicle, '')), ''),
        nullif(btrim(coalesce(t.vehicles -> 0 ->> 'name', '')), ''),
        nullif(btrim(coalesce(t.vehicles -> 0 ->> 'registration_number', '')), ''),
        'Unassigned'
      ) as fleet,
      case
        when jsonb_typeof(t.vehicleassignments) = 'array' and jsonb_array_length(t.vehicleassignments) > 0
          then t.vehicleassignments -> 0
        when jsonb_typeof(t."vehicleAssignments") = 'array' and jsonb_array_length(t."vehicleAssignments") > 0
          then t."vehicleAssignments" -> 0
        else null
      end as assignment,
      coalesce(t.estimated_distance, public.try_numeric(t.distance), 0) as estimated_distance,
      coalesce(
        t.total_distance,
        case when t.start_mileage is not null and t.end_mileage is not null
             then t.end_mileage - t.start_mileage else null end,
        0
      ) as actual_distance,
      t.driver as raw_driver,
      t.accepted_at,
      t.actual_start_time,
      t.actual_end_time,
      t.startdate,
      t."startDate" as start_date_ts,
      t.enddate,
      t."endDate" as end_date_ts,
      t.end_date,
      t.created_at
    from public.trips t
    where public.report_created_date(t.created_at) between p_from and p_to
  ),
  joined as (
    select
      s.*,
      drv.names as driver_array,
      coalesce(ev.has_accepted, false) as has_accepted,
      coalesce(ev.has_completed, false) as has_completed,
      ev.accepted_event_at,
      ev.completed_event_at,
      coalesce(
        s.start_date_ts,
        (s.startdate::timestamp at time zone 'Africa/Johannesburg'),
        (s.created_at at time zone 'UTC')
      ) as planned_start_at,
      coalesce(
        s.end_date_ts,
        case
          when s.enddate is not null and length(btrim(s.enddate)) = 10
            then ((public.try_date(s.enddate) + 1)::timestamp at time zone 'Africa/Johannesburg') - interval '1 second'
          else public.try_timestamptz(s.enddate)
        end,
        case
          when s.end_date is not null
            then ((s.end_date + 1)::timestamp at time zone 'Africa/Johannesburg') - interval '1 second'
          else null
        end
      ) as planned_end_at,
      coalesce(ev.accepted_event_at, s.accepted_at) as accepted_at_full,
      coalesce(ev.completed_event_at, s.actual_end_time) as completed_at_full
    from src s
    left join lateral (
      select coalesce(
        array_agg(distinct coalesce(
          nullif(btrim(d ->> 'name'), ''),
          nullif(btrim(concat_ws(' ', d ->> 'first_name', d ->> 'surname')), '')
        )) filter (
          where coalesce(
            nullif(btrim(d ->> 'name'), ''),
            nullif(btrim(concat_ws(' ', d ->> 'first_name', d ->> 'surname')), '')
          ) is not null
        ),
        '{}'::text[]
      ) as names
      from jsonb_array_elements(
        case
          when jsonb_typeof(s.assignment -> 'drivers') = 'array' then s.assignment -> 'drivers'
          else '[]'::jsonb
        end
      ) d
    ) drv on true
    left join lateral (
      select
        coalesce(bool_or(e.status = 'accepted'), false) as has_accepted,
        coalesce(bool_or(e.status in (
          'completed', 'delivered', 'offloading', 'end-trip-after-offloading'
        )), false) as has_completed,
        min(e.event_at) filter (where e.status = 'accepted') as accepted_event_at,
        max(e.event_at) filter (where e.status in (
          'completed', 'delivered', 'offloading', 'end-trip-after-offloading'
        )) as completed_event_at
      from public.trip_status_events e
      where e.trip_pk = s.id
    ) ev on true
  ),
  normalized as (
    select
      j.*,
      case
        when cardinality(j.driver_array) > 0 then j.driver_array
        when nullif(btrim(coalesce(j.raw_driver, '')), '') is not null then array[btrim(j.raw_driver)]
        else '{}'::text[]
      end as drivers_final,
      coalesce(j.actual_start_time, j.accepted_at_full, j.planned_start_at) as actual_start_full
    from joined j
  )
  select
    n.id as trip_pk,
    n.created_date,
    n.trip_id,
    n.trip_status,
    n.cargo,
    n.origin,
    n.destination,
    n.customer,
    n.fleet,
    n.drivers_final as drivers,
    array_to_string(n.drivers_final, ', ') as driver_names,
    n.estimated_distance,
    n.actual_distance,
    n.has_accepted,
    n.has_completed,
    n.accepted_at_full as accepted_at,
    n.completed_at_full as completed_at,
    n.planned_start_at,
    n.planned_end_at,
    n.actual_start_full as actual_start_at,
    n.completed_at_full as actual_end_at,
    case
      when n.completed_at_full is not null and n.planned_end_at is not null
        then (extract(epoch from (n.completed_at_full - n.planned_end_at)) / 3600.0)::numeric
      else null
    end as delay_hours,
    case
      when n.completed_at_full is not null and n.accepted_at_full is not null
        then (extract(epoch from (n.completed_at_full - n.accepted_at_full)) / 3600.0)::numeric
      else null
    end as turnaround_hours,
    case
      when n.completed_at_full is not null and n.actual_start_full is not null
        then (extract(epoch from (n.completed_at_full - n.actual_start_full)) / 3600.0)::numeric
      else null
    end as actual_hours,
    case
      when n.completed_at_full is null then 'in_progress'
      when n.planned_end_at is null then 'no_plan'
      when n.completed_at_full > n.planned_end_at then 'delayed'
      else 'on_time'
    end as delay_status,
    case
      when n.has_completed then 'completed'
      when n.has_accepted then 'accepted'
      else 'outstanding'
    end as category
  from normalized n
  order by created_date, trip_pk;
$$;

create or replace function public.compute_trip_report_daily(p_from date, p_to date)
returns table (
  summary_date        date,
  dimension           text,
  dimension_key       text,
  issued_count        integer,
  accepted_count      integer,
  accepted_only_count integer,
  completed_count     integer,
  outstanding_count   integer,
  delayed_count       integer,
  on_time_count       integer,
  no_plan_count       integer,
  in_progress_count   integer,
  estimated_km        numeric,
  actual_km           numeric,
  actual_hours        numeric,
  delay_hours         numeric,
  turnaround_hours    numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with base as (
    select * from public.report_trip_base(p_from, p_to)
  ),
  expanded as (
    select b.*, 'total'::text as dimension, ''::text as dimension_key
      from base b
    union all
    select b.*, 'driver'::text, d.driver_name
      from base b
      cross join lateral unnest(
        case
          when coalesce(array_length(b.drivers, 1), 0) > 0 then b.drivers
          else array['Unassigned']
        end
      ) as d(driver_name)
    union all
    select b.*, 'fleet'::text, coalesce(nullif(b.fleet, ''), 'Unassigned')
      from base b
    union all
    select b.*, 'customer'::text, coalesce(nullif(b.customer, ''), 'Unassigned')
      from base b
    union all
    select b.*, 'status'::text, coalesce(nullif(b.trip_status, ''), 'unknown')
      from base b
  )
  select
    e.created_date as summary_date,
    e.dimension,
    e.dimension_key,
    count(*)::integer as issued_count,
    count(*) filter (where e.has_accepted)::integer as accepted_count,
    count(*) filter (where e.has_accepted and not e.has_completed)::integer as accepted_only_count,
    count(*) filter (where e.has_completed)::integer as completed_count,
    count(*) filter (where not e.has_accepted and not e.has_completed)::integer as outstanding_count,
    count(*) filter (where e.delay_status = 'delayed')::integer as delayed_count,
    count(*) filter (where e.delay_status = 'on_time')::integer as on_time_count,
    count(*) filter (where e.delay_status = 'no_plan')::integer as no_plan_count,
    count(*) filter (where e.delay_status = 'in_progress')::integer as in_progress_count,
    coalesce(sum(e.estimated_distance), 0)::numeric(18, 4) as estimated_km,
    coalesce(sum(e.actual_distance), 0)::numeric(18, 4) as actual_km,
    coalesce(sum(e.actual_hours), 0)::numeric(18, 4) as actual_hours,
    coalesce(sum(greatest(coalesce(e.delay_hours, 0), 0)), 0)::numeric(18, 4) as delay_hours,
    coalesce(sum(e.turnaround_hours), 0)::numeric(18, 4) as turnaround_hours
  from expanded e
  group by e.created_date, e.dimension, e.dimension_key;
$$;

create or replace function public.get_trip_report_daily(
  p_from date,
  p_to date,
  p_dimension text default 'total'
)
returns table (
  summary_date        date,
  dimension           text,
  dimension_key       text,
  issued_count        integer,
  accepted_count      integer,
  accepted_only_count integer,
  completed_count     integer,
  outstanding_count   integer,
  delayed_count       integer,
  on_time_count       integer,
  no_plan_count       integer,
  in_progress_count   integer,
  estimated_km        numeric,
  actual_km           numeric,
  actual_hours        numeric,
  delay_hours         numeric,
  turnaround_hours    numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with hist as (
    select
      s.summary_date, s.dimension, s.dimension_key,
      s.issued_count, s.accepted_count, s.accepted_only_count, s.completed_count, s.outstanding_count,
      s.delayed_count, s.on_time_count, s.no_plan_count, s.in_progress_count,
      s.estimated_km, s.actual_km, s.actual_hours, s.delay_hours, s.turnaround_hours
    from public.report_trip_daily_summary s
    where s.dimension = p_dimension
      and s.summary_date between p_from and least(p_to, public.report_today() - 1)
  ),
  live as (
    select c.*
    from public.compute_trip_report_daily(
      greatest(p_from, public.report_today()),
      p_to
    ) c
    where c.dimension = p_dimension
      and p_to >= public.report_today()
      and greatest(p_from, public.report_today()) <= p_to
  )
  select *
  from (
    select * from hist
    union all
    select * from live
  ) combined
  order by summary_date, dimension, dimension_key;
$$;

-- 3. Dirty-date tracking + refresh ------------------------------------------

create table if not exists public.report_trip_dirty_dates (
  summary_date date primary key,
  marked_at    timestamptz not null default now()
);

alter table public.report_trip_dirty_dates enable row level security;
revoke all on public.report_trip_dirty_dates from anon, authenticated;
grant select, insert, update, delete on public.report_trip_dirty_dates to service_role;

create or replace function public.trg_trips_mark_report_dirty()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := public.report_today();
  v_date  date;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_date := public.report_created_date(old.created_at);
    if v_date is not null and v_date < v_today then
      insert into public.report_trip_dirty_dates (summary_date)
      values (v_date)
      on conflict (summary_date) do update set marked_at = now();
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    v_date := public.report_created_date(new.created_at);
    if v_date is not null and v_date < v_today then
      insert into public.report_trip_dirty_dates (summary_date)
      values (v_date)
      on conflict (summary_date) do update set marked_at = now();
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trips_report_dirty_insert_delete on public.trips;
create trigger trips_report_dirty_insert_delete
  after insert or delete on public.trips
  for each row execute function public.trg_trips_mark_report_dirty();

drop trigger if exists trips_report_dirty_update on public.trips;
create trigger trips_report_dirty_update
  after update of
    created_at, trip_id, status, status_history, accepted_at,
    actual_start_time, actual_end_time, startdate, "startDate",
    enddate, "endDate", end_date, origin, destination, cargo,
    clientdetails, "clientDetails", client_details,
    selectedclient, "selectedClient", selected_client,
    vehicleassignments, "vehicleAssignments", vehicle, vehicles, driver,
    estimated_distance, distance, total_distance,
    start_mileage, end_mileage
  on public.trips
  for each row execute function public.trg_trips_mark_report_dirty();

create or replace function public.refresh_trip_report_dirty(
  p_from date,
  p_to date
)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := public.report_today();
  v_to    date := least(p_to, v_today - 1);
  v_date  date;
  v_rows  integer;
  v_total integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('report_trip_dirty_refresh'));

  -- Dates from today onwards are always computed live, never stored.
  delete from public.report_trip_dirty_dates where summary_date >= v_today;

  if p_from is null or p_to is null or p_from > v_to then
    return 0;
  end if;

  for v_date in
    select summary_date
    from public.report_trip_dirty_dates
    where summary_date between p_from and v_to
    order by summary_date
    for update
  loop
    delete from public.report_trip_daily_summary
    where summary_date = v_date;

    insert into public.report_trip_daily_summary (
      summary_date, dimension, dimension_key,
      issued_count, accepted_count, accepted_only_count, completed_count, outstanding_count,
      delayed_count, on_time_count, no_plan_count, in_progress_count,
      estimated_km, actual_km, actual_hours, delay_hours, turnaround_hours, updated_at
    )
    select
      summary_date, dimension, dimension_key,
      issued_count, accepted_count, accepted_only_count, completed_count, outstanding_count,
      delayed_count, on_time_count, no_plan_count, in_progress_count,
      estimated_km, actual_km, actual_hours, delay_hours, turnaround_hours, now()
    from public.compute_trip_report_daily(v_date, v_date);

    get diagnostics v_rows = row_count;
    v_total := v_total + v_rows;

    delete from public.report_trip_dirty_dates where summary_date = v_date;
  end loop;

  return v_total;
end;
$$;

-- 4. Single-call dashboard RPC ----------------------------------------------

create or replace function public.report_trip_dashboard(
  p_from date,
  p_to date,
  p_dimensions text[] default array['total']::text[]
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := public.report_today();
  v_dims  text[];
  v_rows  jsonb;
begin
  select array_agg(distinct d order by d)
    into v_dims
  from unnest(coalesce(p_dimensions, array['total']::text[])) as d
  where d in ('total', 'driver', 'fleet', 'customer', 'status');

  if v_dims is null or cardinality(v_dims) = 0 then
    v_dims := array['total'];
  end if;

  if p_from is null or p_to is null or p_from > p_to then
    return jsonb_build_object('today', v_today, 'rows', '[]'::jsonb);
  end if;

  perform public.refresh_trip_report_dirty(p_from, p_to);

  with combined as (
    select
      s.summary_date, s.dimension, s.dimension_key,
      s.issued_count, s.accepted_count, s.accepted_only_count, s.completed_count,
      s.outstanding_count, s.delayed_count, s.on_time_count, s.no_plan_count,
      s.in_progress_count, s.estimated_km, s.actual_km, s.actual_hours,
      s.delay_hours, s.turnaround_hours
    from public.report_trip_daily_summary s
    where s.dimension = any(v_dims)
      and s.summary_date between p_from and least(p_to, v_today - 1)

    union all

    select
      c.summary_date, c.dimension, c.dimension_key,
      c.issued_count, c.accepted_count, c.accepted_only_count, c.completed_count,
      c.outstanding_count, c.delayed_count, c.on_time_count, c.no_plan_count,
      c.in_progress_count, c.estimated_km, c.actual_km, c.actual_hours,
      c.delay_hours, c.turnaround_hours
    from public.compute_trip_report_daily(greatest(p_from, v_today), p_to) c
    where c.dimension = any(v_dims)
      and p_to >= v_today
      and greatest(p_from, v_today) <= p_to
  )
  select coalesce(
    jsonb_agg(
      to_jsonb(combined)
      order by combined.summary_date, combined.dimension, combined.dimension_key
    ),
    '[]'::jsonb
  )
    into v_rows
  from combined;

  return jsonb_build_object('today', v_today, 'rows', v_rows);
end;
$$;

-- 5. Optimised audit changes report -----------------------------------------

create or replace function public.report_trip_changes(
  p_from date,
  p_to date,
  p_category text,
  p_actor_search text default null,
  p_field text default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0,
  p_all boolean default false
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
with params as (
  select
    (p_from::timestamp at time zone 'Africa/Johannesburg') as v_start,
    ((p_to + 1)::timestamp at time zone 'Africa/Johannesburg') as v_end,
    nullif(btrim(coalesce(p_actor_search, '')), '') as v_actor,
    nullif(btrim(coalesce(p_field, '')), '') as v_field,
    nullif(btrim(coalesce(p_search, '')), '') as v_search,
    greatest(1, least(coalesce(p_limit, 50), 500)) as v_limit,
    greatest(0, coalesce(p_offset, 0)) as v_offset,
    coalesce(p_all, false) as v_all
),
base_events as (
  select
    e.id,
    e.occurred_at,
    e.action,
    e.actor_id,
    e.actor_name,
    e.actor_email,
    e.actor_role,
    e.entity_pk,
    e.entity_label,
    e.summary,
    e.source,
    coalesce(
      t.trip_id,
      nullif(split_part(coalesce(e.entity_label, ''), ' · ', 1), ''),
      e.entity_pk
    ) as load_ref,
    t.trip_id as current_trip_id
  from public.audit_events e
  cross join params pr
  left join public.trips t
    on t.id = public.try_bigint(e.entity_pk)
  where e.entity_table = 'trips'
    and e.action in ('update', 'delete')
    and e.occurred_at >= pr.v_start
    and e.occurred_at < pr.v_end
    and (
      pr.v_actor is null
      or coalesce(e.actor_name, '') ilike '%' || pr.v_actor || '%'
      or coalesce(e.actor_email, '') ilike '%' || pr.v_actor || '%'
    )
    and (
      pr.v_search is null
      or coalesce(t.trip_id, '') ilike '%' || pr.v_search || '%'
      or coalesce(e.entity_label, '') ilike '%' || pr.v_search || '%'
      or coalesce(e.entity_pk, '') ilike '%' || pr.v_search || '%'
    )
    and (
      pr.v_field is null
      or exists (
        select 1
        from public.audit_event_changes c
        join public.audit_trip_field_map m on m.field_name = c.field_name
        where c.event_id = e.id
          and m.is_business
          and m.logical_key = pr.v_field
          and public.audit_change_is_meaningful(c.before_value, c.after_value)
      )
    )
),
event_flags as (
  select
    b.id,
    coalesce(bool_or(
      c.field_name = 'status'
      and public.audit_change_is_meaningful(c.before_value, c.after_value)
      and public.audit_trip_is_cancel_status(c.after_value)
    ), false) as is_cancel_status,
    coalesce(bool_or(
      m.is_business
      and m.is_assignment
      and public.audit_change_is_meaningful(c.before_value, c.after_value)
    ), false) as has_assignment_change,
    coalesce(bool_or(
      m.is_business
      and not m.is_assignment
      and public.audit_change_is_meaningful(c.before_value, c.after_value)
    ), false) as has_other_business_change
  from base_events b
  left join public.audit_event_changes c on c.event_id = b.id
  left join public.audit_trip_field_map m on m.field_name = c.field_name
  group by b.id
),
classified as (
  select
    b.*,
    case
      when b.action = 'delete' then 'cancellations'
      when coalesce(f.is_cancel_status, false) then 'cancellations'
      when coalesce(f.has_assignment_change, false) then 'reassignments'
      when coalesce(f.has_other_business_change, false) then 'amendments'
      else null
    end as category
  from base_events b
  left join event_flags f on f.id = b.id
),
filtered as (
  select *
  from classified
  where category is not null
    and (nullif(btrim(coalesce(p_category, '')), '') is null or category = p_category)
),
paged as (
  select f.*
  from filtered f
  order by f.occurred_at desc, f.id desc
  limit case when (select v_all from params) then 2147483647 else (select v_limit from params) end
  offset case when (select v_all from params) then 0 else (select v_offset from params) end
),
changes_agg as (
  select
    c.event_id,
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'field_name', c.field_name,
        'field_label', m.label,
        'logical_key', m.logical_key,
        'before_value', c.before_value,
        'after_value', c.after_value,
        'value_type', c.value_type,
        'is_derived', c.is_derived,
        'sort_order', m.sort_order
      ) order by m.sort_order, c.field_name
    ) as changes,
    array_agg(distinct m.label order by m.label) as field_labels
  from public.audit_event_changes c
  join public.audit_trip_field_map m
    on m.field_name = c.field_name and m.is_business
  where c.event_id in (select id from paged)
    and public.audit_change_is_meaningful(c.before_value, c.after_value)
  group by c.event_id
),
reason_agg as (
  select distinct on (c.event_id)
    c.event_id,
    nullif(btrim(c.after_value #>> '{}'), '') as reason
  from public.audit_event_changes c
  join public.audit_trip_field_map m
    on m.field_name = c.field_name and m.is_business
  where c.event_id in (select id from paged)
    and m.logical_key in ('status_notes', 'notes')
    and public.audit_change_is_meaningful(c.before_value, c.after_value)
    and nullif(btrim(coalesce(c.after_value #>> '{}', '')), '') is not null
  order by c.event_id, m.sort_order, c.id
),
events_json as (
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'occurred_at', p.occurred_at,
      'action', p.action,
      'category', p.category,
      'actor_id', p.actor_id,
      'actor_name', p.actor_name,
      'actor_email', p.actor_email,
      'actor_role', p.actor_role,
      'entity_pk', p.entity_pk,
      'entity_label', p.entity_label,
      'trip_id', coalesce(p.current_trip_id, p.load_ref),
      'load_ref', p.load_ref,
      'summary', case when p.action = 'delete' then 'Load deleted' else p.summary end,
      'source', p.source,
      'reason', r.reason,
      'fields_changed', case
        when p.action = 'delete' then '["Load deleted"]'::jsonb
        else to_jsonb(coalesce(ch.field_labels, '{}'::text[]))
      end,
      'changes', coalesce(ch.changes, '[]'::jsonb)
    ) order by p.occurred_at desc, p.id desc
  ), '[]'::jsonb) as events
  from paged p
  left join changes_agg ch on ch.event_id = p.id
  left join reason_agg r on r.event_id = p.id
),
daily_json as (
  select coalesce(jsonb_agg(to_jsonb(d) order by d.day), '[]'::jsonb) as daily
  from (
    select
      (f.occurred_at at time zone 'Africa/Johannesburg')::date as day,
      count(*)::int as count
    from filtered f
    group by 1
  ) d
),
by_actor_json as (
  select coalesce(jsonb_agg(to_jsonb(a) order by a.count desc, a.actor_name), '[]'::jsonb) as by_actor
  from (
    select
      f.actor_id,
      f.actor_name,
      f.actor_email,
      f.actor_role,
      count(*)::int as count
    from filtered f
    group by f.actor_id, f.actor_name, f.actor_email, f.actor_role
    order by count(*) desc
    limit 10
  ) a
),
by_field_json as (
  select coalesce(jsonb_agg(to_jsonb(fld) order by fld.count desc, fld.label), '[]'::jsonb) as by_field
  from (
    select
      m.logical_key,
      m.label,
      count(distinct c.event_id)::int as count
    from filtered f
    join public.audit_event_changes c
      on c.event_id = f.id
     and public.audit_change_is_meaningful(c.before_value, c.after_value)
    join public.audit_trip_field_map m
      on m.field_name = c.field_name and m.is_business
    where f.action <> 'delete'
    group by m.logical_key, m.label
    order by count(distinct c.event_id) desc, m.label
    limit 10
  ) fld
),
totals_json as (
  select jsonb_build_object(
    'events', (select count(*)::int from filtered),
    'loads', (select count(distinct entity_pk)::int from filtered),
    'users', (select count(distinct actor_id)::int from filtered),
    'days', greatest(1, (p_to - p_from + 1)),
    'avg_per_day', case
      when (p_to - p_from + 1) > 0
        then round(
          ((select count(*)::int from filtered)::numeric / (p_to - p_from + 1)::numeric),
          2
        )
      else 0
    end,
    'with_notes', (
      select count(*)::int
      from filtered f
      where f.action <> 'delete'
        and exists (
          select 1
          from public.audit_event_changes c
          join public.audit_trip_field_map m on m.field_name = c.field_name
          where c.event_id = f.id
            and m.is_business
            and m.logical_key in ('status_notes', 'notes')
            and public.audit_change_is_meaningful(c.before_value, c.after_value)
            and nullif(btrim(coalesce(c.after_value #>> '{}', '')), '') is not null
        )
    ),
    'distinct_fields', (
      select count(distinct m.logical_key)::int
      from filtered f
      join public.audit_event_changes c
        on c.event_id = f.id
       and public.audit_change_is_meaningful(c.before_value, c.after_value)
      join public.audit_trip_field_map m
        on m.field_name = c.field_name and m.is_business
      where f.action <> 'delete'
    )
  ) as totals
),
field_options as (
  select coalesce(jsonb_agg(
    jsonb_build_object('key', x.logical_key, 'label', x.label)
    order by x.label
  ), '[]'::jsonb) as fields
  from (
    select distinct logical_key, label
    from public.audit_trip_field_map
    where is_business
  ) x
)
select jsonb_build_object(
  'category', p_category,
  'from', p_from,
  'to', p_to,
  'totals', (select totals from totals_json),
  'daily', (select daily from daily_json),
  'byActor', (select by_actor from by_actor_json),
  'byField', (select by_field from by_field_json),
  'events', (select events from events_json),
  'pagination', jsonb_build_object(
    'page', case
      when (select v_all from params) then 0
      else ((select v_offset from params) / (select v_limit from params))::int
    end,
    'pageSize', (select v_limit from params),
    'total', (select count(*)::int from filtered)
  ),
  'filters', jsonb_build_object('fields', (select fields from field_options))
);
$$;

-- 6. Mileage cache ----------------------------------------------------------

create index if not exists audit_events_trip_changes_idx
  on public.audit_events (occurred_at desc, id desc)
  where entity_table = 'trips' and action in ('update', 'delete');

create table if not exists public.report_mileage_cache (
  reg          text not null,
  at           timestamptz not null,
  km           numeric,
  mileage_time timestamptz,
  fetched_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  primary key (reg, at)
);

create index if not exists report_mileage_cache_expires_idx
  on public.report_mileage_cache (expires_at);

alter table public.report_mileage_cache enable row level security;
revoke all on public.report_mileage_cache from anon, authenticated;
grant select, insert, update, delete on public.report_mileage_cache to service_role;

create or replace function public.get_report_mileage_cache(p_keys jsonb)
returns table (
  reg          text,
  at           timestamptz,
  km           numeric,
  mileage_time timestamptz,
  expires_at   timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.reg, c.at, c.km, c.mileage_time, c.expires_at
  from jsonb_to_recordset(coalesce(p_keys, '[]'::jsonb))
       as k(reg text, at timestamptz)
  join public.report_mileage_cache c
    on c.reg = k.reg and c.at = k.at
  where c.expires_at > now();
$$;

-- 7. Privileges for new functions/tables ------------------------------------

revoke all on function public.refresh_trip_report_dirty(date, date) from public, anon, authenticated;
grant execute on function public.refresh_trip_report_dirty(date, date) to service_role;

revoke all on function public.report_trip_dashboard(date, date, text[]) from public, anon, authenticated;
grant execute on function public.report_trip_dashboard(date, date, text[]) to service_role;

revoke all on function public.get_report_mileage_cache(jsonb) from public, anon, authenticated;
grant execute on function public.get_report_mileage_cache(jsonb) to service_role;

-- 8. Rebuild summary history at the new precision ---------------------------

select public.refresh_trip_report_daily();
