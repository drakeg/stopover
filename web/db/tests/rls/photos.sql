-- Photos on places. Always rolls back (ends with 'ALL PASSED'). A owns the list, G joins it, C is a stranger.
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  g uuid := '00000000-0000-4000-8000-00000000000b';
  c uuid := '00000000-0000-4000-8000-00000000000c';
  lid uuid; pid uuid; ph uuid; n int; ok boolean; msg text;
  jpg text := encode('\xffd8ffe0'::bytea || decode(repeat('ab', 200), 'hex'), 'base64');
begin
  execute 'set local role app_user';
  perform set_config('app.user_id', a::text, true);
  insert into public.lists (name) values ('Photo test') returning id into lid;
  insert into public.places (list_id, name, lat, lng) values (lid, 'Falls', 35, -85) returning id into pid;
  ph := public.add_place_photo(pid, jpg);
  assert translate(public.place_photo(ph), E'\n', '') = translate(jpg, E'\n', ''), 'the photo comes back unchanged';
  ok := false; begin perform 1 from public.place_photos; exception when insufficient_privilege then ok := true; end;
  assert ok, 'no direct access to the table';

  ok := false; begin perform public.add_place_photo(pid, encode('\x89504e47'::bytea || decode(repeat('00', 200), 'hex'), 'base64')); exception when others then ok := true; end;
  assert ok, 'only JPEG';
  ok := false; begin perform public.add_place_photo(pid, 'not base64!'); exception when others then ok := true; end;
  assert ok, 'not a file';
  begin perform public.add_place_photo(pid, encode('\xffd8ffe1001045786966000049492a00'::bytea || decode(repeat('00', 200), 'hex'), 'base64')); msg := 'accepted'; exception when others then msg := sqlerrm; end;
  assert msg like '%location data%', 'photos with metadata are refused: ' || msg;
  begin perform public.add_place_photo(pid, encode('\xffd8ffe0'::bytea || decode(repeat('ab', 400000), 'hex'), 'base64')); msg := 'accepted'; exception when others then msg := sqlerrm; end;
  assert msg like '%too large%', 'size limit: ' || msg;

  perform set_config('app.user_id', c::text, true);
  select count(*) into n from public.place_photo_list(pid);
  assert n = 0 and public.place_photo(ph) is null, 'strangers see nothing';
  ok := false; begin perform public.add_place_photo(pid, jpg); exception when others then ok := true; end;
  assert ok, 'strangers cannot add';
  perform public.delete_place_photo(ph);

  execute 'reset role';
  select count(*) into n from public.place_photos where id = ph;
  assert n = 1, 'strangers cannot delete';
  insert into public.list_members (list_id, user_id) values (lid, g);
  execute 'set local role app_user';
  perform set_config('app.user_id', g::text, true);
  assert public.place_photo(ph) is not null, 'people on the list see it';
  for i in 1..5 loop perform public.add_place_photo(pid, jpg); end loop;
  begin perform public.add_place_photo(pid, jpg); msg := 'accepted'; exception when others then msg := sqlerrm; end;
  assert msg like '%6 photos%', 'limit per place: ' || msg;
  perform public.delete_place_photo(ph);
  select count(*) into n from public.place_photo_list(pid);
  assert n = 5, 'people on the list can remove one';

  perform set_config('app.user_id', '', true);
  select count(*) into n from public.place_photo_list(pid);
  assert n = 0, 'signed out sees nothing';
  execute 'reset role';
  delete from public.places where id = pid;
  select count(*) into n from public.place_photos where place_id = pid;
  assert n = 0, 'photos go with the place';
  raise exception 'ALL PASSED';
end $$;
