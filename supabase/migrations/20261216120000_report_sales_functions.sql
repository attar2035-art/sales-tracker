-- Additional read-only report functions for the management assistant:
-- yesterday's sales, and last-week daily sales. Same contract as the other
-- report_* functions (SECURITY DEFINER, read-only, jsonb, Asia/Riyadh,
-- sales-regions only via _assistant_active_reps). The assistant exposes these
-- as Claude tools and NEVER runs free SQL.

-- 6) Sales for a single day (default = yesterday Riyadh): total sales +
--    collection, and a per-rep/region breakdown sorted by sales.
create or replace function public.report_sales_day(p_date date default null)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with d as (select coalesce(p_date, (now() at time zone 'Asia/Riyadh')::date - 1) as day),
  e as (
    select a.name, a.region,
           sum(coalesce(de.daily_sales,0)) sales,
           sum(coalesce(de.daily_collection,0)) coll,
           sum(coalesce(de.daily_returns,0)) rets
    from daily_entries de join _assistant_active_reps a on a.id=de.rep_id
    where de.entry_date = (select day from d)
    group by a.name, a.region)
  select jsonb_build_object(
    'date', (select day from d),
    'total_sales', coalesce((select round(sum(sales)) from e),0),
    'total_collection', coalesce((select round(sum(coll)) from e),0),
    'total_returns', coalesce((select round(sum(rets)) from e),0),
    'reps_with_entry', (select count(*) from e),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
       'rep',name,'region',region,
       'sales',round(sales),'collection',round(coll),'returns',round(rets))
       order by sales desc) from e),'[]'::jsonb)
  );
$$;

-- 7) Last-week sales, day by day (default = last 7 full days ending yesterday
--    Riyadh). One row per day with total sales/collection and reps who entered.
create or replace function public.report_sales_week(p_days int default 7)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with span as (select greatest(coalesce(p_days,7),1) nd),
  bounds as (select ((now() at time zone 'Asia/Riyadh')::date - (select nd from span)) f,
                    ((now() at time zone 'Asia/Riyadh')::date - 1) t),
  e as (
    select de.entry_date d,
           sum(coalesce(de.daily_sales,0)) sales,
           sum(coalesce(de.daily_collection,0)) coll,
           count(distinct a.name) reps
    from daily_entries de join _assistant_active_reps a on a.id=de.rep_id
    where de.entry_date >= (select f from bounds) and de.entry_date <= (select t from bounds)
    group by de.entry_date)
  select jsonb_build_object(
    'from', (select f from bounds), 'to', (select t from bounds),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
       'date',d,'dow',to_char(d,'Dy'),
       'sales',round(sales),'collection',round(coll),'reps',reps)
       order by d desc) from e),'[]'::jsonb),
    'total_sales', coalesce((select round(sum(sales)) from e),0),
    'total_collection', coalesce((select round(sum(coll)) from e),0)
  );
$$;

grant execute on function public.report_sales_day(date) to authenticated, service_role;
grant execute on function public.report_sales_week(int) to authenticated, service_role;
