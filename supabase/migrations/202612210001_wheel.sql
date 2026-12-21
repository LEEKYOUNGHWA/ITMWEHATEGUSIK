create table public.wheel_room (
 id integer primary key check (id=1),
 revision bigint not null default 0,
 state jsonb not null default '{}'
);
insert into public.wheel_room(id) values (1);
create table public.wheel_budget (
 id integer primary key check (id=1),
 day date not null default (now() at time zone 'UTC')::date,
 messages integer not null default 0, bytes bigint not null default 0,
 tick timestamptz, burst int not null default 0
);
insert into public.wheel_budget(id) values (1);
alter table public.wheel_room enable row level security;
alter table public.wheel_budget enable row level security;
revoke all on public.wheel_room, public.wheel_budget from public, anon, authenticated;
grant select, update on public.wheel_room,public.wheel_budget to service_role;

create function public.wheel_commit(expected bigint, updated jsonb, packets jsonb)
returns boolean language plpgsql set search_path='' as $$
declare item record;
begin
 update public.wheel_room set state=updated, revision=expected+1 where id=1 and revision=expected;
 if not found then return false; end if;
 for item in select * from jsonb_each(packets) loop
   perform realtime.send(item.value,'room','wheel:'||item.key,true);
 end loop;
 return true;
end $$;

-- One lease covers at most 1 MB of outgoing cursor frames. One private topic per server.
create function public.wheel_cursor(lease boolean, nodes text[], points jsonb)
returns text language plpgsql set search_path='' as $$
declare
 today date := (now() at time zone 'UTC')::date;
 moment timestamptz := date_trunc('second',now());
 n int := cardinality(nodes);
 b public.wheel_budget;
 target text;
begin
 select * into b from public.wheel_budget where id=1 for update;
 if b.day<>today then b.day:=today; b.messages:=0; b.bytes:=0; end if;
 if b.tick is distinct from moment then b.tick:=moment; b.burst:=0; end if;
 if lease then
   if b.bytes>=1000000000 then return 'limit'; end if;
   b.bytes:=b.bytes+1000000;
 else
   if b.messages+2*n>24000 then return 'limit'; end if;
   if n>10 or b.burst+n>10 or octet_length(points::text)>4096 then return 'skip'; end if;
   b.messages:=b.messages+2*n; b.burst:=b.burst+n;
   foreach target in array nodes loop
     perform realtime.send(jsonb_build_object('points',points),'room','wheel:'||target,true);
   end loop;
 end if;
 update public.wheel_budget set day=b.day,messages=b.messages,bytes=b.bytes,tick=b.tick,burst=b.burst where id=1;
 return 'ok';
end $$;
revoke execute on function public.wheel_commit(bigint,jsonb,jsonb), public.wheel_cursor(boolean,text[],jsonb) from public, anon, authenticated;
grant execute on function public.wheel_commit(bigint,jsonb,jsonb), public.wheel_cursor(boolean,text[],jsonb) to service_role;
