-- ============================================================================
-- Audit trail
-- ----------------------------------------------------------------------------
-- Additive only. No existing table, column, policy or function is modified.
--
-- Design:
--   * Row triggers on a curated set of tables write to audit_events +
--     audit_event_changes. Triggers are AFTER, SECURITY DEFINER, and swallow
--     their own errors so a failed audit can never break a business write.
--   * audit_entity_registry is the single place to enable/disable coverage,
--     ignore noisy columns, tag derived columns and map soft deletes.
--   * Diffs only: create/delete store every non-ignored column as change rows;
--     update stores only columns that actually changed.
--   * Tamper evidence: prev_hash / row_hash SHA-256 chain plus
--     audit_verify_chain().
-- ============================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- Tables
-- ----------------------------------------------------------------------------

create table if not exists public.audit_entity_registry (
  table_schema        text not null default 'public',
  table_name          text not null,
  module              text not null,
  submodule           text,
  entity_label_singular text not null,
  pk_column           text not null default 'id',
  label_columns       text[] not null default '{}',
  href_template       text,
  ignored_columns     text[] not null default '{updated_at}',
  sensitive_columns   text[] not null default '{}',
  soft_delete_column  text,
  derived_rule        jsonb,
  aliases             text[] not null default '{}',
  enabled             boolean not null default true,
  retention_days      integer not null default 730,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  primary key (table_schema, table_name)
);

create table if not exists public.audit_events (
  id              bigint generated always as identity primary key,
  occurred_at     timestamptz not null default now(),

  actor_id        uuid,
  actor_name      text,
  actor_email     text,
  actor_role      text,
  actor_company   text,
  actor_cost_code text,

  action          text not null,
  action_family   text not null default 'data_change',
  module          text not null,
  submodule       text,

  entity_table    text not null,
  entity_pk       text,
  entity_label    text,
  entity_href     text,

  changed_fields  text[] not null default '{}',
  derived_fields  text[] not null default '{}',
  summary         text,

  source          text not null default 'app',
  request_id      uuid,
  page_url        text,
  ip_address      text,
  user_agent      text,
  reason          text,

  prev_hash       text,
  row_hash        text not null,

  search_vector   tsvector generated always as (
    to_tsvector(
      'simple'::regconfig,
      coalesce(actor_name, '') || ' ' ||
      coalesce(actor_email, '') || ' ' ||
      coalesce(entity_label, '') || ' ' ||
      coalesce(entity_table, '') || ' ' ||
      coalesce(entity_pk, '') || ' ' ||
      coalesce(summary, '')
    )
  ) stored,

  constraint audit_events_action_check check (
    action in (
      'create', 'update', 'delete', 'restore',
      'login', 'logout', 'login_failed', 'signup',
      'password_change', 'password_reset', 'user_created',
      'system'
    )
  ),
  constraint audit_events_family_check check (
    action_family in ('data_change', 'process', 'access', 'file')
  )
);

create table if not exists public.audit_event_changes (
  id           bigint generated always as identity primary key,
  event_id     bigint not null references public.audit_events(id) on delete cascade,
  field_name   text not null,
  field_label  text,
  before_value jsonb,
  after_value  jsonb,
  value_type   text not null default 'text',
  is_derived   boolean not null default false,
  is_sensitive boolean not null default false
);

create index if not exists audit_events_occurred_idx
  on public.audit_events (occurred_at desc, id desc);
create index if not exists audit_events_entity_idx
  on public.audit_events (entity_table, entity_pk, occurred_at desc);
create index if not exists audit_events_actor_idx
  on public.audit_events (actor_id, occurred_at desc);
create index if not exists audit_events_module_idx
  on public.audit_events (module, occurred_at desc);
create index if not exists audit_events_action_idx
  on public.audit_events (action, occurred_at desc);
create index if not exists audit_events_changed_gin
  on public.audit_events using gin (changed_fields);
create index if not exists audit_events_search_gin
  on public.audit_events using gin (search_vector);

create index if not exists audit_changes_event_idx
  on public.audit_event_changes (event_id);
create index if not exists audit_changes_field_idx
  on public.audit_event_changes (field_name);

-- ----------------------------------------------------------------------------
-- Canonical diff text (used for the hash chain)
-- ----------------------------------------------------------------------------

create or replace function public.audit_canonical_changes(p_changes jsonb)
returns text
language sql
immutable
as $$
  select coalesce(
    string_agg(
      (c ->> 'field') || ':' ||
      coalesce(c ->> 'before', '∅') || '>' ||
      coalesce(c ->> 'after', '∅'),
      '|' order by (c ->> 'field')
    ),
    ''
  )
  from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) c;
$$;

create or replace function public.audit_event_canonical(
  p_prev           text,
  p_occurred       timestamptz,
  p_actor_id       uuid,
  p_actor_email    text,
  p_actor_name     text,
  p_actor_role     text,
  p_action         text,
  p_action_family  text,
  p_module         text,
  p_submodule      text,
  p_entity_table   text,
  p_entity_pk      text,
  p_entity_label   text,
  p_summary        text,
  p_source         text,
  p_changes        jsonb
)
returns text
language sql
stable
as $$
  select
    coalesce(p_prev, '') || '|' ||
    (extract(epoch from p_occurred))::text || '|' ||
    coalesce(p_actor_id::text, '') || '|' ||
    coalesce(p_actor_email, '') || '|' ||
    coalesce(p_actor_name, '') || '|' ||
    coalesce(p_actor_role, '') || '|' ||
    p_action || '|' ||
    p_action_family || '|' ||
    p_module || '|' ||
    coalesce(p_submodule, '') || '|' ||
    p_entity_table || '|' ||
    coalesce(p_entity_pk, '') || '|' ||
    coalesce(p_entity_label, '') || '|' ||
    coalesce(p_summary, '') || '|' ||
    coalesce(p_source, '') || '|' ||
    public.audit_canonical_changes(p_changes);
$$;

-- ----------------------------------------------------------------------------
-- Event writer: single path for trigger events and app/auth events.
-- ----------------------------------------------------------------------------

create or replace function public.audit_append_event(
  p_action          text,
  p_action_family   text,
  p_module          text,
  p_submodule       text,
  p_entity_table    text,
  p_entity_pk       text,
  p_entity_label    text,
  p_entity_href     text,
  p_summary         text,
  p_changed_fields  text[],
  p_derived_fields  text[],
  p_changes         jsonb,
  p_actor_id        uuid,
  p_actor_email     text,
  p_actor_name      text,
  p_actor_role      text,
  p_actor_company   text,
  p_actor_cost_code text,
  p_source          text,
  p_page_url        text,
  p_ip              text,
  p_user_agent      text,
  p_reason          text,
  p_request_id      uuid
)
returns bigint
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_occurred timestamptz := clock_timestamp();
  v_prev     text;
  v_hash     text;
  v_id       bigint;
begin
  -- Serialise the chain. Volume here is low; this keeps prev_hash correct
  -- under concurrent writes.
  perform pg_advisory_xact_lock(hashtext('mes_audit_chain'));

  select e.row_hash
    into v_prev
    from public.audit_events e
   order by e.id desc
   limit 1;

  v_hash := encode(
    digest(
      public.audit_event_canonical(
        v_prev, v_occurred, p_actor_id, p_actor_email, p_actor_name, p_actor_role,
        p_action, p_action_family, p_module, p_submodule, p_entity_table,
        p_entity_pk, p_entity_label, p_summary, p_source, p_changes
      ),
      'sha256'
    ),
    'hex'
  );

  insert into public.audit_events (
    occurred_at,
    actor_id, actor_name, actor_email, actor_role, actor_company, actor_cost_code,
    action, action_family, module, submodule,
    entity_table, entity_pk, entity_label, entity_href,
    changed_fields, derived_fields, summary,
    source, page_url, ip_address, user_agent, reason, request_id,
    prev_hash, row_hash
  ) values (
    v_occurred,
    p_actor_id, p_actor_name, p_actor_email, p_actor_role, p_actor_company, p_actor_cost_code,
    p_action, p_action_family, p_module, p_submodule,
    p_entity_table, p_entity_pk, p_entity_label, p_entity_href,
    coalesce(p_changed_fields, '{}'), coalesce(p_derived_fields, '{}'), p_summary,
    coalesce(p_source, 'app'), p_page_url, p_ip, p_user_agent, p_reason, p_request_id,
    v_prev, v_hash
  )
  returning id into v_id;

  insert into public.audit_event_changes (
    event_id, field_name, field_label,
    before_value, after_value, value_type,
    is_derived, is_sensitive
  )
  select
    v_id,
    c ->> 'field',
    initcap(replace(c ->> 'field', '_', ' ')),
    case when c ? 'before' then c -> 'before' else null end,
    case when c ? 'after'  then c -> 'after'  else null end,
    coalesce(c ->> 'type', 'text'),
    coalesce((c ->> 'derived')::boolean, false),
    coalesce((c ->> 'sensitive')::boolean, false)
  from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) c;

  return v_id;
end;
$$;

revoke all on function public.audit_append_event(
  text, text, text, text, text, text, text, text, text,
  text[], text[], jsonb, uuid, text, text, text, text, text,
  text, text, text, text, text, uuid
) from public;

-- ----------------------------------------------------------------------------
-- Trigger: capture a row change
-- ----------------------------------------------------------------------------

create or replace function public.audit_log_change()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  r             public.audit_entity_registry%rowtype;
  v_old         jsonb;
  v_new         jsonb;
  v_before      jsonb;
  v_after       jsonb;
  v_changed_all text[] := '{}';
  v_derived     text[] := '{}';
  v_changed     text[] := '{}';
  v_changes     jsonb;
  v_action      text;
  v_actor_id    uuid;
  v_actor_name  text;
  v_actor_email text;
  v_actor_role  text;
  v_actor_company text;
  v_actor_cost_code text;
  v_pk          text;
  v_label       text;
  v_href        text;
  v_summary     text;
  v_headers     jsonb := '{}'::jsonb;
  v_ip          text;
  v_ua          text;
  v_source      text;
  v_k           text;
  v_type        text;
  v_rule_ok     boolean;
  v_tmp         text[];
begin
  select * into r
    from public.audit_entity_registry
   where table_schema = tg_table_schema
     and table_name   = tg_table_name
     and enabled;

  if not found then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;

  -- Strip ignored columns
  if v_old is not null then v_before := v_old - r.ignored_columns; end if;
  if v_new is not null then v_after  := v_new - r.ignored_columns; end if;

  if tg_op = 'INSERT' then
    v_action := 'create';
    select coalesce(array_agg(k order by k), '{}')
      into v_changed_all
      from jsonb_object_keys(v_after) k;
  elsif tg_op = 'DELETE' then
    v_action := 'delete';
    select coalesce(array_agg(k order by k), '{}')
      into v_changed_all
      from jsonb_object_keys(v_before) k;
  else
    v_action := 'update';
    select coalesce(array_agg(k order by k), '{}')
      into v_changed_all
      from jsonb_object_keys(v_after) k
     where (v_after -> k) is distinct from (v_before -> k);

    if cardinality(v_changed_all) = 0 then
      if tg_op = 'DELETE' then return old; else return new; end if;
    end if;

    -- Soft delete mapping
    if r.soft_delete_column is not null
       and r.soft_delete_column = any(v_changed_all) then
      if coalesce((v_old ->> r.soft_delete_column)::boolean, false) = false
         and coalesce((v_new ->> r.soft_delete_column)::boolean, false) = true then
        v_action := 'delete';
      elsif coalesce((v_old ->> r.soft_delete_column)::boolean, false) = true
         and coalesce((v_new ->> r.soft_delete_column)::boolean, false) = false then
        v_action := 'restore';
      end if;
    end if;
  end if;

  -- Derived columns: when all "requires" columns changed, mark rule columns
  if r.derived_rule is not null
     and cardinality(v_changed_all) > 0
     and jsonb_typeof(r.derived_rule -> 'requires') = 'array' then
    v_rule_ok := true;
    for v_k in select jsonb_array_elements_text(r.derived_rule -> 'requires') loop
      if not (v_k = any(v_changed_all)) then
        v_rule_ok := false;
        exit;
      end if;
    end loop;

    if v_rule_ok and jsonb_typeof(r.derived_rule -> 'columns') = 'array' then
      select coalesce(array_agg(x), '{}')
        into v_tmp
        from jsonb_array_elements_text(r.derived_rule -> 'columns') x
       where x = any(v_changed_all);
      v_derived := coalesce(v_tmp, '{}');
    end if;
  end if;

  select coalesce(array_agg(k order by k), '{}')
    into v_changed
    from unnest(v_changed_all) k
   where not (k = any(v_derived));

  -- Build the diff payload
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'field',   k,
             'before',  case when v_before is null then null else v_before -> k end,
             'after',   case when v_after  is null then null else v_after  -> k end,
             'type',    case jsonb_typeof(coalesce(v_after -> k, v_before -> k))
                          when 'number'  then 'number'
                          when 'boolean' then 'boolean'
                          when 'array'   then 'json'
                          when 'object'  then 'json'
                          else 'text'
                        end,
             'derived',   k = any(v_derived),
             'sensitive', k = any(r.sensitive_columns)
           ) order by k
         ), '[]'::jsonb)
    into v_changes
    from unnest(v_changed_all) k;

  v_pk := coalesce(v_after ->> r.pk_column, v_before ->> r.pk_column);

  -- Entity label (snapshot, survives later renames/deletes)
  if r.label_columns is not null and cardinality(r.label_columns) > 0 then
    select string_agg(val, ' · ' order by ord)
      into v_label
      from (
        select coalesce(v_new ->> c, v_old ->> c) as val,
               ord
          from unnest(r.label_columns) with ordinality as t(c, ord)
      ) s
     where val is not null and val <> '';
  end if;

  if v_label is null then
    v_label := v_pk;
  end if;

  -- Deep link
  v_href := r.href_template;
  if v_href is not null then
    for v_k in select jsonb_object_keys(coalesce(v_new, v_old)) loop
      v_href := replace(v_href, '{' || v_k || '}',
                        coalesce(v_new ->> v_k, v_old ->> v_k, ''));
    end loop;
  end if;

  -- Actor: JWT -> app GUC
  v_actor_id := auth.uid();
  if v_actor_id is null then
    begin
      v_actor_id := nullif(current_setting('app.actor_id', true), '')::uuid;
    exception when others then
      v_actor_id := null;
    end;
  end if;

  if v_actor_id is not null then
    if to_regclass('public.profiles') is not null then
      select u.email, u.role, u.company, u.cost_code,
             coalesce(p.full_name, u.email)
        into v_actor_email, v_actor_role, v_actor_company, v_actor_cost_code, v_actor_name
        from public.users u
        left join public.profiles p on p.id = u.id
       where u.id = v_actor_id;
    else
      select u.email, u.role, u.company, u.cost_code, u.email
        into v_actor_email, v_actor_role, v_actor_company, v_actor_cost_code, v_actor_name
        from public.users u
       where u.id = v_actor_id;
    end if;
  end if;

  begin
    v_headers := coalesce(
      nullif(current_setting('request.headers', true), ''),
      '{}'
    )::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;

  v_ip := v_headers ->> 'x-forwarded-for';
  v_ua := v_headers ->> 'user-agent';

  v_source := case when pg_trigger_depth() > 1 then 'db_trigger' else 'app' end;

  -- Human summary (max 4 fields). Complex values are described, never dumped.
  select string_agg(
           initcap(replace(k, '_', ' ')) || ': ' ||
           case
             when jsonb_typeof(coalesce(v_after -> k, v_before -> k)) = 'array'
               then 'updated (' || jsonb_array_length(coalesce(v_after -> k, v_before -> k)) || ' items)'
             when jsonb_typeof(coalesce(v_after -> k, v_before -> k)) = 'object'
               then 'updated'
             when left(coalesce(v_after ->> k, v_before ->> k, ''), 1) in ('{', '[')
               then 'updated'
             when jsonb_typeof(coalesce(v_after -> k, v_before -> k)) = 'boolean'
               then case
                      when (v_before ->> k) is null then '—'
                      when (v_before ->> k)::boolean then 'Yes'
                      else 'No'
                    end
                    || ' → ' ||
                    case
                      when (v_after ->> k) is null then '—'
                      when (v_after ->> k)::boolean then 'Yes'
                      else 'No'
                    end
             else coalesce(v_before ->> k, '—') || ' → ' || coalesce(v_after ->> k, '—')
           end,
           '; ' order by k
         )
    into v_summary
    from (select k from unnest(v_changed) k limit 4) s;

  if cardinality(v_changed) > 4 then
    v_summary := coalesce(v_summary, '') || ' …';
  end if;

  v_summary := left(v_summary, 500);

  perform public.audit_append_event(
    p_action          => v_action,
    p_action_family   => 'data_change',
    p_module          => r.module,
    p_submodule       => r.submodule,
    p_entity_table    => tg_table_name,
    p_entity_pk       => v_pk,
    p_entity_label    => v_label,
    p_entity_href     => v_href,
    p_summary         => v_summary,
    p_changed_fields  => v_changed,
    p_derived_fields  => v_derived,
    p_changes         => v_changes,
    p_actor_id        => v_actor_id,
    p_actor_email     => v_actor_email,
    p_actor_name      => v_actor_name,
    p_actor_role      => v_actor_role,
    p_actor_company   => v_actor_company,
    p_actor_cost_code => v_actor_cost_code,
    p_source          => v_source,
    p_page_url        => v_headers ->> 'referer',
    p_ip              => v_ip,
    p_user_agent      => v_ua,
    p_reason          => null,
    p_request_id      => null
  );

  if tg_op = 'DELETE' then return old; else return new; end if;

exception when others then
  -- Audit must never break the business transaction.
  raise warning 'audit_log_change failed on %.%: %',
    tg_table_schema, tg_table_name, sqlerrm;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- Registry helpers
-- ----------------------------------------------------------------------------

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
    derived_rule, aliases, enabled, retention_days, updated_at
  ) values (
    'public', p_table, p_module, p_submodule, p_label,
    p_pk, coalesce(p_label_columns, '{}'), p_href,
    coalesce(p_ignored, '{updated_at}'), coalesce(p_sensitive, '{}'), p_soft_delete,
    p_derived_rule, coalesce(p_aliases, '{}'), true, p_retention, now()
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

create or replace function public.audit_disable_table(p_table text)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.audit_entity_registry
     set enabled = false, updated_at = now()
   where table_schema = 'public' and table_name = p_table;

  if to_regclass(format('public.%I', p_table)) is not null then
    execute format('drop trigger if exists audit_trg on public.%I', p_table);
  end if;
end;
$$;

create or replace function public.audit_disable_all()
returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select table_name from public.audit_entity_registry where enabled
  loop
    perform public.audit_disable_table(r.table_name);
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.audit_canonical_changes(jsonb) from public;
revoke all on function public.audit_event_canonical(
  text, timestamptz, uuid, text, text, text, text, text, text, text, text, text, text, text, text, jsonb
) from public;
revoke all on function public.audit_log_change() from public;
revoke all on function public.audit_enable_table(
  text, text, text, text, text, text[], text, text[], text[], text, jsonb, text[], integer
) from public;
revoke all on function public.audit_disable_table(text) from public;

-- ----------------------------------------------------------------------------
-- Auth / access events (the only app-code hook)
-- ----------------------------------------------------------------------------

create or replace function public.audit_log_access(
  p_action     text,
  p_user_id    uuid default null,
  p_email      text default null,
  p_ip         text default null,
  p_user_agent text default null,
  p_summary    text default null,
  p_page_url   text default null
)
returns bigint
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_actor_id uuid := case
    when p_action = 'login_failed' then p_user_id
    else coalesce(p_user_id, auth.uid())
  end;
  v_actor_email text;
  v_actor_name text;
  v_actor_role text;
  v_actor_company text;
  v_actor_cost_code text;
  v_headers  jsonb := '{}'::jsonb;
  v_summary  text;
begin
  if v_actor_id is not null then
    if to_regclass('public.profiles') is not null then
      select u.email, u.role, u.company, u.cost_code,
             coalesce(p.full_name, u.email)
        into v_actor_email, v_actor_role, v_actor_company, v_actor_cost_code, v_actor_name
        from public.users u
        left join public.profiles p on p.id = u.id
       where u.id = v_actor_id;
    else
      select u.email, u.role, u.company, u.cost_code, u.email
        into v_actor_email, v_actor_role, v_actor_company, v_actor_cost_code, v_actor_name
        from public.users u
       where u.id = v_actor_id;
    end if;
  end if;

  begin
    v_headers := coalesce(
      nullif(current_setting('request.headers', true), ''),
      '{}'
    )::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;

  v_summary := coalesce(
    p_summary,
    case p_action
      when 'login'        then 'Signed in'
      when 'logout'       then 'Signed out'
      when 'login_failed' then 'Failed sign-in'
      when 'signup'       then 'Account created'
      when 'password_change' then 'Password changed'
      when 'password_reset'  then 'Password reset requested'
      when 'user_created'    then 'User created'
      else p_action
    end
  );

  return public.audit_append_event(
    p_action          => p_action,
    p_action_family   => 'access',
    p_module          => 'auth',
    p_submodule       => 'auth',
    p_entity_table    => 'users',
    p_entity_pk       => v_actor_id::text,
    p_entity_label    => coalesce(p_email, v_actor_email),
    p_entity_href     => null,
    p_summary         => v_summary,
    p_changed_fields  => '{}',
    p_derived_fields  => '{}',
    p_changes         => '[]'::jsonb,
    p_actor_id        => v_actor_id,
    p_actor_email     => coalesce(p_email, v_actor_email),
    p_actor_name      => v_actor_name,
    p_actor_role      => v_actor_role,
    p_actor_company   => v_actor_company,
    p_actor_cost_code => v_actor_cost_code,
    p_source          => 'app',
    p_page_url        => p_page_url,
    p_ip              => coalesce(p_ip, v_headers ->> 'x-forwarded-for'),
    p_user_agent      => coalesce(p_user_agent, v_headers ->> 'user-agent'),
    p_reason          => null,
    p_request_id      => null
  );
end;
$$;

revoke all on function public.audit_log_access(text, uuid, text, text, text, text, text) from public;
grant execute on function public.audit_log_access(text, uuid, text, text, text, text, text)
  to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Verification + maintenance
-- ----------------------------------------------------------------------------

create or replace function public.audit_verify_chain(
  p_limit integer default 10000,
  p_from_id bigint default null
)
returns table (event_id bigint, problem text)
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  r       record;
  v_prev  text := null;
  v_seen  boolean := false;
  v_changes jsonb;
  v_hash  text;
begin
  for r in
    select *
      from public.audit_events
     where p_from_id is null or id >= p_from_id
     order by id
     limit p_limit
  loop
    -- Linkage is checked from the second retained event onward. The first
    -- retained event may legitimately point at a pruned predecessor.
    if v_seen and r.prev_hash is distinct from v_prev then
      event_id := r.id;
      problem := 'prev_hash mismatch';
      return next;
      return;
    end if;

    select jsonb_agg(
             jsonb_build_object(
               'field',  c.field_name,
               'before', c.before_value,
               'after',  c.after_value
             ) order by c.field_name
           )
      into v_changes
      from public.audit_event_changes c
     where c.event_id = r.id;

    v_hash := encode(
      digest(
        public.audit_event_canonical(
          r.prev_hash, r.occurred_at, r.actor_id, r.actor_email, r.actor_name,
          r.actor_role, r.action, r.action_family, r.module, r.submodule,
          r.entity_table, r.entity_pk, r.entity_label, r.summary, r.source,
          v_changes
        ),
        'sha256'
      ),
      'hex'
    );

    if v_hash <> r.row_hash then
      event_id := r.id;
      problem := 'row_hash mismatch';
      return next;
      return;
    end if;

    v_prev := r.row_hash;
    v_seen := true;
  end loop;
end;
$$;

create materialized view if not exists public.audit_daily_rollup as
select
  date_trunc('day', occurred_at) as day,
  module,
  action,
  action_family,
  coalesce(actor_id, '00000000-0000-0000-0000-000000000000'::uuid) as actor_id,
  actor_role,
  count(*) as events,
  count(distinct entity_table || ':' || coalesce(entity_pk, '')) as entities
from public.audit_events
group by 1, 2, 3, 4, 5, 6;

create unique index if not exists audit_daily_rollup_uk
  on public.audit_daily_rollup (day, module, action, action_family, actor_id, actor_role);

create or replace function public.refresh_audit_rollup()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    refresh materialized view concurrently public.audit_daily_rollup;
  exception when others then
    refresh materialized view public.audit_daily_rollup;
  end;
end;
$$;

create or replace function public.audit_prune(p_before timestamptz default now() - interval '730 days')
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n bigint;
begin
  delete from public.audit_events where occurred_at < p_before;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.audit_prune(timestamptz) from public;
revoke all on function public.refresh_audit_rollup() from public;
revoke all on function public.audit_disable_all() from public;

-- ----------------------------------------------------------------------------
-- RLS: audit data is append-only for clients, readable by allowed roles.
-- ----------------------------------------------------------------------------

create or replace function public.audit_can_read()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.users u
     where u.id = auth.uid()
       and trim(lower(coalesce(u.role, ''))) in (
         'admin', 'fleet manager', 'fleet_manager', 'office',
         'fc', 'call centre', 'cost centre'
       )
  );
$$;

grant execute on function public.audit_can_read() to authenticated;

alter table public.audit_events enable row level security;
alter table public.audit_event_changes enable row level security;
alter table public.audit_entity_registry enable row level security;

drop policy if exists audit_events_read on public.audit_events;
create policy audit_events_read on public.audit_events
  for select to authenticated
  using (public.audit_can_read());

drop policy if exists audit_changes_read on public.audit_event_changes;
create policy audit_changes_read on public.audit_event_changes
  for select to authenticated
  using (public.audit_can_read());

drop policy if exists audit_registry_read on public.audit_entity_registry;
create policy audit_registry_read on public.audit_entity_registry
  for select to authenticated
  using (public.audit_can_read());

revoke all on public.audit_events from anon, authenticated;
revoke all on public.audit_event_changes from anon, authenticated;
revoke all on public.audit_entity_registry from anon, authenticated;

grant select on public.audit_events to authenticated;
grant select on public.audit_event_changes to authenticated;
grant select on public.audit_entity_registry to authenticated;

revoke all on public.audit_daily_rollup from anon, authenticated;
grant select on public.audit_daily_rollup to authenticated;

-- ----------------------------------------------------------------------------
-- Seed coverage. audit_enable_table skips tables that do not exist, so this
-- is safe across environments with schema drift.
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select * from (values
      -- Fleet
      ('trips', 'fleet', 'Trip', 'id', 'load-plan',
        '{trip_id,origin,destination}'::text[], '/load-plan',
        '{updated_at,route_points,clientdetails,client_details,costcentre}'::text[],
        '{}'::text[], null::text, null::jsonb, '{trip,loads}'::text[]),
      ('routes', 'fleet', 'Route', 'id', 'load-plan',
        '{order_number}'::text[], null,
        '{updated_at,route_geometry,route_data}'::text[],
        '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('drivers', 'fleet', 'Driver', 'id', 'drivers',
        '{first_name,surname,driver_code}'::text[], '/drivers',
        '{updated_at}'::text[], '{id_or_passport_number}'::text[], 'deleted'::text,
        null::jsonb, '{}'::text[]),
      ('drivers_maysene', 'workshop', 'Driver', 'id', 'workshop/drivers',
        '{first_name,surname}'::text[], null,
        '{updated_at}'::text[], '{id_or_passport_number}'::text[], 'deleted'::text,
        null::jsonb, '{}'::text[]),
      ('drivers_maysenee', 'workshop', 'Driver', 'id', 'workshop/drivers',
        '{first_name,surname}'::text[], null,
        '{updated_at}'::text[], '{id_or_passport_number}'::text[], 'deleted'::text,
        null::jsonb, '{}'::text[]),
      ('vehiclesc', 'fleet', 'Vehicle', 'id', 'vehicles',
        '{registration_no,fleet_number,make,model}'::text[], '/vehicles/{id}',
        '{updated_at}'::text[], '{}'::text[], 'vehicle_deleted'::text,
        null::jsonb, '{vehicles}'::text[]),
      ('clients', 'fleet', 'Client', 'id', 'clients',
        '{company_name,contact_person}'::text[], '/fleetManager/clients/{id}',
        '{updated_at}'::text[], '{}'::text[], null::text,
        null::jsonb, '{client}'::text[]),
      ('stop_points', 'fleet', 'Stop Point', 'id', 'stop-points',
        '{name,address}'::text[], '/fleetManager/stop-points/{id}',
        '{updated_at,polygon,coordinates}'::text[], '{}'::text[], null::text,
        null::jsonb, '{}'::text[]),
      ('inspections', 'fleet', 'Inspection', 'id', 'inspections',
        '{registration_no,inspection_type}'::text[], '/fleetManager/inspections/{id}',
        '{updated_at,items,checklist}'::text[], '{}'::text[], null::text,
        null::jsonb, '{}'::text[]),
      ('defects', 'fleet', 'Defect', 'id', 'inspections',
        '{defect_name,defect_category}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('cost_centers', 'fleet', 'Cost Centre', 'id', null,
        '{name,cost_code}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{cost_centres}'::text[]),
      ('breakdown_cost_centers', 'fleet', 'Cost Centre Link', 'id', null,
        '{}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('subcontractor', 'fleet', 'Subcontractor', 'id', 'subcontractors',
        '{name,email}'::text[], '/fleetManager/subcontractors',
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      -- Jobs / dispatch
      ('job_assignments', 'fleet', 'Job Assignment', 'id', 'jobs',
        '{job_id,status}'::text[], '/jobsFleet/{id}',
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{assignements}'::text[]),
      ('job_allocation', 'fleet', 'Job Allocation', 'id', 'jobs',
        '{job_id,subcontractor_id}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('job_allocations', 'workshop', 'Job Allocation', 'id', 'admin/sublets',
        '{job_card_id,sublet_id}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('workshop_job', 'workshop', 'Job Card', 'id', 'jobWorkShop',
        '{jobid_workshop,registration_no}'::text[], '/workshop/jobWorkShop/{id}',
        '{updated_at,photos,approval_history}'::text[], '{}'::text[], null::text,
        '{"requires":["workflow_status"],"columns":["status"]}'::jsonb, '{}'::text[]),
      ('workshop_assign', 'workshop', 'Workshop Assignment', 'id', 'jobWorkShop',
        '{job_id,workshop_id}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('workshop_assignments', 'workshop', 'Workshop Assignment', 'id', 'jobs',
        '{job_id,workshop_id}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('job_line_items', 'workshop', 'Job Line Item', 'id', 'jobWorkShop',
        '{description}'::text[], null,
        '{updated_at,photos}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('rejected_jobs', 'workshop', 'Rejected Job', 'id', 'jobs',
        '{registration_no,rejection_reason}'::text[], null,
        '{updated_at,job_data}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      -- Inventory / procurement
      ('parts', 'inventory', 'Part', 'id', 'stock-levels',
        '{item_code,description}'::text[], '/workshop/inventory/stock-levels',
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('workshop_jobpart', 'workshop', 'Job Parts', 'id', 'jobWorkShop',
        '{job_id}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('suppliers', 'inventory', 'Supplier', 'id', 'admin/suppliers',
        '{name,email}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('parts_orders', 'inventory', 'Parts Order', 'id', 'admin/suppliers',
        '{supplier_id,status}'::text[], null,
        '{updated_at,parts_data}'::text[], '{}'::text[], null::text, null::jsonb, '{part_orders}'::text[]),
      ('sublets', 'inventory', 'Sublet', 'id', 'admin/sublets',
        '{name,description}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('once_offparts', 'inventory', 'Once-off Part', 'id', 'stock-levels',
        '{item_code,description}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{once_off_parts}'::text[]),
      -- People
      ('technicians_maysene', 'workshop', 'Technician', 'id', 'callcenter/technician',
        '{name,email}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('technicians', 'workshop', 'Technician', 'id', 'callcenter/technician',
        '{name,email}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('users', 'users', 'User', 'id', 'userManagement',
        '{email,role}'::text[], null,
        '{updated_at,permissions}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('profiles', 'users', 'Profile', 'id', null,
        '{full_name,email}'::text[], null,
        '{updated_at,permissions}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      -- Finance
      ('quotations_maysene', 'finance', 'Quotation', 'id', 'ccenter',
        '{quotation_number,client_name}'::text[], '/workshop/ccenter/{id}',
        '{updated_at,items}'::text[], '{}'::text[], null::text, null::jsonb, '{quotations}'::text[]),
      ('invoices', 'finance', 'Invoice', 'id', null,
        '{invoice_number,client_name}'::text[], null,
        '{updated_at,items}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('client_quotes', 'finance', 'Client Quote', 'id', null,
        '{}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('payments', 'finance', 'Payment', 'id', null,
        '{}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('stock_payments', 'finance', 'Stock Payment', 'id', null,
        '{}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      -- Workshop registrations / documents / tools
      ('workshop', 'workshop', 'Workshop', 'id', 'internalWorkshop',
        '{work_name,trading_name}'::text[], null,
        '{updated_at}'::text[], '{bank_name,account_no,bank_letter}'::text[], null::text,
        null::jsonb, '{}'::text[]),
      ('workshop_documents', 'workshop', 'Workshop Document', 'id', null,
        '{name}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('workshop_tools', 'workshop', 'Workshop Tool', 'id', null,
        '{name}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      -- Drift aliases that may be real tables; audit_enable_table skips views
      ('vehicles', 'fleet', 'Vehicle', 'id', 'vehicles',
        '{registration_no,fleet_number}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('client', 'fleet', 'Client', 'id', 'clients',
        '{company_name,contact_person}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('assignements', 'fleet', 'Job Assignment', 'id', 'jobs',
        '{job_id,status}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('once_off_parts', 'inventory', 'Once-off Part', 'id', 'stock-levels',
        '{part_name,part_number}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('part_orders', 'inventory', 'Parts Order', 'id', 'admin/suppliers',
        '{}'::text[], null, '{updated_at,parts_data}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('quotations', 'finance', 'Quotation', 'id', 'ccenter',
        '{}'::text[], null, '{updated_at,items}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('categories', 'inventory', 'Category', 'id', null,
        '{name}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('capabilities', 'users', 'Capability', 'id', null,
        '{name}'::text[], null, '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      -- Reference
      ('inspection_templates', 'fleet', 'Inspection Template', 'id', 'settings',
        '{type}'::text[], null,
        '{updated_at,structure}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('company', 'system', 'Company', 'id', null,
        '{name}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('vehicle_brands', 'system', 'Vehicle Brand', 'id', null,
        '{name}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[]),
      ('inventory_categories', 'inventory', 'Inventory Category', 'id', null,
        '{name}'::text[], null,
        '{updated_at}'::text[], '{}'::text[], null::text, null::jsonb, '{}'::text[])
    ) as t(tbl, module, label, pk, submodule, label_cols, href, ignored, sensitive,
           soft_del, derived_rule, aliases)
  loop
    perform public.audit_enable_table(
      p_table         => r.tbl,
      p_module        => r.module,
      p_label         => r.label,
      p_pk            => r.pk,
      p_submodule     => r.submodule,
      p_label_columns => r.label_cols,
      p_href          => r.href,
      p_ignored       => r.ignored,
      p_sensitive     => r.sensitive,
      p_soft_delete   => r.soft_del,
      p_derived_rule  => r.derived_rule,
      p_aliases       => r.aliases
    );
  end loop;
end;
$$;
