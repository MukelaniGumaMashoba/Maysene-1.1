-- ============================================================================
-- Load Changes report: cancellations, reassignments, amendments from the audit trail
-- ----------------------------------------------------------------------------
-- * Updates the trips audit registry so client_details / clientdetails /
--   clientDetails, cost centre and cost fields are captured going forward.
-- * Ignores high-churn telemetry/system columns so the audit trail stays useful.
-- * Adds audit_trip_field_map + report_trip_changes() RPC.
--
-- NOTE: previously ignored columns (clientdetails, client_details, costcentre)
-- cannot be backfilled; historical changes to those columns were never recorded.
-- ============================================================================

-- Helpers -------------------------------------------------------------------

create or replace function public.try_bigint(p text)
returns bigint
language plpgsql
immutable
as $$
begin
  if p is null or btrim(p) = '' then return null; end if;
  return p::bigint;
exception when others then
  return null;
end;
$$;

create or replace function public.audit_trip_is_cancel_status(p_value jsonb)
returns boolean
language sql
immutable
as $$
  select lower(btrim(coalesce(p_value #>> '{}', '')))
    in ('cancelled', 'canceled', 'rejected', 'stopped');
$$;

-- True when at least one side of a change row holds an actual value.
-- Deletes include rows for columns that were already null; those are noise.
create or replace function public.audit_change_is_meaningful(p_before jsonb, p_after jsonb)
returns boolean
language sql
immutable
as $$
  select coalesce(p_before, 'null'::jsonb) is distinct from 'null'::jsonb
      or coalesce(p_after, 'null'::jsonb) is distinct from 'null'::jsonb;
$$;

-- Field catalogue -----------------------------------------------------------

create table if not exists public.audit_trip_field_map (
  field_name    text primary key,
  logical_key   text not null,
  label         text not null,
  is_business   boolean not null default true,
  is_assignment boolean not null default false,
  sort_order    integer not null default 100
);

insert into public.audit_trip_field_map
  (field_name, logical_key, label, is_business, is_assignment, sort_order)
values
  -- assignment fields
  ('vehicleassignments', 'vehicle_assignments', 'Vehicle assignments', true, true, 10),
  ('vehicleAssignments', 'vehicle_assignments', 'Vehicle assignments', true, true, 10),
  ('vehicle_assignments', 'vehicle_assignments', 'Vehicle assignments', true, true, 10),
  ('drivers', 'drivers', 'Drivers', true, true, 20),
  ('vehicles', 'vehicles', 'Vehicles', true, true, 30),
  ('vehicle', 'vehicle', 'Vehicle', true, true, 40),
  ('driver', 'driver', 'Driver', true, true, 50),

  -- status / amendments
  ('status', 'status', 'Status', true, false, 1),
  ('status_notes', 'status_notes', 'Status notes', true, false, 2),
  ('statusnotes', 'status_notes', 'Status notes', true, false, 2),
  ('statusNotes', 'status_notes', 'Status notes', true, false, 2),
  ('ordernumber', 'order_number', 'Order number', true, false, 3),
  ('orderNumber', 'order_number', 'Order number', true, false, 3),
  ('trip_id', 'trip_id', 'Load nr', true, false, 4),
  ('rate', 'rate', 'Rate', true, false, 5),
  ('cargo', 'cargo', 'Commodity', true, false, 6),
  ('cargo_weight', 'cargo_weight', 'Cargo weight', true, false, 7),
  ('cargoweight', 'cargo_weight', 'Cargo weight', true, false, 7),
  ('cargoWeight', 'cargo_weight', 'Cargo weight', true, false, 7),
  ('origin', 'origin', 'Origin', true, false, 8),
  ('destination', 'destination', 'Destination', true, false, 9),
  ('startdate', 'start_date', 'Start date', true, false, 10),
  ('startDate', 'start_date', 'Start date', true, false, 10),
  ('enddate', 'end_date', 'End date', true, false, 11),
  ('endDate', 'end_date', 'End date', true, false, 11),
  ('end_date', 'end_date', 'End date', true, false, 11),
  ('cost_centre', 'cost_centre', 'Cost centre', true, false, 12),
  ('costCentre', 'cost_centre', 'Cost centre', true, false, 12),
  ('costcentre', 'cost_centre', 'Cost centre', true, false, 12),
  ('selected_client', 'selected_client', 'Selected client', true, false, 13),
  ('selectedclient', 'selected_client', 'Selected client', true, false, 13),
  ('selectedClient', 'selected_client', 'Selected client', true, false, 13),
  ('client_details', 'client_details', 'Client details', true, false, 14),
  ('clientdetails', 'client_details', 'Client details', true, false, 14),
  ('clientDetails', 'client_details', 'Client details', true, false, 14),
  ('pickup_locations', 'pickup_locations', 'Pickup locations', true, false, 15),
  ('pickuplocations', 'pickup_locations', 'Pickup locations', true, false, 15),
  ('pickupLocations', 'pickup_locations', 'Pickup locations', true, false, 15),
  ('dropoff_locations', 'dropoff_locations', 'Drop-off locations', true, false, 16),
  ('dropofflocations', 'dropoff_locations', 'Drop-off locations', true, false, 16),
  ('dropoffLocations', 'dropoff_locations', 'Drop-off locations', true, false, 16),
  ('selected_stop_points', 'selected_stop_points', 'Selected stop points', true, false, 17),
  ('selectedstoppoints', 'selected_stop_points', 'Selected stop points', true, false, 17),
  ('selectedStopPoints', 'selected_stop_points', 'Selected stop points', true, false, 17),
  ('stop_points', 'stop_points', 'Stop points', true, false, 18),
  ('stoppoints', 'stop_points', 'Stop points', true, false, 18),
  ('stopPoints', 'stop_points', 'Stop points', true, false, 18),
  ('waypoints', 'waypoints', 'Waypoints', true, false, 19),
  ('route', 'route', 'Route', true, false, 20),
  ('trip_type', 'trip_type', 'Trip type', true, false, 21),
  ('selected_vehicle_type', 'selected_vehicle_type', 'Selected vehicle type', true, false, 22),
  ('estimated_distance', 'estimated_distance', 'Estimated distance', true, false, 23),
  ('distance', 'distance', 'Distance', true, false, 24),
  ('approximate_fuel_cost', 'approximate_fuel_cost', 'Approximate fuel cost', true, false, 25),
  ('approximated_cpk', 'approximated_cpk', 'Approximated CPK', true, false, 26),
  ('approximated_vehicle_cost', 'approximated_vehicle_cost', 'Approximated vehicle cost', true, false, 27),
  ('approximated_driver_cost', 'approximated_driver_cost', 'Approximated driver cost', true, false, 28),
  ('total_vehicle_cost', 'total_vehicle_cost', 'Total vehicle cost', true, false, 29),
  ('goods_in_transit_premium', 'goods_in_transit_premium', 'Goods in transit premium', true, false, 30),
  ('fuel_price_per_liter', 'fuel_price_per_liter', 'Fuel price per liter', true, false, 31),
  ('notes', 'notes', 'Notes', true, false, 32),
  ('load_inspection_id', 'load_inspection_id', 'Load inspection', true, false, 33)
on conflict (field_name) do update set
  logical_key = excluded.logical_key,
  label = excluded.label,
  is_business = excluded.is_business,
  is_assignment = excluded.is_assignment,
  sort_order = excluded.sort_order;

-- Update trips audit coverage -------------------------------------------------
-- Keep client details / cost centre; ignore telemetry and system-maintained
-- columns that would otherwise flood the audit trail.

select public.audit_enable_table(
  p_table         => 'trips',
  p_module        => 'fleet',
  p_label         => 'Trip',
  p_pk            => 'id',
  p_submodule     => 'load-plan',
  p_label_columns => '{trip_id,origin,destination}',
  p_href          => '/load-plan',
  p_ignored       => '{
    updated_at, created_at, route_points, route_history, stops_data,
    status_history, breaks,
    current_latitude, current_longitude, current_speed, last_location_update,
    driving_hours, last_break_time, break_reminder_due,
    alert_message, alert_type, alert_timestamp,
    fuel_used_liters, fuel_level_percentage, fuel_last_updated_at, fuel_breakdown,
    fuel_filled_liters, fuel_operating_hours, fuel_liters_per_hour, fuel_liters_per_km,
    fuel_cost_total, fuel_window_start_at, fuel_window_end_at, fuel_source,
    start_fuel_liters, current_fuel_liters, end_fuel_liters,
    loading_location_lat, loading_location_lng, loading_location_radius,
    origin_coordinates, destination_coordinates, departure_radius, arrival_radius,
    late_acceptance, late_arrival, accepted_at, actual_start_time, actual_end_time,
    start_mileage, end_mileage, total_distance, unauthorized_stops_count
  }',
  p_sensitive     => '{}',
  p_soft_delete   => null,
  p_derived_rule  => null,
  p_aliases       => '{trip,loads}'
);

-- Indexes for the report ------------------------------------------------------

create index if not exists audit_events_entity_occurred_idx
  on public.audit_events (entity_table, occurred_at desc);

create index if not exists audit_changes_event_field_idx
  on public.audit_event_changes (event_id, field_name);

-- Report RPC ------------------------------------------------------------------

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
classified as (
  select
    b.*,
    case
      when b.action = 'delete' then 'cancellations'
      when exists (
        select 1
        from public.audit_event_changes c
        where c.event_id = b.id
          and c.field_name = 'status'
          and public.audit_change_is_meaningful(c.before_value, c.after_value)
          and public.audit_trip_is_cancel_status(c.after_value)
      ) then 'cancellations'
      when exists (
        select 1
        from public.audit_event_changes c
        join public.audit_trip_field_map m on m.field_name = c.field_name
        where c.event_id = b.id
          and m.is_business
          and m.is_assignment
          and public.audit_change_is_meaningful(c.before_value, c.after_value)
      ) then 'reassignments'
      when exists (
        select 1
        from public.audit_event_changes c
        join public.audit_trip_field_map m on m.field_name = c.field_name
        where c.event_id = b.id
          and m.is_business
          and not m.is_assignment
          and public.audit_change_is_meaningful(c.before_value, c.after_value)
      ) then 'amendments'
      else null
    end as category
  from base_events b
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

-- Privileges ------------------------------------------------------------------

alter table public.audit_trip_field_map enable row level security;
revoke all on public.audit_trip_field_map from anon, authenticated;
grant select on public.audit_trip_field_map to service_role;

revoke all on function public.report_trip_changes(
  date, date, text, text, text, text, integer, integer, boolean
) from public, anon, authenticated;
grant execute on function public.report_trip_changes(
  date, date, text, text, text, text, integer, integer, boolean
) to service_role;
