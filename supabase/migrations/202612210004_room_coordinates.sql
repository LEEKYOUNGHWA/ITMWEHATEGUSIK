create or replace function public.wheel_publish_source(info jsonb) returns void language plpgsql security invoker set search_path='' as $$
begin
 if coalesce((info->>'count')::integer,0)<50000 or (select count(*) from public.source_restaurants where batch=info->>'sha256')<>(info->>'count')::int then raise exception 'Incomplete Seoul data'; end if;
 update public.source_release set metadata=info where id=1;
 update public.wheel_sync set revision=revision+1,catalog_version=catalog_version+1 where id=1;
end $$;

create or replace function public.wheel_new_at(space text,title text,point jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if space !~ '^[a-z0-9][a-z0-9-]{0,39}$' or btrim(title)='' or length(btrim(point->>'name')) not between 1 and 32 then raise exception 'Invalid workspace'; end if;
 perform public.wheel_new(space,title);
 update public.workspaces set location_name=point->>'name',lat=(point->>'lat')::float8,lng=(point->>'lng')::float8 where slug=space;
 if point->>'name' not in ('강서타워','원서빌딩') then
   insert into public.locations(workspace_id,name,lat,lng) select slug,location_name,lat,lng from public.workspaces where slug=space;
 end if;
end $$;
revoke execute on function public.wheel_new_at(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.wheel_new_at(text,text,jsonb) to service_role;
