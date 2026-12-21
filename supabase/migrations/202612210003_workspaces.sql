-- Partition collaborative data by URL slug. This runs before the first cutover.
create table public.workspaces(
 slug text primary key check(slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
 name text not null check(char_length(name) between 1 and 40),
 created_at timestamptz default now() not null,
 location_name text not null default '강서타워', lat double precision not null default 37.5208140305289 check(lat between -90 and 90),
 lng double precision not null default 126.88903960161 check(lng between -180 and 180)
);
insert into public.workspaces(slug,name) values('itm','GS ITM');
create table public.locations(
 workspace_id text not null references public.workspaces(slug), name text not null check(char_length(name) between 1 and 32),
 lat double precision not null check(lat between -90 and 90),lng double precision not null check(lng between -180 and 180),
 primary key(workspace_id,name)
);
create table public.source_release(id int primary key check(id=1), metadata jsonb);
insert into public.source_release values(1,null);
alter table public.source_restaurants drop constraint source_restaurants_distance_km_check;
drop index public.source_nearby;
alter table public.source_restaurants drop column distance_km;
create index source_bounds on public.source_restaurants(batch,lat,lng);
alter table public.workspaces enable row level security;
alter table public.locations enable row level security;
alter table public.source_release enable row level security;
revoke all on public.workspaces,public.locations,public.source_release from public,anon,authenticated;
grant select,insert,update on public.workspaces,public.locations,public.source_release to service_role;
alter table public.room_restaurants drop constraint room_restaurants_room_id_fkey, drop constraint room_restaurants_restaurant_id_fkey,drop constraint room_restaurants_room_id_restaurant_id_key;
alter table public.room_state drop constraint room_state_id_fkey;
alter table public.spin_history drop constraint spin_history_room_id_fkey;
alter table public.connections drop constraint connections_profile_id_fkey;
alter table public.users drop constraint users_device_key_key;
alter table public.users add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint users_pkey,add primary key(workspace_id,id);
alter table public.rooms add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint rooms_pkey,add primary key(workspace_id,id);
alter table public.room_state add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint room_state_pkey,add primary key(workspace_id,id);
alter table public.restaurants add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint restaurants_pkey,add primary key(workspace_id,id);
alter table public.room_restaurants add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint room_restaurants_pkey,add primary key(workspace_id,id);
alter table public.spin_history add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint spin_history_pkey,add primary key(workspace_id,id);
alter table public.chat_messages add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint chat_messages_pkey,add primary key(workspace_id,id);
alter table public.connections add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint connections_pkey,add primary key(workspace_id,id);
alter table public.christmas_items add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint christmas_items_pkey,add primary key(workspace_id,id);
alter table public.wheel_sync add column workspace_id text not null default 'itm' references public.workspaces(slug),drop constraint wheel_sync_pkey,add primary key(workspace_id,id);
alter table public.users add unique(workspace_id,device_key);
alter table public.room_restaurants add unique(workspace_id,room_id,restaurant_id),
 add foreign key(workspace_id,room_id) references public.rooms(workspace_id,id),
 add foreign key(workspace_id,restaurant_id) references public.restaurants(workspace_id,id) on delete cascade;
alter table public.room_state add foreign key(workspace_id,id) references public.rooms(workspace_id,id);
alter table public.spin_history add foreign key(workspace_id,room_id) references public.rooms(workspace_id,id);
alter table public.connections add foreign key(workspace_id,profile_id) references public.users(workspace_id,id);
drop function public.wheel_read();
drop function public.wheel_apply(bigint,jsonb,jsonb,bigint);
create or replace function public.wheel_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if (select active from public.wheel_sync where workspace_id='itm' for share) then raise exception 'Original data archived'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create function public.wheel_read(space text) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('meta',to_jsonb(s),'workspace',to_jsonb(w),
  'users',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.users t where workspace_id=space),'[]'::jsonb),
  'rooms',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.rooms t where workspace_id=space),'[]'::jsonb),
  'room_state',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.room_state t where workspace_id=space),'[]'::jsonb),
  'restaurants',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.restaurants t where workspace_id=space),'[]'::jsonb),
  'room_restaurants',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.room_restaurants t where workspace_id=space),'[]'::jsonb),
  'spin_history',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.spin_history t where workspace_id=space),'[]'::jsonb),
  'chat_messages',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.chat_messages t where workspace_id=space),'[]'::jsonb),
  'connections',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.connections t where workspace_id=space),'[]'::jsonb),
  'christmas_items',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.christmas_items t where workspace_id=space),'[]'::jsonb))
 from public.wheel_sync s join public.workspaces w on w.slug=s.workspace_id where workspace_id=space
$$;
create function public.wheel_apply(space text, expected bigint, changes jsonb, packets jsonb, legacy_revision bigint default null)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.wheel_sync; t text; cols text; item record; m jsonb:=changes->'meta';
begin
 if legacy_revision is not null then
   if space<>'itm' then raise exception 'Invalid migration'; end if;
   if (select revision from public.wheel_room where id=1 for update)<>legacy_revision then return false; end if;
 end if;
 select * into strict s from public.wheel_sync where workspace_id=space for update;
 if s.revision<>expected or s.active<>(legacy_revision is null) then return false; end if;

 foreach t in array array['users','rooms','room_state','restaurants','room_restaurants','spin_history','chat_messages','connections','christmas_items'] loop
   if not changes ? t then continue; end if;
   if t in ('room_restaurants','restaurants','connections','christmas_items') then
     execute format('delete from public.%I where workspace_id=$2 and id in (select jsonb_array_elements_text($1))',t) using changes->t->'remove',space;
   end if;
   select string_agg(format('%I=excluded.%I',attname,attname),',') into cols
   from pg_catalog.pg_attribute where attrelid=format('public.%I',t)::regclass and attnum>0 and not attisdropped and attname not in ('id','workspace_id');
   execute format('insert into public.%I select (jsonb_populate_record(null::public.%I,v||jsonb_build_object(''workspace_id'',$2))).* from jsonb_array_elements($1) v on conflict(workspace_id,id) do update set %s',t,t,cols)
     using changes->t->'put',space;
 end loop;
 update public.wheel_sync set active=true, migrated_at=coalesce(migrated_at,now()),revision=expected+1,
   catalog_version=coalesce((m->>'catalog_version')::bigint,s.catalog_version),
   christmas_meta=coalesce(m->'christmas_meta',s.christmas_meta),
   peers=coalesce(m->'peers',s.peers),requests=coalesce(m->'requests',s.requests),
   source_meta=coalesce(m->'source_meta',s.source_meta)
 where workspace_id=space;
 if m ? 'location' then
   update public.workspaces set location_name=m#>>'{location,name}',lat=(m#>>'{location,lat}')::float8,lng=(m#>>'{location,lng}')::float8 where slug=space;
   if (m#>>'{location,name}') not in ('강서타워','원서빌딩') then
     insert into public.locations(workspace_id,name,lat,lng) select slug,location_name,lat,lng from public.workspaces where slug=space
     on conflict(workspace_id,name) do update set lat=excluded.lat,lng=excluded.lng;
   end if;
 end if;
 for item in select * from jsonb_each(packets) loop
   perform realtime.send(item.value,'room','wheel:'||item.key,true);
 end loop;
 return true;
end $$;

create function public.wheel_new(space text,title text) returns void language plpgsql security invoker set search_path='' as $$
begin
 insert into public.workspaces(slug,name) values(space,title);
 insert into public.wheel_sync(id,workspace_id,active,christmas_meta) values(1,space,true,'{"revision":0,"admissionSequence":0}');
 insert into public.rooms(workspace_id,id,radius_km,random_mode,extra) select space,r,1,'all','{}'::jsonb from unnest(array['lunch','coffee','dinner']) r;
 insert into public.room_state(workspace_id,id,angle) select space,id,0 from public.rooms where workspace_id=space;
end $$;
create function public.wheel_nearby(batch_id text,x float8,y float8) returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_array(source_id,name,address,category,category_code,lat,lng)),'[]')
 from public.source_restaurants where batch=batch_id and lat between y-.0181 and y+.0181 and lng between x-.023 and x+.023
 and (sin(radians(lat-y)/2)^2+cos(radians(y))*cos(radians(lat))*sin(radians(lng-x)/2)^2)<=sin(1.0/6371)^2
$$;
create function public.wheel_publish_source(info jsonb) returns void language plpgsql security invoker set search_path='' as $$
begin
 if (info->>'count')::integer<50000 or (select count(*) from public.source_restaurants where batch=info->>'sha256')<>(info->>'count')::int then raise exception 'Incomplete Seoul data'; end if;
 update public.source_release set metadata=info where id=1;
 update public.wheel_sync set revision=revision+1,catalog_version=catalog_version+1;
end $$;
revoke execute on function public.wheel_read(text) from public,anon,authenticated;
grant execute on function public.wheel_read(text) to service_role;
revoke execute on function public.wheel_apply(text,bigint,jsonb,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.wheel_apply(text,bigint,jsonb,jsonb,bigint) to service_role;
revoke execute on function public.wheel_new(text,text) from public,anon,authenticated;
grant execute on function public.wheel_new(text,text) to service_role;
revoke execute on function public.wheel_nearby(text,float8,float8) from public,anon,authenticated;
grant execute on function public.wheel_nearby(text,float8,float8) to service_role;
revoke execute on function public.wheel_publish_source(jsonb) from public,anon,authenticated;
grant execute on function public.wheel_publish_source(jsonb) to service_role;
