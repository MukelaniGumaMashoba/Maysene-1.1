-- ============================================================================
-- Limit audit trail scope to Maysene system tables
-- ----------------------------------------------------------------------------
-- * Adds audit_entity_registry.in_scope.
-- * Removes shared / other-system tables from audit scope completely:
--     client_quotes, invoices, payments, stock_payments, vehicles,
--     cost_centers, technicians, inventory_categories
--   Their triggers are dropped, registry entries disabled + out of scope,
--   and existing events are hidden from readers via RLS (rows are kept for
--   hash-chain integrity).
-- * Updates RLS read policies and rollup to exclude out-of-scope tables.
-- ============================================================================

alter table public.audit_entity_registry
  add column if not exists in_scope boolean not null default true;

-- Update audit_enable_table so manually re-enabling a table restores its scope.
create or replace function public.audit_enable_table(
  p_table         text,
  p_module        text,
  p_label         text,
  p_pk            text default 'id',
  p_submodule     text default null,
  p_label_columns text[] default '{}',
  p_href          text default null,
  p_ignored       text[] default '{updated_at}',
  p_sensitive     text[] default '{}',
  p_soft_delete   text default null,
  p_derived_rule  jsonb default null,
  p_aliases       text[] default '{}',
  p_retention     integer default 730
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_relkind "char";
begin
  if to_regclass(format('public.%I', p_table)) is null then
    raise notice 'audit_enable_table: public.% does not exist, skipped', p_table;
    return;
  end if;

  select c.relkind into v_relkind
    from pg_class c
   where c.oid = to_regclass(format('public.%I', p_table));

  if v_relkind not in ('r', 'p') then
    raise notice 'audit_enable_table: public.% is not a table, skipped', p_table;
    return;
  end if;

  insert into public.audit_entity_registry (
    table_schema, table_name, module, submodule, entity_label_singular,
    pk_column, label_columns, href_template,
    ignored_columns, sensitive_columns, soft_delete_column,
    derived_rule, aliases, enabled, in_scope, retention_days, updated_at
  ) values (
    'public', p_table, p_module, p_submodule, p_label,
    p_pk, coalesce(p_label_columns, '{}'), p_href,
    coalesce(p_ignored, '{updated_at}'), coalesce(p_sensitive, '{}'), p_soft_delete,
    p_derived_rule, coalesce(p_aliases, '{}'), true, true, p_retention, now()
  )
  on conflict (table_schema, table_name) do update set
    module = excluded.module,
    submodule = excluded.submodule,
    entity_label_singular = excluded.entity_label_singular,
    pk_column = excluded.pk_column,
    label_columns = excluded.label_columns,
    href_template = excluded.href_template,
    ignored_columns = excluded.ignored_columns,
    sensitive_columns = excluded.sensitive_columns,
    soft_delete_column = excluded.soft_delete_column,
    derived_rule = excluded.derived_rule,
    aliases = excluded.aliases,
    enabled = true,
    in_scope = true,
    retention_days = excluded.retention_days,
    updated_at = now();

  execute format('drop trigger if exists audit_trg on public.%I', p_table);
  execute format(
    'create trigger audit_trg after insert or update or delete on public.%I
       for each row execute function public.audit_log_change()',
    p_table
  );
end;
$$;

-- Remove the out-of-scope tables from monitoring and visibility.
update public.audit_entity_registry
   set in_scope = false,
       updated_at = now()
 where table_schema = 'public'
   and table_name in (
     'client_quotes',
     'invoices',
     'payments',
     'stock_payments',
     'vehicles',
     'cost_centers',
     'technicians',
     'inventory_categories'
   );

do $$
declare
  r record;
begin
  for r in
    select table_name
      from public.audit_entity_registry
     where table_schema = 'public'
       and in_scope = false
       and table_name in (
         'client_quotes',
         'invoices',
         'payments',
         'stock_payments',
         'vehicles',
         'cost_centers',
         'technicians',
         'inventory_categories'
       )
  loop
    perform public.audit_disable_table(r.table_name);
  end loop;
end;
$$;

-- Scope helpers for RLS.
create or replace function public.audit_table_in_scope(p_table text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.audit_entity_registry r
     where r.table_schema = 'public'
       and r.table_name = p_table
       and r.in_scope
  );
$$;

create or replace function public.audit_event_in_scope(p_event_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.audit_events e
     where e.id = p_event_id
       and public.audit_table_in_scope(e.entity_table)
  );
$$;

revoke all on function public.audit_table_in_scope(text) from public;
grant execute on function public.audit_table_in_scope(text)
  to authenticated, service_role;

revoke all on function public.audit_event_in_scope(bigint) from public;
grant execute on function public.audit_event_in_scope(bigint)
  to authenticated, service_role;

-- Read policies: only in-scope tables/events.
drop policy if exists audit_events_read on public.audit_events;
create policy audit_events_read on public.audit_events
  for select to authenticated
  using (public.audit_can_read() and public.audit_table_in_scope(entity_table));

drop policy if exists audit_changes_read on public.audit_event_changes;
create policy audit_changes_read on public.audit_event_changes
  for select to authenticated
  using (public.audit_can_read() and public.audit_event_in_scope(event_id));

drop policy if exists audit_registry_read on public.audit_entity_registry;
create policy audit_registry_read on public.audit_entity_registry
  for select to authenticated
  using (public.audit_can_read() and in_scope);

-- Rollup excludes out-of-scope events.
drop materialized view if exists public.audit_daily_rollup;

create materialized view public.audit_daily_rollup as
select
  date_trunc('day', e.occurred_at) as day,
  e.module,
  e.action,
  e.action_family,
  coalesce(e.actor_id, '00000000-0000-0000-0000-000000000000'::uuid) as actor_id,
  e.actor_role,
  count(*) as events,
  count(distinct e.entity_table || ':' || coalesce(e.entity_pk, '')) as entities
from public.audit_events e
join public.audit_entity_registry r
  on r.table_schema = 'public'
 and r.table_name = e.entity_table
 and r.in_scope
group by 1, 2, 3, 4, 5, 6;

create unique index if not exists audit_daily_rollup_uk
  on public.audit_daily_rollup (day, module, action, action_family, actor_id, actor_role);

revoke all on public.audit_daily_rollup from anon, authenticated;
grant select on public.audit_daily_rollup to authenticated, service_role;

select public.refresh_audit_rollup();
