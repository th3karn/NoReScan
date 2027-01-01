begin;
create table public.norescan_teams (
  id uuid primary key default gen_random_uuid(), title text not null check(length(title) between 1 and 100),
  owner uuid not null references auth.users on delete cascade,
  seats int not null check(seats between 1 and 100), created_at timestamptz not null default now()
);
create table public.norescan_members (
  team uuid references public.norescan_teams on delete cascade, email text not null,
  member uuid references auth.users on delete cascade, role text not null check(role in ('owner','admin','member','read_only')),
  primary key(team,email), unique(team,member)
);
alter table public.norescan_teams enable row level security;
alter table public.norescan_members enable row level security;
revoke all on public.norescan_teams, public.norescan_members from public,anon,authenticated;

create function public.norescan_team(op text, org uuid default null, title_input text default null,
  capacity int default null, invite_email text default null, invite_role text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  address text;
  workspace public.norescan_teams;
  actor_role text;
  available int;
begin
  select lower(email) into address from auth.users where id=actor and email_confirmed_at is not null;
  if address is null then raise exception 'Verified email required'; end if;
  if op='create' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(actor::text));
    select coalesce(sum(seats),0) into available from public.norescan_orders where owner=actor and active and plan='team';
    if capacity > available - (select coalesce(sum(seats),0) from public.norescan_teams where owner=actor)
      then raise exception 'Insufficient paid seats'; end if;
    insert into public.norescan_teams(owner,title,seats) values(actor,trim(title_input),capacity) returning * into workspace;
    insert into public.norescan_members values(workspace.id,address,actor,'owner');
  else
    select * into strict workspace from public.norescan_teams where id=org for update;
    if op='accept' then
      update public.norescan_members set member=actor where team=org and email=address and member is null;
      if not found then raise exception 'Invitation unavailable'; end if;
    end if;
    select role into strict actor_role from public.norescan_members where team=org and member=actor;
    if op='invite' then
      if actor_role not in ('owner','admin') or invite_role not in ('admin','member','read_only')
        or (actor_role='admin' and invite_role='admin') or position('@' in invite_email)<2
        then raise exception 'Invalid invitation'; end if;
      if (select count(*) from public.norescan_members where team=org) >= workspace.seats or
         not exists(select 1 from public.norescan_orders where owner=workspace.owner and active and plan='team')
        then raise exception 'No available seats'; end if;
      insert into public.norescan_members values(org,lower(trim(invite_email)),null,invite_role);
      return jsonb_build_object('orgId',org,'email',invite_email,'role',invite_role,'status','invited');
    elsif op not in ('accept','config') then raise exception 'Invalid operation';
    end if;
  end if;
  return jsonb_build_object('id',workspace.id,'name',workspace.title,'slug',workspace.id,'ownerId',workspace.owner,
    'plan','team','seatsAllocated',workspace.seats,'createdAt',workspace.created_at);
end $$;
revoke all on function public.norescan_team(text,uuid,text,int,text,text) from public,anon;
grant execute on function public.norescan_team(text,uuid,text,int,text,text) to authenticated;
commit;
