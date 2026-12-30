-- Last step of "Going back" in docs/CUTOVER.md: the parts of the old setup a schema backup leaves out.
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema private to authenticated;
alter publication supabase_realtime add table public.places, public.messages, public.notifications;
select cron.schedule('routing-health', '*/15 * * * *', 'select private.check_routing_health()');
select cron.schedule('prune-routing-calls', '23 8 * * *', 'select private.prune_routing_calls()');
select cron.schedule('prune-cron-log', '38 8 * * *', $$delete from cron.job_run_details where end_time < now() - interval '14 days'$$);
