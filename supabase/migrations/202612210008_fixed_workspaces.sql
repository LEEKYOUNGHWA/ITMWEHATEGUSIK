-- Insert the chosen point once. Runtime roles cannot change it afterwards.
create or replace function public.wheel_new_at(space text,title text,point jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if btrim(title)='' or length(btrim(point->>'name')) not between 1 and 32 then raise exception 'Invalid workspace'; end if;
 insert into public.workspaces(slug,name,location_name,lat,lng)
 values(space,title,point->>'name',(point->>'lat')::float8,(point->>'lng')::float8);
 insert into public.wheel_sync(id,workspace_id,active,christmas_meta) values(1,space,true,'{"revision":0,"admissionSequence":0}');
 insert into public.rooms(workspace_id,id,radius_km,random_mode,extra) select space,r,1,'all','{}'::jsonb from unnest(array['lunch','coffee','dinner']) r;
 insert into public.room_state(workspace_id,id,angle) select space,id,0 from public.rooms where workspace_id=space;
 if point->>'name' not in ('강서타워','원서빌딩') then
   insert into public.locations(workspace_id,name,lat,lng) select slug,location_name,lat,lng from public.workspaces where slug=space;
 end if;
end $$;
update public.workspaces set name='강서타워' where slug='itm' and name='GS ITM';
select public.wheel_new_at('wonseo','원서빌딩','{"name":"원서빌딩","lat":37.579228437307,"lng":126.98843500354}'::jsonb);
revoke update on public.workspaces,public.locations from service_role;
