-- Read-only report functions that power the in-app management assistant.
-- The assistant (Edge Function `assistant`) exposes these as Claude tools; it
-- NEVER runs free SQL. All functions are SECURITY DEFINER + read-only and return
-- jsonb. Region scope excludes non-sales buckets. Timezone: Asia/Riyadh.

-- Helper: active reps (one row per rep) within real sales regions.
create or replace view public._assistant_active_reps as
  select r.id, r.name, reg.name as region, reg.id as region_id
  from public.representatives r
  join public.regions reg on reg.id = r.region_id
  where coalesce(r.is_active, true) = true
    and reg.name not in ('المنطقة الغربية','مركز مبيعات');

-- 1) Daily-entry coverage: who entered on a given day (default = yesterday Riyadh)
--    + 7-day coverage counts. Reps with several regions count once by name.
create or replace function public.report_daily_entries(p_date date default null)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with d as (select coalesce(p_date, (now() at time zone 'Asia/Riyadh')::date - 1) as day),
  names as (
    select name, string_agg(distinct region, '، ') as regions
    from _assistant_active_reps group by name),
  tot as (select count(*) n from names),
  entered as (
    select distinct a.name from _assistant_active_reps a
    join daily_entries de on de.rep_id=a.id and de.entry_date=(select day from d)),
  missing as (
    select n.name, n.regions from names n
    where not exists (select 1 from entered e where e.name=n.name)),
  cov as (
    select de.entry_date,
           count(distinct a.name) as entered,
           (select n from tot) as total
    from daily_entries de join _assistant_active_reps a on a.id=de.rep_id
    where de.entry_date >= ((now() at time zone 'Asia/Riyadh')::date - 7)
    group by de.entry_date order by de.entry_date desc)
  select jsonb_build_object(
    'date', (select day from d),
    'total_reps', (select n from tot),
    'entered_count', (select count(*) from entered),
    'missing', coalesce((select jsonb_agg(jsonb_build_object('name',name,'regions',regions) order by name) from missing),'[]'::jsonb),
    'coverage', coalesce((select jsonb_agg(jsonb_build_object('date',entry_date,'entered',entered,'total',total)) from cov),'[]'::jsonb)
  );
$$;

-- 2) Targets vs achieved for a month (default = current Riyadh month).
create or replace function public.report_targets(p_year int default null, p_month int default null)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with ym as (select coalesce(p_year, extract(year from (now() at time zone 'Asia/Riyadh'))::int) y,
                     coalesce(p_month, extract(month from (now() at time zone 'Asia/Riyadh'))::int) m),
  ach as (select rep_id, sum(daily_sales) sales, sum(daily_collection) coll, sum(daily_returns) rets
          from daily_entries, ym where year=ym.y and month=ym.m group by rep_id),
  rows as (
    select a.name, a.region,
           coalesce(t.target_sales,0) tgt_sales, coalesce(ac.sales,0) ach_sales,
           coalesce(ac.rets,0) returns,
           coalesce(t.target_collection,0) tgt_coll, coalesce(ac.coll,0) ach_coll
    from _assistant_active_reps a
    left join ach ac on ac.rep_id=a.id
    left join monthly_targets t on t.rep_id=a.id and t.year=(select y from ym) and t.month=(select m from ym))
  select jsonb_build_object(
    'year',(select y from ym),'month',(select m from ym),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'rep',name,'region',region,
        'target_sales',round(tgt_sales),'achieved_sales',round(ach_sales),'returns',round(returns),
        'target_collection',round(tgt_coll),'achieved_collection',round(ach_coll),
        'sales_pct', case when tgt_sales>0 then round(100*ach_sales/tgt_sales) else null end,
        'collection_pct', case when tgt_coll>0 then round(100*ach_coll/tgt_coll) else null end
      ) order by tgt_sales desc) from rows),'[]'::jsonb),
    'totals', (select jsonb_build_object(
        'target_sales',round(sum(tgt_sales)),'achieved_sales',round(sum(ach_sales)),
        'target_collection',round(sum(tgt_coll)),'achieved_collection',round(sum(ach_coll))) from rows)
  );
$$;

-- 3) Debt per region: total + aging buckets + over-90 + customers with debt.
--    Includes ALL sales regions (even exclude_from_debt ones) and flags them.
create or replace function public.report_region_debts()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with g as (
    select reg.name region, coalesce(reg.exclude_from_debt,false) excluded,
      sum(c.debt_total) total,
      sum(coalesce(c.debt_1_45,0)) d1_45, sum(coalesce(c.debt_over_60,0)) d60,
      sum(coalesce(c.debt_over_90,0)) d90, sum(coalesce(c.debt_over_120,0)) d120,
      sum(coalesce(c.debt_over_150,0)) d150,
      count(*) filter (where coalesce(c.debt_total,0)>0) with_debt
    from customers c join regions reg on reg.id=c.region_id
    where reg.name not in ('المنطقة الغربية','مركز مبيعات')
      and coalesce(c.is_active,true)=true
    group by reg.name, coalesce(reg.exclude_from_debt,false))
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'region',region,'excluded_from_debt',excluded,'total',round(total),
      'aging', jsonb_build_object('d1_45',round(d1_45),'d60',round(d60),'d90',round(d90),'d120',round(d120),'d150',round(d150)),
      'over_90', round(d90+d120+d150),'customers_with_debt',with_debt
      ) order by total desc) from g),'[]'::jsonb),
    'grand_total', (select round(sum(total)) from g),
    'grand_over_90', (select round(sum(d90+d120+d150)) from g)
  );
$$;

-- 4) Customer debts in a region, optional min amount + aging filter
--    (p_aging: 'over90' | 'over120' | 'over150' | null). Capped at 400 rows.
create or replace function public.report_customer_debts(p_region text, p_min numeric default 0, p_aging text default null)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with c as (
    select coalesce(nullif(btrim(cu.customer_name),''),'(بدون اسم)') nm,
      round(cu.debt_total)::int tot,
      round(coalesce(cu.debt_1_45,0))::int a45, round(coalesce(cu.debt_over_60,0))::int a60,
      round(coalesce(cu.debt_over_90,0))::int a90, round(coalesce(cu.debt_over_120,0))::int a120,
      round(coalesce(cu.debt_over_150,0))::int a150,
      (coalesce(cu.debt_over_90,0)+coalesce(cu.debt_over_120,0)+coalesce(cu.debt_over_150,0)) over90
    from customers cu join regions reg on reg.id=cu.region_id
    where reg.name = p_region and coalesce(cu.is_active,true)=true
      and coalesce(cu.debt_total,0) > greatest(p_min,0)
      and case p_aging
            when 'over90' then (coalesce(cu.debt_over_90,0)+coalesce(cu.debt_over_120,0)+coalesce(cu.debt_over_150,0))>0
            when 'over120' then (coalesce(cu.debt_over_120,0)+coalesce(cu.debt_over_150,0))>0
            when 'over150' then coalesce(cu.debt_over_150,0)>0
            else true end)
  select jsonb_build_object(
    'region',p_region,'count',(select count(*) from c),'total',(select coalesce(round(sum(tot)),0) from c),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
       'name',nm,'debt',tot,'d45',a45,'d60',a60,'d90',a90,'d120',a120,'d150',a150,'over90',over90)
       order by tot desc) from (select * from c order by tot desc limit 400) c),'[]'::jsonb)
  );
$$;

-- 5) Pareto for a region: the vital few (cumulative <80%) among customers>min.
create or replace function public.report_pareto(p_region text, p_min numeric default 500)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with base as (
    select coalesce(nullif(btrim(cu.customer_name),''),'(بدون اسم)') nm, cu.debt_total raw,
      round(cu.debt_total)::int tot,
      (coalesce(cu.debt_over_90,0)+coalesce(cu.debt_over_120,0)+coalesce(cu.debt_over_150,0)) over90
    from customers cu join regions reg on reg.id=cu.region_id
    where reg.name=p_region and coalesce(cu.is_active,true)=true and cu.debt_total > greatest(p_min,0)),
  tt as (select sum(raw) t, count(*) n from base),
  ord as (select *, sum(raw) over (order by raw desc, nm rows unbounded preceding) cum,
                 (select t from tt) total from base),
  flagged as (select *, (lag(cum,1,0) over (order by raw desc, nm))/nullif(total,0)*100 prevpct,
                     cum/nullif(total,0)*100 cumpct from ord)
  select jsonb_build_object(
    'region',p_region,'customers',(select n from tt),'total',round((select t from tt)),
    'vital_count',(select count(*) from flagged where prevpct<80),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'name',nm,'debt',tot,'over90',over90,'cum_pct',round(cumpct,1),'vital',(prevpct<80))
      order by raw desc) from flagged),'[]'::jsonb)
  );
$$;

grant execute on function public.report_daily_entries(date) to authenticated, service_role;
grant execute on function public.report_targets(int,int) to authenticated, service_role;
grant execute on function public.report_region_debts() to authenticated, service_role;
grant execute on function public.report_customer_debts(text,numeric,text) to authenticated, service_role;
grant execute on function public.report_pareto(text,numeric) to authenticated, service_role;
grant select on public._assistant_active_reps to authenticated, service_role;
