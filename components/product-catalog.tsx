"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type Category = { id: string; name_ar: string; slug: string };
type Product = { id: string; name_ar: string; brand: string | null; image_url: string | null; category_id: string | null };
type Listing = { id: string; product_id: string; title_at_store: string; product_url: string; image_url: string | null; stores: { name_ar: string } | { name_ar: string }[] | null };
type Price = { store_product_id: string; price: number; observed_at: string };
type ProductCard = Product & { listings: Array<{ id: string; store: string; title: string; url: string; image: string | null; price: number | null; observedAt: string | null }> };

export function ProductCatalog() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<ProductCard[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    async function load() {
      setBusy(true);
      setError("");
      try {
        const supabase = getSupabaseBrowserClient();
        const [categoryResult, productResult] = await Promise.all([
          supabase.from("categories").select("id,name_ar,slug").eq("is_active", true).order("name_ar"),
          supabase.from("products").select("id,name_ar,brand,image_url,category_id").eq("status", "active").not("category_id", "is", null).order("name_ar").limit(500),
        ]);
        if (categoryResult.error) throw categoryResult.error;
        if (productResult.error) throw productResult.error;
        const baseProducts = (productResult.data ?? []) as Product[];
        const ids = baseProducts.map((p) => p.id);
        const [listingResult] = ids.length ? await Promise.all([
          supabase.from("store_products").select("id,product_id,title_at_store,product_url,image_url,stores(name_ar)").in("product_id", ids).eq("status", "active"),
        ]) : [{ data: [], error: null }];
        if (listingResult.error) throw listingResult.error;
        const listings = listingResult.data ?? [];
        const listingIds = listings.map((l) => l.id);
        const priceResult = listingIds.length
          ? await supabase.from("price_history").select("store_product_id,price,observed_at").in("store_product_id", listingIds).order("observed_at", { ascending: false }).limit(3000)
          : { data: [], error: null };
        if (priceResult.error) throw priceResult.error;
        const latest = new Map<string, Price>();
        for (const price of (priceResult.data ?? []) as Price[]) if (!latest.has(price.store_product_id)) latest.set(price.store_product_id, price);
        const cards: ProductCard[] = baseProducts.map((product) => ({
          ...product,
          listings: listings.filter((l) => l.product_id === product.id).map((listing) => {
            const store = Array.isArray(listing.stores) ? listing.stores[0] : listing.stores;
            const price = latest.get(listing.id);
            return { id: listing.id, store: store?.name_ar ?? "متجر", title: listing.title_at_store, url: listing.product_url, image: listing.image_url, price: price ? Number(price.price) : null, observedAt: price?.observed_at ?? null };
          }),
        }));
        if (!alive) return;
        const cats = (categoryResult.data ?? []) as Category[];
        setCategories(cats);
        setProducts(cards);
        const firstWithProducts = cats.find((c) => cards.some((p) => p.category_id === c.id));
        setSelected((current) => current || firstWithProducts?.id || cats[0]?.id || "");
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "تعذر تحميل قائمة المنتجات.");
      } finally {
        if (alive) setBusy(false);
      }
    }
    load();
    return () => { alive = false; };
  }, []);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const product of products) if (product.category_id) map.set(product.category_id, (map.get(product.category_id) ?? 0) + 1);
    return map;
  }, [products]);
  const visibleProducts = useMemo(() => products.filter((p) => p.category_id === selected), [products, selected]);
  const visibleCategories = categories.filter((category) => (counts.get(category.id) ?? 0) > 0);
  const selectedName = categories.find((c) => c.id === selected)?.name_ar ?? "المنتجات";

  return <section className="catalog-section section" id="categories">
    <div className="section-heading"><div><div className="eyebrow">تصفح المنتجات</div><h2>قائمة المنتجات <em>حسب القسم</em></h2></div><p>اختر القسم لعرض المنتجات وأسعارها في المتاجر.</p></div>
    {error && <p className="search-message" role="alert">تعذر تحميل المنتجات: {error}</p>}
    <div className="catalog-layout">
      <aside className="catalog-categories" aria-label="أقسام المنتجات">
        {visibleCategories.map((category) => <button type="button" key={category.id} className={selected === category.id ? "catalog-category selected" : "catalog-category"} onClick={() => setSelected(category.id)}>
          <span>{category.name_ar}</span><small>{counts.get(category.id) ?? 0}</small>
        </button>)}
      </aside>
      <div className="catalog-content">
        <div className="catalog-title"><h3>{selectedName}</h3><span>{visibleProducts.length} منتج</span></div>
        {busy ? <p className="catalog-empty">جارٍ تحميل المنتجات…</p> : visibleProducts.length === 0 ? <p className="catalog-empty">لا توجد منتجات منشورة في هذا القسم حالياً.</p> :
          <div className="catalog-grid">{visibleProducts.map((product) => {
            const best = product.listings.filter((l) => l.price !== null).sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))[0];
            const displayImage = product.image_url ?? product.listings.find((listing) => listing.image)?.image;
            return <article className="catalog-product" key={product.id}>
              <a className="catalog-product-image" href={"/product/" + product.id}>
                {displayImage ? <img src={displayImage} alt={product.name_ar} loading="lazy" /> : <span>قارن</span>}
              </a>
              <div className="catalog-product-info">
                {product.brand && <small className="catalog-brand">{product.brand}</small>}
                <a className="catalog-product-name" href={"/product/" + product.id}>{product.name_ar}</a>
                {best ? <div className="catalog-best-price"><b>{best.price!.toFixed(2)} ر.س</b><small>الأقل في {best.store}</small></div> : <div className="catalog-best-price"><small>السعر غير متاح حالياً</small></div>}
                <a className="catalog-compare-link" href={"/product/" + product.id}>عرض الأسعار ومقارنتها ←</a>
              </div>
            </article>;
          })}</div>}
        <p className="catalog-footnote">تُعرض المنتجات المنشورة فقط، وتُحدّث الأسعار عند وصول بيانات جديدة من المتاجر.</p>
      </div>
    </div>
  </section>;
}
