create or replace function public.admin_approve_store_listing(
  p_product_id uuid,
  p_store_product_id uuid
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_role public.app_role;
begin
  select role
    into v_role
  from public.profiles
  where id = (select auth.uid());

  if v_role is distinct from 'admin'::public.app_role then
    raise exception 'Only administrators can approve catalog listings'
      using errcode = '42501';
  end if;

  update public.store_products
  set status = 'active',
      match_method = 'manual',
      match_confidence = 1,
      is_verified_match = true,
      updated_at = now()
  where id = p_store_product_id
    and product_id = p_product_id
    and status = 'draft'
    and is_verified_match = false;

  if not found then
    raise exception 'Draft store listing not found or already reviewed'
      using errcode = 'P0002';
  end if;

  update public.products
  set status = 'active',
      updated_at = now()
  where id = p_product_id
    and status = 'draft';

  if not found then
    raise exception 'Draft product not found or already reviewed'
      using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.admin_approve_store_listing(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_approve_store_listing(uuid, uuid) to authenticated;
