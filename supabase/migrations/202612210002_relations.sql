-- Active rows are separate from the original wheel_room snapshot.
create table public.wheel_sync (
 id int primary key check(id=1), active boolean not null default false,
 revision bigint not null default 0, catalog_version bigint not null default 0,
 christmas_meta jsonb not null default '{}', peers jsonb not null default '[]',
 requests jsonb not null default '[]', source_meta jsonb, migrated_at timestamptz
);
insert into public.wheel_sync(id) values (1);
create table public.users (
 id text primary key, device_key text not null unique, name text not null, emoji text not null,
 theme text, extra jsonb not null
);
create table public.rooms (
 id text primary key, radius_km numeric not null check(radius_km between 0 and 2),
 random_mode text not null check(random_mode in ('all','visible')), extra jsonb not null
);
create table public.room_state (
 id text primary key references public.rooms(id), angle double precision not null,
 active_spin jsonb, completed_wheel jsonb
);
create table public.restaurants (
 id text primary key, name text not null, category text, address text, lat double precision,
 lng double precision, source_id text, sort_order int not null, extra jsonb not null
);
create table public.room_restaurants (
 id text primary key, room_id text not null references public.rooms(id),
 restaurant_id text not null references public.restaurants(id) on delete cascade,
 selected boolean not null, excluded boolean not null, selection_order int,
 unique(room_id,restaurant_id)
);
create index room_restaurants_by_place on public.room_restaurants(restaurant_id);
create table public.spin_history (
 id text primary key, room_id text not null references public.rooms(id), restaurant_id text,
 at_ms bigint not null, sort_order int not null, actor jsonb, restaurant jsonb, extra jsonb not null
);
create index history_by_room on public.spin_history(room_id,at_ms desc);
create table public.chat_messages (
 id text primary key, profile_id text, text text not null, at_ms bigint not null,
 sort_order int not null, extra jsonb not null
);
create index chat_by_profile on public.chat_messages(profile_id,at_ms desc);
create table public.connections (
 id text primary key, profile_id text not null references public.users(id),
 connected_at bigint not null, browser text, os text, sort_order int not null, extra jsonb not null
);
create index connections_by_profile on public.connections(profile_id,connected_at desc);
create table public.christmas_items (
 id text primary key, tool text not null, sort_order int not null, extra jsonb not null
);
-- Stage imported public records under a content hash before switching the active version.
create table public.source_restaurants (
 batch text not null, source_id text not null, name text not null, address text not null,
 category text not null, category_code text not null, lat double precision not null,
 lng double precision not null, distance_km double precision not null check(distance_km between 0 and 2),
 primary key(batch,source_id)
);
create index source_nearby on public.source_restaurants(batch,distance_km,source_id);

do $$
declare t text;
begin
 foreach t in array array['users','rooms','room_state','restaurants','room_restaurants','spin_history','chat_messages','connections','christmas_items','source_restaurants','wheel_sync'] loop
   execute format('alter table public.%I enable row level security', t);
   execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
   execute format('grant select, insert, update, delete on public.%I to service_role', t);
 end loop;
end $$;

create function public.wheel_read() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('meta',to_jsonb(s),
  'users',coalesce((select jsonb_agg(t) from public.users t),'[]'::jsonb),
  'rooms',coalesce((select jsonb_agg(t) from public.rooms t),'[]'::jsonb),
  'room_state',coalesce((select jsonb_agg(t) from public.room_state t),'[]'::jsonb),
  'restaurants',coalesce((select jsonb_agg(t) from public.restaurants t),'[]'::jsonb),
  'room_restaurants',coalesce((select jsonb_agg(t) from public.room_restaurants t),'[]'::jsonb),
  'spin_history',coalesce((select jsonb_agg(t) from public.spin_history t),'[]'::jsonb),
  'chat_messages',coalesce((select jsonb_agg(t) from public.chat_messages t),'[]'::jsonb),
  'connections',coalesce((select jsonb_agg(t) from public.connections t),'[]'::jsonb),
  'christmas_items',coalesce((select jsonb_agg(t) from public.christmas_items t),'[]'::jsonb))
 from public.wheel_sync s where id=1
$$;

-- Lock order is always legacy then sync. Old deployments cannot overwrite the backup.
create function public.wheel_guard() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if (select active from public.wheel_sync where id=1 for share) then
   raise exception 'Legacy wheel_room is read only';
 end if;
 return new;
end $$;
create trigger wheel_guard before update or delete on public.wheel_room
for each row execute function public.wheel_guard();

create function public.wheel_apply(expected bigint, changes jsonb, packets jsonb, legacy_revision bigint default null)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.wheel_sync; t text; cols text; item record; m jsonb:=changes->'meta';
begin
 if legacy_revision is not null then
   if (select revision from public.wheel_room where id=1 for update)<>legacy_revision then return false; end if;
 end if;
 select * into strict s from public.wheel_sync where id=1 for update;
 if s.revision<>expected or s.active<>(legacy_revision is null) then return false; end if;
 if m ? 'source_meta' and (select count(*) from public.source_restaurants where batch=m#>>'{source_meta,sha256}')<>(m#>>'{source_meta,count}')::int then
   raise exception 'Incomplete source upload';
 end if;
 foreach t in array array['users','rooms','room_state','restaurants','room_restaurants','spin_history','chat_messages','connections','christmas_items'] loop
   if not changes ? t then continue; end if;
   if t in ('room_restaurants','restaurants','connections','christmas_items') then
     execute format('delete from public.%I where id in (select jsonb_array_elements_text($1))',t) using changes->t->'remove';
   end if;
   select string_agg(format('%I=excluded.%I',attname,attname),',') into cols
   from pg_catalog.pg_attribute where attrelid=format('public.%I',t)::regclass and attnum>0 and not attisdropped and attname<>'id';
   execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I,$1) on conflict(id) do update set %s',t,t,cols)
     using changes->t->'put';
 end loop;
 update public.wheel_sync set active=true, migrated_at=coalesce(migrated_at,now()),revision=expected+1,
   catalog_version=coalesce((m->>'catalog_version')::bigint,s.catalog_version),
   christmas_meta=coalesce(m->'christmas_meta',s.christmas_meta),
   peers=coalesce(m->'peers',s.peers),requests=coalesce(m->'requests',s.requests),
   source_meta=coalesce(m->'source_meta',s.source_meta)
 where id=1;
 for item in select * from jsonb_each(packets) loop
   perform realtime.send(item.value,'room','wheel:'||item.key,true);
 end loop;
 return true;
end $$;
revoke execute on function public.wheel_read(),public.wheel_guard(),public.wheel_apply(bigint,jsonb,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.wheel_read(),public.wheel_guard(),public.wheel_apply(bigint,jsonb,jsonb,bigint) to service_role;
