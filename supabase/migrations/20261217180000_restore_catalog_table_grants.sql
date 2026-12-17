-- Restore SQL privileges required by the existing RLS policies.
-- RLS remains the row-level authorization boundary for every exposed table.

grant select, insert, update, delete on table
  public.categories, public.stores, public.products, public.product_variants,
  public.store_products, public.price_history, public.store_connectors,
  public.scraping_jobs, public.sync_logs
to authenticated;

grant select, insert, update, delete on table
  public.watchlists, public.price_alerts
to authenticated;

grant select on table
  public.categories, public.stores, public.products, public.product_variants,
  public.store_products, public.price_history
to anon;

grant select, update on table public.profiles to authenticated;
