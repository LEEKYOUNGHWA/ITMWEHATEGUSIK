-- Online migration. Until the new backend is enabled, the deployed client
-- still writes to wheel_room. Keep those writes and the original snapshot.
create schema if not exists wheel_private;
revoke all on schema wheel_private from public,anon,authenticated;
grant usage on schema wheel_private to service_role;
create table wheel_private.original_room as select id,revision,state,now() as archived_at from public.wheel_room with no data;
revoke all on wheel_private.original_room from public,anon,authenticated,service_role;
alter table public.wheel_sync add column mirrored_revision bigint;
create table wheel_private.initial_catalog (id integer primary key check(id=1), places jsonb not null);
revoke all on wheel_private.initial_catalog from public,anon,authenticated,service_role;
grant select on wheel_private.initial_catalog to service_role;

create function wheel_private.mirror(doc jsonb, rev bigint) returns void
language plpgsql security invoker set search_path='' as $$
declare f jsonb:=doc->'files'; settings jsonb:=f#>'{settings.json,rooms}'; catalog jsonb;
  changes jsonb; current_sync public.wheel_sync; tree jsonb:=coalesce(f->'christmas.json','{"revision":0,"admissionSequence":0,"items":[]}');
  previous jsonb;
begin
 select * into strict current_sync from public.wheel_sync where workspace_id='itm' for update;
 if current_sync.active then raise exception 'Already active'; end if;
 select coalesce(f->'restaurants.json',places) into strict catalog from wheel_private.initial_catalog where id=1;
 changes:=jsonb_build_object(
  'meta',jsonb_build_object('catalog_version',coalesce(doc->'version','0'),'christmas_meta',tree-'items',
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
    from jsonb_array_elements(f->'history.jsonl') with ordinality a(v,n)),
  'christmas_items',(select jsonb_agg(jsonb_build_object('id',v->'id','tool',v->'tool','sort_order',n-1,'extra',v-array['id','tool']))
    from jsonb_array_elements(tree->'items') with ordinality a(v,n))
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
revoke execute on function wheel_private.mirror(jsonb,bigint) from public,anon,authenticated;
grant execute on function wheel_private.mirror(jsonb,bigint) to service_role;

create function wheel_private.after_write() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 perform wheel_private.mirror(new.state,new.revision);
 return new;
exception when others then
 -- A failed projection must never discard a legacy write. The revision gap
 -- blocks cutover and the next full projection repairs the mirror.
 raise warning 'wheel projection failed: %',sqlstate;
 return new;
end $$;
revoke execute on function wheel_private.after_write() from public,anon,authenticated;
grant execute on function wheel_private.after_write() to service_role;

insert into wheel_private.initial_catalog values(1,'[{"id":"r01","name":"짬뽕지존","category":"중식","description":"짜장, 짬뽕(맵기 선택), 찹쌀탕수육","hours":"약 0.1km · 영업시간 확인 필요","address":"서울특별시 영등포구 선유로 70, 1층 107호","lat":37.52008163135,"lng":126.8898968845,"source":"https://jusoga.com/b/1156012100100820029024697/서울특별시-영등포구-선유로-70-문래동3가","coordinateNote":"주소를 대조한 건물 대표 좌표입니다. 실제 출입구와 차이가 있을 수 있습니다.","addressSource":"https://www.diningcode.com/profile.php?rid=VHlPqvyMR4ss","room":"lunch","excluded":false,"exclusionReason":""},{"id":"r02","name":"라고파스타","category":"양식·파스타","description":"파스타, 피자, 리조또. 샐러드와 빵이 맛있다는 후기","hours":"약 0.2km · 12:00–21:00","address":"서울특별시 영등포구 문래로 83, 아라비즈타워","lat":37.5199173,"lng":126.8913363,"source":"https://findby.co.kr/details/07294-115603118008-st-652c0982f27008be2c4da377","coordinateNote":"주소를 대조한 건물 대표 좌표입니다. 실제 출입구와 차이가 있을 수 있습니다.","addressSource":"https://www.diningcode.com/profile.php?rid=hqGKHSagIqLP","room":"lunch","excluded":false,"exclusionReason":""},{"id":"r03","name":"박찬숙순대국","category":"한식·순대국","description":"고기 푸짐한 순대국, 수육. 일요일 휴무","hours":"약 0.3km · 09:00–22:00","address":"서울특별시 영등포구 문래로 92, 102호","lat":37.5192561,"lng":126.8922105,"source":"https://findby.co.kr/details/07295-115603118008-st-652c0982f27008be2c4da39f","coordinateNote":"주소 대조한 건물 대표 좌표","room":"lunch","excluded":false,"exclusionReason":"","addressSource":""},{"id":"r04","name":"문래동돈까스","category":"돈까스","description":"치즈돈까스, 매운돈까스. 일요일 휴무","hours":"약 0.4km · 11:00–14:30","address":"서울특별시 영등포구 도림로147길 2","lat":37.516769918786,"lng":126.88918862224,"source":"https://jusoga.com/b/1156012200100090007022582/서울특별시-영등포구-도림로147길-2-문래동4가","coordinateNote":"주소를 대조한 건물 대표 좌표입니다. 실제 출입구와 차이가 있을 수 있습니다.","addressSource":"https://www.diningcode.com/profile.php?rid=siqdu5P4DZD1","room":"lunch","excluded":false,"exclusionReason":""},{"id":"r05","name":"신흥각","category":"중식","description":"간짜장, 탕수육 등 동네 중국집","hours":"약 0.5km · 11:00–21:30","address":"서울특별시 영등포구 도림로147길 1-6","lat":37.5165323,"lng":126.8895721,"source":"https://findby.co.kr/details/07288-115604154242-st-652c098cf27008be2c4dbc1d","coordinateNote":"주소를 대조한 건물 대표 좌표입니다. 실제 출입구와 차이가 있을 수 있습니다.","addressSource":"https://mzc.purpleo.kr/article/20366","room":"lunch","excluded":false,"exclusionReason":""},{"id":"r06","name":"소문난식당","category":"한식·김치찜","description":"고등어김치찜이 대표. 공기밥 추가 각오!","hours":"약 0.5km · 11:00–16:00 · 일요일 휴무","address":"서울특별시 영등포구 도림로141가길 32-1","lat":null,"lng":null,"source":"https://www.diningcode.com/profile.php?rid=AqioENAGyNsc","coordinateNote":"","room":"lunch","excluded":false,"exclusionReason":"","addressSource":""},{"id":"r07","name":"영일분식","category":"분식·칼국수","description":"비빔칼국수, 얼큰칼국수. 회전 빠름","hours":"약 0.5km · 10:00–20:00","address":"서울특별시 영등포구 도림로141가길 34-1","lat":37.5163186259169,"lng":126.889679697407,"source":"https://ykm.purpleo.kr/article/33517","coordinateNote":"공공 상가정보를 제공하는 페이지의 좌표","room":"lunch","excluded":false,"exclusionReason":"","addressSource":""},{"id":"r08","name":"고래식당 문래점","category":"한식·정식","description":"생선구이, 명태조림, 시래기에 솥밥","hours":"약 0.8km · 11:00–21:00 · 일요일 휴무","address":"서울특별시 영등포구 당산로 34","lat":37.5174600622482,"lng":126.896498906663,"source":"https://wso.purpleo.kr/article/14511","coordinateNote":"주소를 대조한 건물 대표 좌표입니다. 실제 출입구와 차이가 있을 수 있습니다.","addressSource":"https://www.diningcode.com/profile.php?rid=ubEVdKCY0ZWQ","room":"lunch","excluded":false,"exclusionReason":""},{"id":"r09","name":"모에루","category":"일식·라멘","description":"돈코츠라멘, 소바, 돈카츠, 냉우동","hours":"약 0.8km · 11:00부터","address":"서울특별시 영등포구 당산로 34, 1층 140호","lat":37.5174600622482,"lng":126.896498906663,"source":"https://wso.purpleo.kr/article/14511","coordinateNote":"공공 상가정보를 제공하는 페이지의 건물 대표 좌표","room":"lunch","excluded":false,"exclusionReason":"","addressSource":""},{"id":"r10","name":"서여산","category":"한식·어죽","description":"점심엔 어죽수제비, 어죽칼국수, 민물매운탕. 자리 적음","hours":"약 0.9km · 11:00–21:00 · 일요일 휴무","address":"","lat":null,"lng":null,"source":"","coordinateNote":"원본 상호(서여산)로 문래 지점을 확인하지 못했습니다. 직접 확인해 입력해 주세요.","room":"lunch","excluded":false,"exclusionReason":"","addressSource":""},{"id":"r11","name":"골목집","category":"한식·오리","description":"오리불고기, 해물, 볶음밥 마무리. 월요일 휴무","hours":"약 0.9km · 11:00–22:30","address":"서울특별시 영등포구 도림로139가길 11-1","lat":37.513321814259,"lng":126.89319976214,"source":"https://jusoga.com/b/1156012000100420006024700/서울특별시-영등포구-도림로139가길-11-1-문래동2가","coordinateNote":"주소를 대조한 건물 대표 좌표입니다. 실제 출입구와 차이가 있을 수 있습니다.","addressSource":"https://fspf.purpleo.co.kr/view/327","room":"lunch","excluded":false,"exclusionReason":""},{"id":"r12","name":"베르데 문래","category":"브런치·양식","description":"브런치와 멕시칸 퓨전, 케이크","hours":"약 0.9km · 10:00–15:30","address":"서울특별시 영등포구 도림로139가길 5","lat":37.513873,"lng":126.8936539,"source":"https://findby.co.kr/details/07290-115604154232-st-652c0982f27008be2c4da109","coordinateNote":"주소 대조한 건물 대표 좌표","room":"lunch","excluded":false,"exclusionReason":"","addressSource":""}]'::jsonb);
lock table public.wheel_room in share row exclusive mode;
insert into wheel_private.original_room select id,revision,state,now() from public.wheel_room where id=1;
do $$ begin
 perform wheel_private.mirror(state,revision) from public.wheel_room where id=1;
end $$;
create trigger mirror_for_preview after update of state on public.wheel_room
for each row execute function wheel_private.after_write();
