-- ============================================================================
-- Trip reports: normalized status events + date helpers
-- ----------------------------------------------------------------------------
-- status_history on trips is text[] of JSON strings. Parsing it on every
-- report query is not indexable, so this migration extracts it into
-- trip_status_events, maintained by a trigger and backfilled once.
-- ============================================================================

-- SAST "today" and created_at -> SAST date
create or replace function public.report_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'Africa/Johannesburg')::date;
$$;

-- trips.created_at is timestamp without time zone stored in UTC (Supabase
-- session default). Convert to a SAST calendar date.
create or replace function public.report_created_date(p_created timestamp without time zone)
returns date
language sql
immutable
as $$
  select ((p_created at time zone 'UTC') at time zone 'Africa/Johannesburg')::date;
$$;

create or replace function public.try_jsonb(p text)
returns jsonb
language plpgsql
immutable
as $$
begin
  if p is null or btrim(p) = '' then return null; end if;
  return p::jsonb;
exception when others then
  return null;
end;
$$;

create or replace function public.try_timestamptz(p text)
returns timestamptz
language plpgsql
immutable
as $$
begin
  if p is null or btrim(p) = '' then return null; end if;
  return p::timestamptz;
exception when others then
  return null;
end;
$$;

create or replace function public.try_date(p text)
returns date
language plpgsql
immutable
as $$
begin
  if p is null or btrim(p) = '' then return null; end if;
  return p::date;
exception when others then
  return null;
end;
$$;

create or replace function public.try_numeric(p text)
returns numeric
language plpgsql
immutable
as $$
begin
  if p is null or btrim(p) = '' then return null; end if;
  return p::numeric;
exception when others then
  return null;
end;
$$;

-- ----------------------------------------------------------------------------
-- Normalized status events
-- ----------------------------------------------------------------------------

create table if not exists public.trip_status_events (
  id         bigint generated always as identity primary key,
  trip_pk    bigint not null references public.trips(id) on delete cascade,
  status     text not null,
  event_at   timestamptz not null,
  location   text,
  latitude   numeric,
  longitude  numeric,
  raw        jsonb,
  created_at timestamptz not null default now(),
  unique (trip_pk, status, event_at)
);

create index if not exists trip_status_events_event_idx
  on public.trip_status_events (event_at);

create index if not exists trip_status_events_status_idx
  on public.trip_status_events (status, event_at);

create index if not exists trip_status_events_trip_idx
  on public.trip_status_events (trip_pk, event_at desc);

-- Indexes for the created_at date filter used by every report.
create index if not exists idx_trips_created_at
  on public.trips (created_at);

create index if not exists idx_trips_report_created_date
  on public.trips (public.report_created_date(created_at));

create or replace function public.sync_trip_status_events(p_trip_pk bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hist      text[];
  v_entry     text;
  v_json      jsonb;
  v_status    text;
  v_event_at  timestamptz;
  v_location  text;
  v_lat       numeric;
  v_lng       numeric;
begin
  delete from public.trip_status_events where trip_pk = p_trip_pk;

  select status_history
    into v_hist
    from public.trips
   where id = p_trip_pk;

  if v_hist is null then
    return;
  end if;

  foreach v_entry in array v_hist loop
    if v_entry is null or btrim(v_entry) = '' then
      continue;
    end if;

    v_json := public.try_jsonb(v_entry);
    if v_json is null or jsonb_typeof(v_json) <> 'object' then
      continue;
    end if;

    v_status := lower(btrim(coalesce(v_json ->> 'status', '')));
    if v_status = '' then
      continue;
    end if;

    v_event_at := coalesce(
      public.try_timestamptz(v_json ->> 'timestamp'),
      public.try_timestamptz(v_json ->> 'recorded_at'),
      public.try_timestamptz(v_json ->> 'time')
    );
    if v_event_at is null then
      continue;
    end if;

    v_location := nullif(btrim(coalesce(v_json ->> 'location', '')), '');
    v_lat := public.try_numeric(v_json -> 'coordinates' ->> 'latitude');
    v_lng := public.try_numeric(v_json -> 'coordinates' ->> 'longitude');

    insert into public.trip_status_events
      (trip_pk, status, event_at, location, latitude, longitude, raw)
    values
      (p_trip_pk, v_status, v_event_at, v_location, v_lat, v_lng, v_json)
    on conflict (trip_pk, status, event_at) do update
      set location = excluded.location,
          latitude = excluded.latitude,
          longitude = excluded.longitude,
          raw = excluded.raw;
  end loop;
end;
$$;

create or replace function public.trg_sync_trip_status_events()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    perform public.sync_trip_status_events(new.id);
  exception when others then
    raise warning 'sync_trip_status_events failed for trip %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists trip_status_events_sync on public.trips;
create trigger trip_status_events_sync
  after insert or update of status_history, status on public.trips
  for each row execute function public.trg_sync_trip_status_events();

create or replace function public.backfill_trip_status_events()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id from public.trips
     where status_history is not null and cardinality(status_history) > 0
     order by id
  loop
    begin
      perform public.sync_trip_status_events(r.id);
      n := n + 1;
    exception when others then
      raise warning 'backfill_trip_status_events failed for trip %: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end;
$$;

-- Run the backfill once for existing trips.
select public.backfill_trip_status_events();

-- RLS: events are derived from trips; authenticated users may read, only the
-- trigger (SECURITY DEFINER) writes.
alter table public.trip_status_events enable row level security;

drop policy if exists trip_status_events_read on public.trip_status_events;
create policy trip_status_events_read on public.trip_status_events
  for select to authenticated
  using (true);

revoke all on public.trip_status_events from anon, authenticated;
grant select on public.trip_status_events to authenticated;
