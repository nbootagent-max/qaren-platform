-- Qaren admin-only catalog and connector policies.
-- The same migration is recorded in the linked Supabase project.

create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is not null
     and new.role is distinct from old.role
     and not exists (
       select 1 from public.profiles p
       where p.id = auth.uid() and p.role = 'admin'
     ) then
    raise exception 'Only an administrator can change account roles';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_role_guard on public.profiles;
create trigger profiles_role_guard
before update on public.profiles
for each row execute function public.prevent_profile_role_escalation();

revoke all on function public.prevent_profile_role_escalation() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'categories','stores','products','product_variants','store_products',
    'price_history','store_connectors','scraping_jobs','sync_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', 'admins_manage_'||t, t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = ''admin'')) with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = ''admin''))',
      'admins_manage_'||t, t
    );
  end loop;
end $$;
