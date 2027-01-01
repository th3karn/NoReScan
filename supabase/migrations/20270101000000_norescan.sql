begin;
create table public.norescan_devices (
  owner uuid not null references auth.users on delete cascade,
  id text not null, name text not null, platform text not null,
  last_seen timestamptz not null default now(), revoked boolean not null default false,
  primary key(owner,id)
);
create table public.norescan_orders (
  id uuid primary key default gen_random_uuid(), owner uuid not null references auth.users on delete cascade,
  provider text not null check(provider in ('stripe','paddle','razorpay')),
  plan text not null check(plan in ('pro','team')), seats int not null check(seats between 1 and 100),
  subscription text, customer text, active boolean not null default false, last_event timestamptz,
  unique(provider,subscription)
);
create table public.norescan_events (
  provider text not null, event_id text not null, order_id uuid references public.norescan_orders on delete cascade,
  received timestamptz not null default now(), primary key(provider,event_id)
);
alter table public.norescan_devices enable row level security;
alter table public.norescan_orders enable row level security;
alter table public.norescan_events enable row level security;
revoke all on public.norescan_devices, public.norescan_orders, public.norescan_events from public,anon,authenticated;
grant select on public.norescan_devices to authenticated;
grant all on public.norescan_devices, public.norescan_orders, public.norescan_events to service_role;
create policy own_devices on public.norescan_devices for select to authenticated using(owner=auth.uid());

create function public.norescan_register(device text,label text,platform_name text)
returns text language plpgsql security definer set search_path='' as $$
declare tier text;
begin
  if auth.uid() is null or length(device) <> 16 or length(label)>255 then raise exception 'Invalid device'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(auth.uid()::text));
  select coalesce(max(plan),'community') into tier from public.norescan_orders where owner=auth.uid() and active;
  insert into public.norescan_devices(owner,id,name,platform) values(auth.uid(),device,label,platform_name)
    on conflict(owner,id) do update set last_seen=now(), name=excluded.name
    where not norescan_devices.revoked;
  if not found then raise exception 'Device revoked'; end if;
  if (select count(*) from public.norescan_devices where owner=auth.uid() and not revoked) >
    (case tier when 'community' then 1 when 'pro' then 3 else 5 end) then raise exception 'Device limit reached'; end if;
  return tier;
end $$;

create function public.norescan_revoke(device text) returns boolean language sql security definer set search_path='' as $$
  update public.norescan_devices set revoked=true where owner=auth.uid() and id=device returning revoked;
$$;
revoke all on function public.norescan_register(text,text,text), public.norescan_revoke(text) from public,anon;
grant execute on function public.norescan_register(text,text,text), public.norescan_revoke(text) to authenticated;

create function public.norescan_apply_event(source text,event_key text,order_key uuid,sub_key text,
  customer_key text,enabled boolean,at_time timestamptz) returns boolean language plpgsql set search_path='' as $$
begin
  perform 1 from public.norescan_orders where id=order_key and provider=source
    and (subscription is null or subscription=sub_key) for update;
  if not found then raise exception 'Unrecognized subscription'; end if;
  insert into public.norescan_events(provider,event_id,order_id) values(source,event_key,order_key)
    on conflict do nothing;
  if not found then return false; end if;
  update public.norescan_orders set subscription=sub_key, customer=coalesce(customer_key,customer),
    active=enabled, last_event=at_time where id=order_key and
    (last_event is null or last_event<at_time or (last_event=at_time and not enabled));
  return true;
end $$;
revoke all on function public.norescan_apply_event(text,text,uuid,text,text,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.norescan_apply_event(text,text,uuid,text,text,boolean,timestamptz) to service_role;
commit;
