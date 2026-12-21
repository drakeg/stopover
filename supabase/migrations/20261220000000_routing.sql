-- Sprint 13: paid routing/geocoding behind Edge Functions, RV profiles, propane
-- restrictions and routing monitoring.

-- ---------- RV profiles (owner only) ----------
create table public.rv_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  -- metric, as Valhalla expects; the app converts from feet / pounds
  height_m numeric(4,2) not null check (height_m between 1.5 and 4.9),
  width_m numeric(4,2) not null check (width_m between 1.5 and 3.0),
  length_m numeric(5,2) not null check (length_m between 3 and 30),
  weight_t numeric(5,2) not null check (weight_t between 0.5 and 40),
  propane boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index rv_profiles_user_idx on public.rv_profiles(user_id);
create unique index rv_profiles_one_default on public.rv_profiles(user_id) where is_default;
alter table public.rv_profiles enable row level security;
create policy "own rv profiles read" on public.rv_profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own rv profiles add" on public.rv_profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "own rv profiles edit" on public.rv_profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own rv profiles delete" on public.rv_profiles for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------- Curated propane restrictions (read by all signed-in users, admins edit) ----------
-- OSM tunnel hazmat tags are patchy, so every route with propane on board is also
-- checked against this list. Rows stay unverified (verified_at null) until an admin
-- confirms them against the authority's own page.
create table public.propane_restrictions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('tunnel', 'bridge', 'road')),
  state text,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  radius_m integer not null default 800 check (radius_m between 50 and 20000),
  rule text not null,
  source_url text,
  verified_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.propane_restrictions enable row level security;
create policy "propane restrictions read" on public.propane_restrictions for select to authenticated
  using (active or private.is_admin());
create policy "propane restrictions admin add" on public.propane_restrictions for insert to authenticated
  with check (private.is_admin());
create policy "propane restrictions admin edit" on public.propane_restrictions for update to authenticated
  using (private.is_admin()) with check (private.is_admin());
create policy "propane restrictions admin delete" on public.propane_restrictions for delete to authenticated
  using (private.is_admin());

-- Starter rows: well-known hazmat-restricted tunnels. Approximate centre points;
-- unverified until an admin checks each source.
insert into public.propane_restrictions (name, kind, state, lat, lng, radius_m, rule, source_url) values
  ('Fort McHenry Tunnel (I-95)', 'tunnel', 'MD', 39.2627, -76.5800, 1500,
   'Hazardous materials, including propane cylinders on RVs, are prohibited.',
   'https://mdta.maryland.gov/'),
  ('Baltimore Harbor Tunnel (I-895)', 'tunnel', 'MD', 39.2560, -76.5900, 1500,
   'Hazardous materials, including propane cylinders on RVs, are prohibited.',
   'https://mdta.maryland.gov/'),
  ('Ted Williams Tunnel (I-90)', 'tunnel', 'MA', 42.3500, -71.0300, 1500,
   'Hazardous materials, including propane, are prohibited in the Boston Central Artery tunnels.',
   'https://www.mass.gov/orgs/massachusetts-department-of-transportation'),
  ('Thomas P. O''Neill Jr. Tunnel (I-93)', 'tunnel', 'MA', 42.3580, -71.0560, 1500,
   'Hazardous materials, including propane, are prohibited in the Boston Central Artery tunnels.',
   'https://www.mass.gov/orgs/massachusetts-department-of-transportation');

-- ---------- Routing monitoring (written by Edge Functions with the service role) ----------
create table public.routing_calls (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  fn text not null check (fn in ('geocode', 'reverse', 'route')),
  provider text not null,           -- stadia | osrm | none
  ok boolean not null,
  status integer,
  latency_ms integer not null check (latency_ms >= 0),
  fallback boolean not null default false,
  credits numeric(6,2) not null default 0,
  error text
);
create index routing_calls_time_idx on public.routing_calls(created_at desc);
create index routing_calls_user_idx on public.routing_calls(user_id, created_at desc);
-- RLS on with no user policies: only the service role (Edge Functions) writes, and
-- admins read aggregates through routing_stats().
alter table public.routing_calls enable row level security;

create function public.routing_stats(hours integer default 24)
returns table (
  fn text, provider text, calls bigint, errors bigint, fallbacks bigint,
  p50_ms integer, p95_ms integer, credits numeric
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return query
    select c.fn, c.provider, count(*), count(*) filter (where not c.ok), count(*) filter (where c.fallback),
           (percentile_cont(0.5) within group (order by c.latency_ms))::integer,
           (percentile_cont(0.95) within group (order by c.latency_ms))::integer,
           coalesce(sum(c.credits), 0)
    from public.routing_calls c
    where c.created_at > now() - make_interval(hours => greatest(1, least(hours, 24 * 31)))
    group by c.fn, c.provider
    order by c.fn, c.provider;
end $$;
revoke execute on function public.routing_stats(integer) from public, anon;
grant execute on function public.routing_stats(integer) to authenticated;

-- Keep 90 days of call logs.
create function private.prune_routing_calls() returns void
language sql security definer set search_path = '' as $$
  delete from public.routing_calls where created_at < now() - interval '90 days';
$$;
