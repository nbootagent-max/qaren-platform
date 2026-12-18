"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type Product = { id: string; name_ar: string; name_en: string | null; brand: string | null; model: string | null; description: string | null; image_url: string | null };
type Store = { id: string; name_ar: string };
type Offer = { id: string; store_id: string; title_at_store: string; product_url: string; availability: string };
type Price = { id: number; store_product_id: string; price: number; currency: string; observed_at: string; availability: string };

export function ProductDetails({ productId }: { productId: string }) {
  const [product, setProduct] = useState<Product | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const supabase = getSupabaseBrowserClient();
        const [productResult, storeResult, offerResult] = await Promise.all([
          supabase.from("products").select("id,name_ar,name_en,brand,model,description,image_url").eq("id", productId).eq("status", "active").single(),
          supabase.from("stores").select("id,name_ar").eq("status", "active").order("name_ar"),
          supabase.from("store_products").select("id,store_id,title_at_store,product_url,availability").eq("product_id", productId).eq("status", "active"),
        ]);
        if (productResult.error) throw productResult.error;
        if (storeResult.error) throw storeResult.error;
        if (offerResult.error) throw offerResult.error;

        const activeStores = (storeResult.data ?? []) as Store[];
        const activeOffers = (offerResult.data ?? []) as Offer[];
        const ids = activeOffers.map((offer) => offer.id);
        const historyResult = ids.length
          ? await supabase.from("price_history").select("id,store_product_id,price,currency,observed_at,availability").in("store_product_id", ids).order("observed_at", { ascending: false }).limit(300)
          : { data: [], error: null };
        if (historyResult.error) throw historyResult.error;

        if (alive) {
          setProduct(productResult.data as Product);
          setStores(activeStores);
          setOffers(activeOffers);
          setPrices((historyResult.data ?? []) as Price[]);
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "تعذر تحميل تفاصيل المنتج.");
      } finally {
        if (alive) setLoading(false);
      }
    }
    void load();
    return () => { alive = false; };
  }, [productId]);

  const latest = useMemo(() => {
    const map = new Map<string, Price>();
    for (const price of prices) if (!map.has(price.store_product_id)) map.set(price.store_product_id, price);
    return map;
  }, [prices]);

  const storeRows = useMemo(() => stores.map((store) => {
    const offer = offers.find((item) => item.store_id === store.id) ?? null;
    const price = offer ? latest.get(offer.id) ?? null : null;
    return { store, offer, price };
  }).sort((a, b) => (a.price?.price ?? Infinity) - (b.price?.price ?? Infinity)), [stores, offers, latest]);

  const best = storeRows.find((row) => row.price !== null)?.price ?? null;

  if (loading) return <main className="product-shell">جارٍ تحميل تفاصيل المنتج…</main>;
  if (error || !product) return <main className="product-shell"><p className="admin-message">{error || "المنتج غير موجود أو غير متاح."}</p><a href="/">العودة للبحث</a></main>;

  return <main className="product-shell">
    <header className="admin-top"><a className="brand" href="/">قارن<span>.</span></a><a href="/">العودة للمقارنة</a></header>
    <section className="product-detail-head">
      <div><p className="admin-kicker">تفاصيل المنتج ومقارنة المتاجر</p><h1>{product.name_ar}</h1>{product.brand && <p>{product.brand}{product.model ? " · " + product.model : ""}</p>}{product.description && <p>{product.description}</p>}<small>معرّف المنتج للتنبيهات: <code>{product.id}</code></small></div>
      {product.image_url && <img src={product.image_url} alt={product.name_ar} />}
    </section>
    <section className="admin-panel">
      <h2>مقارنة أسعار المتاجر</h2>
      <p>الأسعار مرتبة من الأقل إلى الأعلى. المتجر الذي لا يظهر له عرض مطابق موضح دون سعر؛ تحقق من السعر النهائي لدى المتجر قبل الشراء.</p>
      <div className="offer-list">
        {storeRows.map(({ store, offer, price }) => <article key={store.id}>
          <div><b>{store.name_ar}</b><small>{offer ? offer.title_at_store + " · " + (offer.availability === "in_stock" ? "متوفر" : offer.availability) : "لم يُرصد عرض مطابق لهذا المنتج"}</small></div>
          <div className="offer-price">
            {price ? <><b>{Number(price.price).toFixed(2)} {price.currency === "SAR" ? "ر.س" : price.currency}</b><small>آخر رصد: {new Date(price.observed_at).toLocaleString("ar-SA")}{Date.now() - new Date(price.observed_at).getTime() > 86400000 ? " · قديم" : ""}</small></> : <small>{offer ? "لا يوجد سعر مسجل" : "غير متوفر حالياً"}</small>}
          </div>
          {offer?.product_url && <a href={offer.product_url} target="_blank" rel="noreferrer">زيارة المتجر</a>}
          {price && best && price.price === best.price && <span className="status-active">الأقل سعراً</span>}
        </article>)}
        {!storeRows.length && <p>لا توجد متاجر مفعلة للمقارنة حالياً.</p>}
      </div>
    </section>
    <section className="admin-panel">
      <h2>سجل تغيّر الأسعار</h2><p>قراءات الأسعار المسجلة من مصادر المتاجر.</p>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>المتجر</th><th>السعر</th><th>التوفر</th><th>وقت الرصد</th></tr></thead><tbody>
        {prices.map((price) => <tr key={price.id}><td>{offers.find((offer) => offer.id === price.store_product_id) ? stores.find((store) => store.id === offers.find((offer) => offer.id === price.store_product_id)?.store_id)?.name_ar ?? "متجر" : "متجر"}</td><td>{Number(price.price).toFixed(2)} {price.currency === "SAR" ? "ر.س" : price.currency}</td><td>{price.availability}</td><td>{new Date(price.observed_at).toLocaleString("ar-SA")}</td></tr>)}
        {!prices.length && <tr><td colSpan={4}>لا يوجد سجل أسعار بعد.</td></tr>}
      </tbody></table></div>
    </section>
  </main>;
}
