"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type Category = { id: string; name_ar: string; slug: string };
type Store = { id: string; name_ar: string };
type Product = { id: string; name_ar: string; brand: string | null; image_url: string | null; category_id: string | null };
type Price = { store_product_id: string; price: number; observed_at: string };
type Listing = { id: string; product_id: string; store_id: string; title_at_store: string; product_url: string; image_url: string | null };
type ProductCard = Product & { listings: Array<{ id: string; storeId: string; store: string; title: string; url: string; image: string | null; price: number | null; observedAt: string | null }> };

export function ProductCatalog() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<ProductCard[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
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
        const [categoryResult, productResult, storeResult] = await Promise.all([
          supabase.from("categories").select("id,name_ar,slug").eq("is_active", true).order("name_ar"),
          supabase.from("products").select("id,name_ar,brand,image_url,category_id").eq("status", "active").not("category_id", "is", null).order("name_ar").limit(500),
          supabase.from("stores").select("id,name_ar").eq("status", "active").order("name_ar"),
        ]);
        if (categoryResult.error) throw categoryResult.error;
        if (productResult.error) throw productResult.error;
        if (storeResult.error) throw storeResult.error;

        const activeStores = (storeResult.data ?? []) as Store[];
        const baseProducts = (productResult.data ?? []) as Product[];
        const ids = baseProducts.map((p) => p.id);
        const listingResult = ids.length
          ? await supabase.from("store_products").select("id,product_id,store_id,title_at_store,product_url,image_url").in("product_id", ids).eq("status", "active")
          : { data: [], error: null };
        if (listingResult.error) throw listingResult.error;

        const listings = (listingResult.data ?? []) as Listing[];
        const listingIds = listings.map((listing) => listing.id);
        const priceResult = listingIds.length
          ? await supabase.from("price_history").select("store_product_id,price,observed_at").in("store_product_id", listingIds).order("observed_at", { ascending: false }).limit(3000)
          : { data: [], error: null };
        if (priceResult.error) throw priceResult.error;

        const latest = new Map<string, Price>();
        for (const price of (priceResult.data ?? []) as Price[]) {
          if (!latest.has(price.store_product_id)) latest.set(price.store_product_id, price);
        }

        const cards: ProductCard[] = baseProducts.map((product) => ({
          ...product,
          listings: listings.filter((listing) => listing.product_id === product.id).map((listing) => {
            const store = activeStores.find((item) => item.id === listing.store_id);
            const price = latest.get(listing.id);
            return {
              id: listing.id,
              storeId: listing.store_id,
              store: store?.name_ar ?? "متجر",
              title: listing.title_at_store,
              url: listing.product_url,
              image: listing.image_url,
              price: price ? Number(price.price) : null,
              observedAt: price?.observed_at ?? null,
            };
          }),
        }));

        if (!alive) return;
        const cats = (categoryResult.data ?? []) as Category[];
        setCategories(cats);
        setProducts(cards);
        setStores(activeStores);
        const firstWithProducts = cats.find((category) => cards.some((product) => product.category_id === category.id));
        setSelected((current) => current || firstWithProducts?.id || cats[0]?.id || "");
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "تعذر تحميل قائمة المنتجات.");
      } finally {
        if (alive) setBusy(false);
      }
    }
    void load();
    return () => { alive = false; };
  }, []);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const product of products) {
      if (product.category_id) map.set(product.category_id, (map.get(product.category_id) ?? 0) + 1);
    }
    return map;
  }, [products]);

  const visibleProducts = useMemo(() => products.filter((product) => product.category_id === selected), [products, selected]);
  const visibleCategories = categories.filter((category) => (counts.get(category.id) ?? 0) > 0);
  const selectedName = categories.find((category) => category.id === selected)?.name_ar ?? "المنتجات";

  return <section className="catalog-section section" id="categories">
    <div className="section-heading"><div><div className="eyebrow">تصفح المنتجات</div><h2>قائمة المنتجات <em>حسب القسم</em></h2></div><p>كل منتج وأسفله عروض المتاجر المتاحة وتاريخ آخر رصد للسعر.</p></div>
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
            const sortedListings = [...product.listings].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
            const pricedListings = sortedListings.filter((listing) => listing.price !== null);
            const best = pricedListings[0];
            const bestIsStale = !!best?.observedAt && Date.now() - new Date(best.observedAt).getTime() > 86400000;
            const displayImage = product.image_url ?? product.listings.find((listing) => listing.image)?.image;
            const storeRows = stores.map((store) => ({
              store,
              listing: product.listings.find((listing) => listing.storeId === store.id) ?? null,
            })).sort((a, b) => (a.listing?.price ?? Infinity) - (b.listing?.price ?? Infinity));

            return <article className="catalog-product" key={product.id}>
              <a className="catalog-product-image" href={"/product/" + product.id}>
                {displayImage ? <img src={displayImage} alt={product.name_ar} loading="lazy" /> : <span>قارن</span>}
              </a>
              <div className="catalog-product-info">
                {product.brand && <small className="catalog-brand">{product.brand}</small>}
                <a className="catalog-product-name" href={"/product/" + product.id}>{product.name_ar}</a>
                {best ? <div className="catalog-best-price"><b>{best.price!.toFixed(2)} ر.س</b><small>{bestIsStale ? "أقل سعر مرصود وقد يكون قديماً لدى " : "أقل سعر لدى "}{best.store}</small></div> : <div className="catalog-best-price"><small>لا يوجد سعر مسجل حالياً</small></div>}
                <div aria-label="أسعار المنتج في المتاجر" style={{ display: "grid", gap: 0, marginTop: 12, borderTop: "1px solid #e5ebe6" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", fontSize: 12, color: "#718078" }}>
                    <b>المتجر</b><b>السعر</b>
                  </div>
                  {storeRows.map(({ store, listing }) => {
                    const isBest = !!listing && listing.price !== null && listing.price === best?.price;
                    const priceLabel = listing?.price !== null && listing?.price !== undefined
                      ? listing.price.toFixed(2) + " ر.س"
                      : "لم يُرصد سعر";
                    return <div key={store.id} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", alignItems: "center", gap: 8, padding: "9px 0", borderTop: "1px solid #edf1ed", fontSize: 12 }}>
                      <span style={{ minWidth: 0 }}>
                        <span style={{ display: "block", fontWeight: 600 }}>{store.name_ar}</span>
                        {listing?.observedAt && <small style={{ display: "block", color: "#89958d", marginTop: 3 }}>آخر تحديث: {new Date(listing.observedAt).toLocaleDateString("ar-SA")}{Date.now() - new Date(listing.observedAt).getTime() > 86400000 ? " · قد يكون السعر قديماً" : ""}</small>}
                      </span>
                      <span style={{ display: "flex", alignItems: "center", gap: 7, whiteSpace: "nowrap" }}>
                        <b style={{ color: isBest ? "#176b50" : "#26372e" }}>{priceLabel}</b>
                        {listing?.url && <a href={listing.url} target="_blank" rel="noreferrer" aria-label={"زيارة " + store.name_ar} title={"زيارة " + store.name_ar} style={{ color: "#176b50", textDecoration: "underline" }}>زيارة</a>}
                      </span>
                    </div>;
                  })}
                </div>
                <a className="catalog-compare-link" href={"/product/" + product.id}>تفاصيل المقارنة وسجل الأسعار ←</a>
              </div>
            </article>;
          })}</div>}
        <p className="catalog-footnote">تُعرض المنتجات المنشورة فقط. السعر هو آخر رصد مسجل وقد يتغير لدى المتجر؛ والمتجر الذي لا يظهر له عرض مطابق يظل بلا سعر.</p>
      </div>
    </div>
  </section>;
}
