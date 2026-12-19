create index if not exists categories_parent_id_idx
  on public.categories(parent_id);

create index if not exists price_alerts_product_id_idx
  on public.price_alerts(product_id);

create index if not exists product_variants_product_id_idx
  on public.product_variants(product_id);

create index if not exists scraping_jobs_connector_id_idx
  on public.scraping_jobs(connector_id);

create index if not exists scraping_jobs_store_id_idx
  on public.scraping_jobs(store_id);

create index if not exists store_products_variant_id_idx
  on public.store_products(variant_id);

create index if not exists sync_logs_job_id_idx
  on public.sync_logs(job_id);

create index if not exists sync_logs_store_id_idx
  on public.sync_logs(store_id);

create index if not exists watchlists_product_id_idx
  on public.watchlists(product_id);
