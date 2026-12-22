-- Keep an empty array for clients deployed before the tree was retired.
create or replace function public.wheel_read(space text) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('meta',to_jsonb(s),'workspace',to_jsonb(w),
  'users',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.users t where workspace_id=space),'[]'::jsonb),
  'rooms',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.rooms t where workspace_id=space),'[]'::jsonb),
  'room_state',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.room_state t where workspace_id=space),'[]'::jsonb),
  'restaurants',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.restaurants t where workspace_id=space),'[]'::jsonb),
  'room_restaurants',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.room_restaurants t where workspace_id=space),'[]'::jsonb),
  'spin_history',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.spin_history t where workspace_id=space),'[]'::jsonb),
  'chat_messages',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.chat_messages t where workspace_id=space),'[]'::jsonb),
  'connections',coalesce((select jsonb_agg(to_jsonb(t)-'workspace_id') from public.connections t where workspace_id=space),'[]'::jsonb),
  'christmas_items','[]'::jsonb)
 from public.wheel_sync s join public.workspaces w on w.slug=s.workspace_id where workspace_id=space
$$;

create or replace function public.wheel_apply(space text, expected bigint, changes jsonb, packets jsonb, legacy_revision bigint default null)
returns boolean language plpgsql security invoker set search_path='' as $$
declare s public.wheel_sync; t text; cols text; item record; m jsonb:=changes->'meta';
begin
 if legacy_revision is not null then
   if space<>'itm' then raise exception 'Invalid migration'; end if;
   if (select revision from public.wheel_room where id=1 for update)<>legacy_revision then return false; end if;
 end if;
 select * into strict s from public.wheel_sync where workspace_id=space for update;
 if s.revision<>expected or s.active<>(legacy_revision is null) then return false; end if;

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
 update public.wheel_sync set active=true, migrated_at=coalesce(migrated_at,now()),revision=expected+1,
   catalog_version=coalesce((m->>'catalog_version')::bigint,s.catalog_version),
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

create or replace function public.wheel_new(space text,title text) returns void language plpgsql security invoker set search_path='' as $$
begin
 insert into public.workspaces(slug,name) values(space,title);
 insert into public.wheel_sync(id,workspace_id,active) values(1,space,true);
 insert into public.rooms(workspace_id,id,radius_km,random_mode,extra) select space,r,1,'all','{}'::jsonb from unnest(array['lunch','coffee','dinner']) r;
 insert into public.room_state(workspace_id,id,angle) select space,id,0 from public.rooms where workspace_id=space;
end $$;

create or replace function public.wheel_new_at(space text,title text,point jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if btrim(title)='' or length(btrim(point->>'name')) not between 1 and 32 then raise exception 'Invalid workspace'; end if;
 insert into public.workspaces(slug,name,location_name,lat,lng)
 values(space,title,point->>'name',(point->>'lat')::float8,(point->>'lng')::float8);
 insert into public.wheel_sync(id,workspace_id,active) values(1,space,true);
 insert into public.rooms(workspace_id,id,radius_km,random_mode,extra) select space,r,1,'all','{}'::jsonb from unnest(array['lunch','coffee','dinner']) r;
 insert into public.room_state(workspace_id,id,angle) select space,id,0 from public.rooms where workspace_id=space;
 if point->>'name' not in ('강서타워','원서빌딩') then
   insert into public.locations(workspace_id,name,lat,lng) select slug,location_name,lat,lng from public.workspaces where slug=space;
 end if;
end $$;

create or replace function wheel_private.mirror(doc jsonb, rev bigint) returns void
language plpgsql security invoker set search_path='' as $$
declare f jsonb:=doc->'files'; settings jsonb:=f#>'{settings.json,rooms}'; catalog jsonb;
  changes jsonb; current_sync public.wheel_sync;
  previous jsonb;
begin
 select * into strict current_sync from public.wheel_sync where workspace_id='itm' for update;
 if current_sync.active then raise exception 'Already active'; end if;
 select coalesce(f->'restaurants.json',places) into strict catalog from wheel_private.initial_catalog where id=1;
 changes:=jsonb_build_object(
  'meta',jsonb_build_object('catalog_version',coalesce(doc->'version','0'),
    'requests',coalesce(doc->'requests','[]'),'peers','[]'::jsonb),
  'users',(select jsonb_agg(jsonb_build_object('id',v->'id','device_key',k,'name',v->'name','emoji',v->'emoji','theme',v->'theme',
    'extra',v-array['id','name','emoji','theme'])) from jsonb_each(f->'profiles.json') u(k,v)),
  'rooms',(select jsonb_agg(jsonb_build_object('id',r,'radius_km',coalesce(settings->r->'radiusKm','1'),
    'random_mode',coalesce(settings->r->>'randomMode',case when r='dinner' then 'all' else 'visible' end),
    'extra',coalesce(settings->r,'{}')-array['radiusKm','randomMode','selectedIds','angle','activeSpin','completedWheel']))
    from unnest(array['coffee','lunch','dinner']) r),
  'room_state',(select jsonb_agg(jsonb_build_object('id',r,'angle',coalesce(settings->r->'angle','0'),
    'active_spin',settings->r->'activeSpin','completed_wheel',settings->r->'completedWheel'))
    from unnest(array['coffee','lunch','dinner']) r),
  'restaurants',(select jsonb_agg(jsonb_build_object('id',v->'id','name',v->'name','category',v->'category','lat',v->'lat',
    'lng',v->'lng','address',v->'address','source_id',v->'sourceId','sort_order',n-1,
    'extra',v-array['id','name','category','lat','lng','address','sourceId','excluded','room']))
    from jsonb_array_elements(catalog) with ordinality a(v,n)),
  'room_restaurants',(select jsonb_agg(jsonb_build_object('id',r||':'||(v->>'id'),'room_id',r,'restaurant_id',v->'id',
    'excluded',coalesce(v->'excluded','false'),'selected',pos is not null,'selection_order',pos))
    from jsonb_array_elements(catalog) with ordinality a(v,n)
    cross join lateral (select coalesce(v->>'room','lunch') as r) b
    cross join lateral (select case when settings->r->'selectedIds' is null then n-1 else
      (select z-1 from jsonb_array_elements_text(settings->r->'selectedIds') with ordinality c(d,z) where d=v->>'id' limit 1) end pos) e),
  'connections',(select jsonb_agg(jsonb_build_object('id',v->'id','profile_id',k,'connected_at',v->'connectedAt',
    'browser',v->'browser','os',v->'os','sort_order',n-1,'extra',v-array['id','connectedAt','browser','os']))
    from jsonb_each(f->'connections.json') u(k,items) cross join lateral jsonb_array_elements(items) with ordinality a(v,n)),
  'chat_messages',(select jsonb_agg(jsonb_build_object('id',v->'id','profile_id',v->'profileId','text',v->'text',
    'at_ms',v->'at','sort_order',n-1,'extra',v-array['id','profileId','text','at']))
    from jsonb_array_elements(f->'chat.jsonl') with ordinality a(v,n)),
  'spin_history',(select jsonb_agg(jsonb_build_object('id',v->'id','room_id',coalesce(v->>'room','lunch'),'restaurant_id',v->'restaurantId',
    'at_ms',v->'at','actor',v->'actor','restaurant',v->'restaurant','sort_order',n-1,
    'extra',v-array['id','room','restaurantId','at','actor','restaurant']))
    from jsonb_array_elements(f->'history.jsonl') with ordinality a(v,n))
 );
 previous:=public.wheel_read('itm');
 select jsonb_build_object('meta',changes->'meta') || coalesce(jsonb_object_agg(k,jsonb_build_object(
   'put',coalesce((select jsonb_agg(cur) from jsonb_array_elements(v) cur where not exists
     (select from jsonb_array_elements(previous->k) old where old=cur)),'[]'),
   'remove',coalesce((select jsonb_agg(old->'id') from jsonb_array_elements(previous->k) old where not exists
     (select from jsonb_array_elements(v) cur where cur->>'id'=old->>'id')),'[]'))),'{}')
 into changes from jsonb_each(changes-'meta') a(k,items)
 cross join lateral (select coalesce(nullif(items,'null'::jsonb),'[]') v) b
 where (previous->k) is distinct from v;
 if not public.wheel_apply('itm',current_sync.revision,changes,'{}',rev) then raise exception 'Source changed'; end if;
 update public.wheel_sync set active=false,migrated_at=null,mirrored_revision=rev where workspace_id='itm';
end $$;

alter table public.wheel_sync drop column christmas_meta;
drop table public.christmas_items;
