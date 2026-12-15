-- ============================================================================
-- Trip reports: per-trip base, daily/monthly summary, query functions
-- ----------------------------------------------------------------------------
-- Base grain: one row per trip per day/dimension/key.
-- UI reads:   get_trip_report_daily()  -> summary table for < today + live for today.
-- Exports:    raw trips / report_trip_base(), never the summary table.
-- Date basis: trips.created_at converted to Africa/Johannesburg date.
-- ============================================================================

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
  from normalized n;
$$;

-- ----------------------------------------------------------------------------
-- Daily summary table
-- ----------------------------------------------------------------------------

create table if not exists public.report_trip_daily_summary (
  summary_date         date not null,
  dimension            text not null,
  dimension_key        text not null default '',
  issued_count         integer not null default 0,
  accepted_count       integer not null default 0,
  accepted_only_count  integer not null default 0,
  completed_count      integer not null default 0,
  outstanding_count    integer not null default 0,
  delayed_count        integer not null default 0,
  on_time_count        integer not null default 0,
  no_plan_count        integer not null default 0,
  in_progress_count    integer not null default 0,
  estimated_km         numeric(14, 2) not null default 0,
  actual_km            numeric(14, 2) not null default 0,
  actual_hours         numeric(14, 2) not null default 0,
  delay_hours          numeric(14, 2) not null default 0,
  turnaround_hours     numeric(14, 2) not null default 0,
  updated_at           timestamptz not null default now(),
  primary key (summary_date, dimension, dimension_key)
);

create index if not exists report_trip_daily_summary_dim_idx
  on public.report_trip_daily_summary (dimension, dimension_key, summary_date);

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

-- ----------------------------------------------------------------------------
-- Compute + refresh
-- ----------------------------------------------------------------------------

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
    coalesce(sum(e.estimated_distance), 0)::numeric(14, 2) as estimated_km,
    coalesce(sum(e.actual_distance), 0)::numeric(14, 2) as actual_km,
    coalesce(sum(e.actual_hours), 0)::numeric(14, 2) as actual_hours,
    coalesce(sum(greatest(coalesce(e.delay_hours, 0), 0)), 0)::numeric(14, 2) as delay_hours,
    coalesce(sum(e.turnaround_hours), 0)::numeric(14, 2) as turnaround_hours
  from expanded e
  group by e.created_date, e.dimension, e.dimension_key;
$$;

create or replace function public.refresh_trip_report_daily(
  p_from date default null,
  p_to date default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_from  date := coalesce(p_from, date '2000-01-01');
  v_to    date := coalesce(p_to, public.report_today() - 1);
  v_count integer;
begin
  if v_from > v_to then
    return 0;
  end if;

  delete from public.report_trip_daily_summary
   where summary_date between v_from and v_to;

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
  from public.compute_trip_report_daily(v_from, v_to);

  get diagnostics v_count = row_count;
  return v_count;
end;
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
  select * from hist
  union all
  select * from live;
$$;

-- ----------------------------------------------------------------------------
-- Privileges: these are server-API functions (service role only).
-- ----------------------------------------------------------------------------

revoke all on function public.report_trip_base(date, date) from public, anon, authenticated;
grant execute on function public.report_trip_base(date, date) to service_role;

revoke all on function public.compute_trip_report_daily(date, date) from public, anon, authenticated;
grant execute on function public.compute_trip_report_daily(date, date) to service_role;

revoke all on function public.refresh_trip_report_daily(date, date) from public, anon, authenticated;
grant execute on function public.refresh_trip_report_daily(date, date) to service_role;

revoke all on function public.get_trip_report_daily(date, date, text) from public, anon, authenticated;
grant execute on function public.get_trip_report_daily(date, date, text) to service_role;

alter table public.report_trip_daily_summary enable row level security;
revoke all on public.report_trip_daily_summary from anon, authenticated;
grant select, insert, update, delete on public.report_trip_daily_summary to service_role;

revoke all on public.report_trip_monthly_summary from anon, authenticated;
grant select on public.report_trip_monthly_summary to service_role;

-- Populate historical summary rows immediately (up to yesterday).
select public.refresh_trip_report_daily();
