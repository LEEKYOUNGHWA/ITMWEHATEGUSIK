create index connections_space_user on public.connections(workspace_id,profile_id,connected_at desc);
create index room_restaurants_space_place on public.room_restaurants(workspace_id,restaurant_id);
create index spin_history_space_room on public.spin_history(workspace_id,room_id,at_ms desc);
alter table wheel_private.original_room add primary key(id);
-- A later, explicit production switch is allowed only at a synchronized revision.
create function wheel_private.activate_itm(expected_legacy_revision bigint)
returns void language plpgsql security invoker set search_path='' as $$
declare original public.wheel_room; sync public.wheel_sync;
begin
 select * into strict original from public.wheel_room where id=1 for update;
 select * into strict sync from public.wheel_sync where workspace_id='itm' for update;
 if sync.active or expected_legacy_revision is distinct from original.revision
   or sync.mirrored_revision is distinct from original.revision then raise exception 'Revision mismatch'; end if;
 if exists(select 1 from public.room_state where workspace_id='itm' and active_spin is not null)
   then raise exception 'A spin is running'; end if;
 if not exists(select 1 from public.source_release where id=1 and metadata is not null)
   then raise exception 'Missing source data'; end if;
 update public.wheel_sync set active=true,revision=revision+1,migrated_at=now(),peers='[]' where workspace_id='itm';
end $$;
revoke execute on function wheel_private.activate_itm(bigint) from public,anon,authenticated,service_role;
