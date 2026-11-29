create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  username text,
  matric_number text,
  phone text,
  role text not null default 'student',
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists role text not null default 'student';

alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('student', 'content_admin', 'super_admin'));

create unique index if not exists profiles_username_ci_unique
  on public.profiles (lower(username))
  where username is not null;

create unique index if not exists profiles_matric_number_ci_unique
  on public.profiles (upper(matric_number))
  where matric_number is not null;

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

revoke update on table public.profiles from public, anon, authenticated;
grant update (username, matric_number, phone) on table public.profiles to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, username, matric_number, phone)
  values (
    new.id,
    new.email,
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    nullif(upper(trim(new.raw_user_meta_data->>'matric_number')), ''),
    nullif(trim(new.raw_user_meta_data->>'phone'), '')
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.validate_student_profile_unique(
  p_username text,
  p_matric_number text
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  profile_user_id uuid := auth.uid();
  normalized_username text := lower(trim(coalesce(p_username, '')));
  normalized_matric_number text := upper(trim(coalesce(p_matric_number, '')));
begin
  if profile_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.profiles
    where id <> profile_user_id and lower(username) = normalized_username
  ) then
    raise exception 'That username is already registered.'
      using errcode = '23505', constraint = 'profiles_username_ci_unique';
  end if;
  if exists (
    select 1 from public.profiles
    where id <> profile_user_id and upper(matric_number) = normalized_matric_number
  ) then
    raise exception 'That matriculation number is already registered.'
      using errcode = '23505', constraint = 'profiles_matric_number_ci_unique';
  end if;
end;
$$;

create or replace function public.check_student_profile_availability(
  p_username text default null,
  p_matric_number text default null
)
returns table(username_taken boolean, matriculation_number_taken boolean)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    exists (
      select 1
      from public.profiles
      where nullif(trim(coalesce(p_username, '')), '') is not null
        and lower(username) = lower(trim(p_username))
    ),
    exists (
      select 1
      from public.profiles
      where nullif(trim(coalesce(p_matric_number, '')), '') is not null
        and upper(matric_number) = upper(trim(p_matric_number))
    );
$$;

create or replace function public.complete_student_profile(
  p_username text,
  p_matric_number text,
  p_phone text default null
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  profile_user_id uuid := auth.uid();
  profile_email text;
  normalized_username text := lower(trim(coalesce(p_username, '')));
  normalized_matric_number text := upper(trim(coalesce(p_matric_number, '')));
begin
  if profile_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if normalized_username !~ '^[a-z0-9_]{3,40}$' then
    raise exception 'Invalid username.' using errcode = '22023';
  end if;
  if normalized_matric_number !~ '^NOU[0-9]{9}$' then
    raise exception 'Invalid matriculation number.' using errcode = '22023';
  end if;
  if p_phone is not null and p_phone !~ '^\+234-[0-9]{10}$' then
    raise exception 'Invalid phone number.' using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.profiles
    where id = profile_user_id
      and role in ('super_admin', 'content_admin')
  ) then
    raise exception 'Admin profiles cannot use student onboarding.' using errcode = '42501';
  end if;

  select users.email into profile_email
  from auth.users as users
  where users.id = profile_user_id;
  if profile_email is null then
    raise exception 'Email address is required.' using errcode = '22023';
  end if;

  perform public.validate_student_profile_unique(normalized_username, normalized_matric_number);

  insert into public.profiles (id, email, username, matric_number, phone, role)
  values (
    profile_user_id,
    profile_email,
    normalized_username,
    normalized_matric_number,
    p_phone,
    'student'
  )
  on conflict (id) do update
  set email = excluded.email,
      username = excluded.username,
      matric_number = excluded.matric_number,
      phone = excluded.phone;
end;
$$;

revoke all on function public.complete_student_profile(text, text, text) from public, anon;
revoke all on function public.validate_student_profile_unique(text, text) from public, anon;
revoke all on function public.check_student_profile_availability(text, text) from public;
grant execute on function public.complete_student_profile(text, text, text) to authenticated;
grant execute on function public.validate_student_profile_unique(text, text) to authenticated;
grant execute on function public.check_student_profile_availability(text, text) to anon, authenticated;
