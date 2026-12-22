-- Run only after the app that reads 'gangseo' is live. This permanently deletes the old copy.
begin;
do $$
declare t text;
begin
 if not exists(select 1 from public.wheel_sync where workspace_id='gangseo' and active) then raise exception 'gangseo is not ready'; end if;
 -- Children go before the tables they reference.
 foreach t in array array['wheel_sync','connections','chat_messages','spin_history','room_restaurants','restaurants','room_state','rooms','users','locations'] loop
   execute format('delete from public.%I where workspace_id=''itm''',t);
 end loop;
 delete from public.workspaces where slug='itm';
end $$;
commit;
