-- Preserve the JSON decimal representation, even after PostgreSQL float serialization.
lock table public.wheel_room in share row exclusive mode;
alter table public.room_state alter column angle type numeric using angle::numeric;
update public.room_state r set angle=(w.state#>>array['files','settings.json','rooms',r.id,'angle'])::numeric
 from public.wheel_room w where r.workspace_id='itm' and w.id=1
 and (w.state#>>array['files','settings.json','rooms',r.id,'angle']) is not null
 and exists(select 1 from public.wheel_sync where workspace_id='itm' and not active);
