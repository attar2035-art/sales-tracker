-- Make reconcile_unmatched_visits safe to call multiple times within one transaction.
-- The per-row trigger on customers calls it once per changed row; during a bulk region
-- move (e.g. merging جده واحد into جده) the fixed-name temp table _rec (ON COMMIT DROP)
-- survived between calls in the same transaction, so the 2nd call failed with
-- "relation _rec already exists". Drop the temp table at the start of each call.
create or replace function public.reconcile_unmatched_visits(p_codes text[] default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_dates date[]; v_resolved int;
begin
  drop table if exists _rec;
  create temp table _rec on commit drop as
  select uv.id,
         uv.customer_code as code,
         uv.visit_date,
         uv.result,
         uv.operations_count as ops,
         (select rp.id from public.representatives rp
            where rp.region_id = cu.region_id and coalesce(rp.is_active,true)=true
            order by rp.created_at limit 1) as rep_id
  from public.unmatched_visits uv
  join public.customers cu on cu.customer_code = uv.customer_code
  where uv.resolved_at is null
    and (p_codes is null or uv.customer_code = any(p_codes));

  if not exists (select 1 from _rec where rep_id is not null) then
    return jsonb_build_object('resolved', 0);
  end if;

  insert into public.daily_visits (rep_id, visit_date, customer_code, result, operations_count, source)
  select rep_id, visit_date, code, result, ops, 'visits_file_reconciled'
  from _rec where rep_id is not null
  on conflict (rep_id, customer_code, visit_date) do update
    set result = case when excluded.result='ناجحة' or public.daily_visits.result='ناجحة' then 'ناجحة' else 'غير ناجحة' end,
        operations_count = excluded.operations_count;

  update public.unmatched_visits uv
    set resolved_at = now(), resolved_rep_id = r.rep_id
  from _rec r where uv.id = r.id and r.rep_id is not null;

  select array_agg(distinct visit_date) into v_dates from _rec where rep_id is not null;

  insert into public.daily_entries (rep_id, entry_date, year, month)
  select distinct rep_id, visit_date, extract(year from visit_date)::int, extract(month from visit_date)::int
  from _rec where rep_id is not null
  on conflict (rep_id, entry_date) do nothing;

  update public.daily_entries de set
    total_visits = s.tot, successful_visits = s.ok, updated_at = now()
  from (
    select rep_id, visit_date, count(*)::int tot, count(*) filter (where result='ناجحة')::int ok
    from public.daily_visits where visit_date = any(v_dates)
    group by rep_id, visit_date
  ) s
  where de.rep_id = s.rep_id and de.entry_date = s.visit_date;

  select count(*) into v_resolved from _rec where rep_id is not null;
  return jsonb_build_object('resolved', v_resolved, 'dates', to_jsonb(coalesce(v_dates, array[]::date[])));
end $$;
