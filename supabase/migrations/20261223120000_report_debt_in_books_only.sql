-- Make the in-app assistant's debt reports compute "in-books only":
-- exclude off-book (debt_offbook) and bad/written-off (debt_bad) customers,
-- to match the dashboard's get_company_debt_aging definition. Region scope
-- still excludes non-sales buckets. Read-only, SECURITY DEFINER. Riyadh tz.

-- 3) Debt per region: total + aging buckets + over-90 + customers with debt.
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
      and coalesce(c.debt_offbook,false)=false
      and coalesce(c.debt_bad,false)=false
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

-- 4) Customer debts in a region, optional min amount + aging filter.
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
      and coalesce(cu.debt_offbook,false)=false
      and coalesce(cu.debt_bad,false)=false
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
    where reg.name=p_region and coalesce(cu.is_active,true)=true
      and coalesce(cu.debt_offbook,false)=false
      and coalesce(cu.debt_bad,false)=false
      and cu.debt_total > greatest(p_min,0)),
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
