create extension if not exists pgcrypto;

create type public.app_role as enum ('customer','admin');
create type public.catalog_status as enum ('draft','active','archived');
create type public.connector_status as enum ('planned','active','paused','error');
create type public.job_status as enum ('queued','running','succeeded','partial','failed','cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  phone text,
  avatar_url text,
  role public.app_role not null default 'customer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.categories(id) on delete set null,
  name_ar text not null,
  name_en text,
  slug text not null unique,
  icon text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name_ar text not null,
  name_en text,
  slug text not null unique,
  website_url text not null,
  logo_url text,
  country_code char(2) not null default 'SA',
  currency char(3) not null default 'SAR',
  status public.catalog_status not null default 'active',
  terms_url text,
  last_successful_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.store_connectors (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  connector_key text not null,
  access_method text not null check (access_method in ('official_api','affiliate_feed','merchant_feed','permitted_crawl','manual')),
  status public.connector_status not null default 'planned',
  config jsonb not null default '{}'::jsonb,
  min_interval_minutes integer not null default 360 check (min_interval_minutes >= 15),
  max_interval_minutes integer not null default 1440 check (max_interval_minutes >= min_interval_minutes),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(store_id, connector_key)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name_ar text not null,
  name_en text,
  brand text,
  model text,
  barcode text,
  normalized_name text,
  description text,
  image_url text,
  attributes jsonb not null default '{}'::jsonb,
  status public.catalog_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index products_barcode_idx on public.products(barcode) where barcode is not null;
create index products_category_idx on public.products(category_id);
create index products_name_search_idx on public.products using gin (to_tsvector('simple', coalesce(name_ar,'') || ' ' || coalesce(name_en,'') || ' ' || coalesce(brand,'')));

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  sku text,
  variant_label text,
  size_value numeric(14,3),
  size_unit text,
  color text,
  attributes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.store_products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete set null,
  external_id text,
  title_at_store text not null,
  product_url text not null,
  image_url text,
  currency char(3) not null default 'SAR',
  availability text not null default 'unknown' check (availability in ('in_stock','out_of_stock','preorder','unknown')),
  match_method text check (match_method in ('barcode','brand_model','attribute_similarity','manual')),
  match_confidence numeric(5,4) check (match_confidence between 0 and 1),
  is_verified_match boolean not null default false,
  last_seen_at timestamptz,
  last_price_at timestamptz,
  status public.catalog_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(store_id, external_id)
);

create index store_products_product_idx on public.store_products(product_id);
create index store_products_store_idx on public.store_products(store_id);
create index store_products_updated_idx on public.store_products(last_seen_at desc);

create table public.price_history (
  id bigint generated always as identity primary key,
  store_product_id uuid not null references public.store_products(id) on delete cascade,
  price numeric(14,2) not null check (price >= 0),
  original_price numeric(14,2) check (original_price is null or original_price >= price),
  currency char(3) not null default 'SAR',
  availability text not null default 'unknown' check (availability in ('in_stock','out_of_stock','preorder','unknown')),
  observed_at timestamptz not null default now(),
  source_reference text,
  unique(store_product_id, observed_at)
);

create index price_history_product_time_idx on public.price_history(store_product_id, observed_at desc);

create table public.scraping_jobs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid references public.stores(id) on delete set null,
  connector_id uuid references public.store_connectors(id) on delete set null,
  job_type text not null default 'price_sync',
  status public.job_status not null default 'queued',
  scheduled_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  products_seen integer not null default 0,
  prices_changed integer not null default 0,
  error_count integer not null default 0,
  error_summary text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index scraping_jobs_queue_idx on public.scraping_jobs(status, scheduled_at);

create table public.sync_logs (
  id bigint generated always as identity primary key,
  job_id uuid references public.scraping_jobs(id) on delete set null,
  store_id uuid references public.stores(id) on delete set null,
  level text not null check (level in ('debug','info','warning','error')),
  message text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(user_id, product_id)
);

create table public.price_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  target_price numeric(14,2) check (target_price is null or target_price >= 0),
  percent_drop numeric(5,2) check (percent_drop is null or (percent_drop > 0 and percent_drop <= 100)),
  channel text not null default 'email' check (channel in ('email','in_app')),
  is_active boolean not null default true,
  last_triggered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (target_price is not null or percent_drop is not null)
);

create index price_alerts_user_active_idx on public.price_alerts(user_id, is_active);
create index watchlists_user_idx on public.watchlists(user_id);

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger categories_updated_at before update on public.categories for each row execute function public.set_updated_at();
create trigger stores_updated_at before update on public.stores for each row execute function public.set_updated_at();
create trigger store_connectors_updated_at before update on public.store_connectors for each row execute function public.set_updated_at();
create trigger products_updated_at before update on public.products for each row execute function public.set_updated_at();
create trigger product_variants_updated_at before update on public.product_variants for each row execute function public.set_updated_at();
create trigger store_products_updated_at before update on public.store_products for each row execute function public.set_updated_at();
create trigger price_alerts_updated_at before update on public.price_alerts for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.stores enable row level security;
alter table public.store_connectors enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.store_products enable row level security;
alter table public.price_history enable row level security;
alter table public.scraping_jobs enable row level security;
alter table public.sync_logs enable row level security;
alter table public.watchlists enable row level security;
alter table public.price_alerts enable row level security;

grant select on public.categories, public.stores, public.products, public.product_variants, public.store_products, public.price_history to anon, authenticated;
grant select on public.profiles, public.watchlists, public.price_alerts to authenticated;
grant insert, delete on public.watchlists to authenticated;
grant insert, update, delete on public.price_alerts to authenticated;
grant update (display_name, phone, avatar_url) on public.profiles to authenticated;
grant usage, select on sequence public.price_history_id_seq to anon, authenticated;

create policy "active categories are public" on public.categories for select to anon, authenticated using (is_active = true);
create policy "active stores are public" on public.stores for select to anon, authenticated using (status = 'active');
create policy "active products are public" on public.products for select to anon, authenticated using (status = 'active');
create policy "variants of active products are public" on public.product_variants for select to anon, authenticated using (exists (select 1 from public.products p where p.id = product_id and p.status = 'active'));
create policy "active store listings are public" on public.store_products for select to anon, authenticated using (status = 'active' and exists (select 1 from public.products p where p.id = product_id and p.status = 'active'));
create policy "price history of active listings is public" on public.price_history for select to anon, authenticated using (exists (select 1 from public.store_products sp join public.products p on p.id = sp.product_id where sp.id = store_product_id and sp.status = 'active' and p.status = 'active'));

create policy "users can read own profile" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "users can update own profile" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "users manage own watchlist" on public.watchlists for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "users manage own price alerts" on public.price_alerts for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

insert into public.categories (name_ar, name_en, slug, icon, sort_order) values
('الإلكترونيات','Electronics','electronics','smartphone',10),
('الجوالات والأجهزة اللوحية','Phones & Tablets','phones-tablets','smartphone',20),
('الحاسب وملحقاته','Computers','computers','laptop',30),
('الأجهزة المنزلية','Home Appliances','home-appliances','refrigerator',40),
('المنزل والمطبخ','Home & Kitchen','home-kitchen','house',50),
('الأغذية والمشروبات','Food & Beverages','food-beverages','shopping-basket',60),
('الصحة والجمال','Health & Beauty','health-beauty','heart-pulse',70),
('العناية الشخصية','Personal Care','personal-care','spray-can',80),
('الأزياء والملابس','Fashion','fashion','shirt',90),
('الأحذية والحقائب','Shoes & Bags','shoes-bags','shopping-bag',100),
('الأطفال والألعاب','Kids & Toys','kids-toys','toy-brick',110),
('الرياضة واللياقة','Sports & Fitness','sports-fitness','dumbbell',120),
('السيارات وقطع الغيار','Automotive','automotive','car',130),
('الأدوات والمعدات','Tools & Equipment','tools-equipment','wrench',140),
('الكتب والقرطاسية','Books & Stationery','books-stationery','book-open',150),
('الحيوانات الأليفة','Pet Supplies','pet-supplies','paw-print',160),
('الحدائق والرحلات','Garden & Outdoors','garden-outdoors','trees',170),
('الألعاب الرقمية والبرمجيات','Digital & Software','digital-software','gamepad-2',180),
('أخرى','Other','other','grid-3x3',999)
on conflict (slug) do nothing;
