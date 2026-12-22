-- Store the first room under its public address and stop special-casing two place names.
-- Additive: the previous app keeps using 'itm' until the new one is deployed.
begin;

insert into public.workspaces(slug,name,created_at,location_name,lat,lng)
select 'gangseo',name,created_at,location_name,lat,lng from public.workspaces where slug='itm';

-- Parents come before the tables that reference them.
do $$
declare t text;
begin
 if not exists(select 1 from public.workspaces where slug='gangseo') then raise exception 'Missing itm workspace'; end if;
 foreach t in array array['users','rooms','room_state','restaurants','room_restaurants','spin_history','chat_messages','connections','wheel_sync'] loop
   execute format('insert into public.%I select (jsonb_populate_record(null::public.%I,to_jsonb(r)||jsonb_build_object(''workspace_id'',''gangseo''))).* from public.%I r where workspace_id=''itm''',t,t,t);
 end loop;
end $$;
update public.wheel_sync set peers='[]',active=true where workspace_id='gangseo';

-- Every room now has its place in locations, including the first two.
insert into public.locations(workspace_id,name,lat,lng)
select slug,location_name,lat,lng from public.workspaces
on conflict(workspace_id,name) do nothing;

create or replace function public.wheel_new_at(space text,title text,point jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if btrim(title)='' or length(btrim(point->>'name')) not between 1 and 32 then raise exception 'Invalid workspace'; end if;
 insert into public.workspaces(slug,name,location_name,lat,lng)
 values(space,title,point->>'name',(point->>'lat')::float8,(point->>'lng')::float8);
 insert into public.locations(workspace_id,name,lat,lng) select slug,location_name,lat,lng from public.workspaces where slug=space;
 insert into public.wheel_sync(id,workspace_id,active) values(1,space,true);
 insert into public.rooms(workspace_id,id,radius_km,random_mode,extra) select space,r,1,'all','{}'::jsonb from unnest(array['lunch','coffee','dinner']) r;
 insert into public.room_state(workspace_id,id,angle) select space,id,0 from public.rooms where workspace_id=space;
end $$;
drop function public.wheel_new(text,text);

-- Drop the finished wheel_room migration path, which only knew 'itm'.
drop trigger if exists mirror_for_preview on public.wheel_room;
drop function if exists wheel_private.after_write();
drop function if exists wheel_private.mirror(jsonb,bigint);
drop function if exists wheel_private.activate_itm(bigint);
create or replace function public.wheel_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 raise exception 'Original data archived';
end $$;

drop function public.wheel_apply(text,bigint,jsonb,jsonb,bigint);
create function public.wheel_apply(space text, expected bigint, changes jsonb, packets jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.wheel_sync; t text; cols text; item record; m jsonb:=changes->'meta';
begin
 select * into strict s from public.wheel_sync where workspace_id=space for update;
 if s.revision<>expected or not s.active then return false; end if;

 foreach t in array array['users','rooms','room_state','restaurants','room_restaurants','spin_history','chat_messages','connections'] loop
   if not changes ? t then continue; end if;
   if t in ('room_restaurants','restaurants','connections') then
     execute format('delete from public.%I where workspace_id=$2 and id in (select jsonb_array_elements_text($1))',t) using changes->t->'remove',space;
   end if;
   select string_agg(format('%I=excluded.%I',attname,attname),',') into cols
   from pg_catalog.pg_attribute where attrelid=format('public.%I',t)::regclass and attnum>0 and not attisdropped and attname not in ('id','workspace_id');
   execute format('insert into public.%I select (jsonb_populate_record(null::public.%I,v||jsonb_build_object(''workspace_id'',$2))).* from jsonb_array_elements($1) v on conflict(workspace_id,id) do update set %s',t,t,cols)
     using changes->t->'put',space;
 end loop;
 update public.wheel_sync set migrated_at=coalesce(migrated_at,now()),revision=expected+1,
   catalog_version=coalesce((m->>'catalog_version')::bigint,s.catalog_version),
   peers=coalesce(m->'peers',s.peers),requests=coalesce(m->'requests',s.requests),
   source_meta=coalesce(m->'source_meta',s.source_meta)
 where workspace_id=space;
 for item in select * from jsonb_each(packets) loop
   perform realtime.send(item.value,'room','wheel:'||item.key,true);
 end loop;
 return true;
end $$;
revoke execute on function public.wheel_apply(text,bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.wheel_apply(text,bigint,jsonb,jsonb) to service_role;

-- Rows must name their room and place explicitly.
do $$
declare t text;
begin
 foreach t in array array['users','rooms','room_state','restaurants','room_restaurants','spin_history','chat_messages','connections','wheel_sync'] loop
   execute format('alter table public.%I alter column workspace_id drop default',t);
 end loop;
end $$;
alter table public.workspaces alter column location_name drop default, alter column lat drop default, alter column lng drop default;

notify pgrst, 'reload schema';
commit;
