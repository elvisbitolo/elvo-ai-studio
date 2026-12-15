create extension if not exists pgcrypto;

create table if not exists public.generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  prompt text not null check (char_length(prompt) between 1 and 1200),
  duration integer not null check (duration in (2, 3, 4)),
  aspect_ratio text not null check (aspect_ratio in ('16:9', '9:16', '1:1')),
  status text not null default 'queued' check (status in ('queued', 'processing', 'completed', 'failed')),
  video_path text,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);

create index if not exists generations_user_created_idx on public.generations (user_id, created_at desc);
create index if not exists generations_status_created_idx on public.generations (status, created_at);
alter table public.generations enable row level security;

create policy "Users can read their own generations"
  on public.generations for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own generations"
  on public.generations for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Create a PRIVATE Storage bucket named generated-videos in Supabase.
-- Only the server-side service role and signed URLs should access generated files.

create or replace function public.create_generation_with_limit(
  p_user_id uuid, p_prompt text, p_duration integer, p_aspect_ratio text, p_daily_limit integer
)
returns setof public.generations
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
  v_generation public.generations;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  select count(*)::integer into v_count
    from public.generations
   where user_id = p_user_id
     and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';

  if v_count >= greatest(1, least(p_daily_limit, 10)) then
    raise exception 'DAILY_GENERATION_LIMIT_REACHED';
  end if;

  insert into public.generations (user_id, prompt, duration, aspect_ratio, status)
  values (p_user_id, p_prompt, p_duration, p_aspect_ratio, 'queued')
  returning * into v_generation;
  return next v_generation;
  return;
end;
$$;

revoke all on function public.create_generation_with_limit(uuid, text, integer, text, integer) from public, anon, authenticated;
grant execute on function public.create_generation_with_limit(uuid, text, integer, text, integer) to service_role;
