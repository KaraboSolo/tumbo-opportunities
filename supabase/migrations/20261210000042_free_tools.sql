-- Free AI tools page (CV builder, motivation letter, interview prep, application email). Open to visitors;
-- nothing they make is stored. Calls are counted in visitor_rate_events under the action 'tools'.
insert into public.app_settings (key, value) values ('free_tools_enabled', 'true'::jsonb)
on conflict (key) do nothing;
