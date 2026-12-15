-- Audit summary formatting: describe complex values instead of dumping JSON.
-- Applies to future events only. Existing events are formatted by the UI.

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
