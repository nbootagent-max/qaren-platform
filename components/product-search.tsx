"use client";

import { FormEvent, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type Product = { id: string; name_ar: string; brand: string | null; image_url: string | null };
type Listing = { id: string; product_id: string; title_at_store: string; product_url: string; stores: { name_ar: string } | { name_ar: string }[] | null };
type Price = { store_product_id: string; price: number; observed_at: string };
type SearchListing = Omit<Listing, "stores"> & { stores: { name_ar: string } | null; price?: number; observedAt?: string };

export function ProductSearch() {
  const [term, setTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [results, setResults] = useState<Array<{ product: Product; listings: SearchListing[] }>>([]);

  async function saveProduct(productId: string) {
    setSaving(productId); setError("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { window.location.href = "/account"; return; }
      const { error } = await supabase.from("watchlists").insert({ user_id: user.id, product_id: productId });
      if (error && error.code !== "23505") throw error;
      setError(error?.code === "23505" ? "المنتج محفوظ مسبقاً في قائمتك." : "تم حفظ المنتج في قائمة المتابعة.");
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر حفظ المنتج."); }
    finally { setSaving(null); }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = term.trim().replace(/[(),%]/g, " ").replace(/\s+/g, " ");
    if (value.length < 2) { setError("اكتب حرفين على الأقل للبحث."); return; }
    setBusy(true); setError(""); setResults([]);
    try {
      const supabase = getSupabaseBrowserClient();
      // Keep text search separate from barcode lookup. This avoids PostgREST OR-filter
      // parsing issues with Arabic text and punctuation in product names.
      const textPattern = `%${value}%`;
      const [nameResult, brandResult, barcodeResult] = await Promise.all([
        supabase.from("products").select("id,name_ar,brand,image_url")
          .eq("status", "active").ilike("name_ar", textPattern).limit(30),
        supabase.from("products").select("id,name_ar,brand,image_url")
          .eq("status", "active").ilike("brand", textPattern).limit(30),
        /^\d{8,14}$/.test(value)
          ? supabase.from("products").select("id,name_ar,brand,image_url")
              .eq("status", "active").eq("barcode", value).limit(10)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const queryError = nameResult.error ?? brandResult.error ?? barcodeResult.error;
      if (queryError) throw queryError;
      const productMap = new Map<string, Product>();
      for (const product of [...(nameResult.data ?? []), ...(brandResult.data ?? []), ...(barcodeResult.data ?? [])] as Product[]) {
        productMap.set(product.id, product);
      }
      const products = [...productMap.values()].slice(0, 40);
      if (!products.length) { setResults([]); return; }

      const ids = products.map((p) => p.id);
      const { data: listings, error: listingError } = await supabase.from("store_products")
        .select("id,product_id,title_at_store,product_url,stores(name_ar)")
        .in("product_id", ids).eq("status", "active");
      if (listingError) throw listingError;
      const listingIds = (listings ?? []).map((l) => l.id);
      const { data: prices, error: priceError } = listingIds.length
        ? await supabase.from("price_history").select("store_product_id,price,observed_at")
            .in("store_product_id", listingIds).order("observed_at", { ascending: false })
        : { data: [], error: null };
      if (priceError) throw priceError;
      const latest = new Map<string, Price>();
      for (const price of (prices ?? []) as Price[]) {
        if (!latest.has(price.store_product_id)) latest.set(price.store_product_id, price);
      }
      setResults(products.map((product) => ({
        product,
        listings: (listings ?? []).filter((l) => l.product_id === product.id).map((l) => ({
          ...l,
          stores: Array.isArray(l.stores) ? (l.stores[0] ?? null) : l.stores,
          price: latest.get(l.id)?.price,
          observedAt: latest.get(l.id)?.observed_at,
        })),
      })));
    } catch (e) {
      setError(e instanceof Error ? `تعذر إكمال البحث: ${e.message}` : "تعذر إكمال البحث حالياً.");
    } finally { setBusy(false); }
  }

  return <div className="search-area" id="search">
    <form className="search" onSubmit={search}>
      <span>⌕</span>
      <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="ابحث باسم المنتج أو الماركة أو الباركود" aria-label="ابحث عن منتج" />
      <button type="submit" disabled={busy}>{busy ? "جارٍ البحث…" : "قارن الأسعار"}</button>
    </form>
    {error && <p className="search-message" role="alert">{error}</p>}
    {results.length > 0 && <div className="search-results">{results.map(({ product, listings }) =>
      <article className="result-card" key={product.id}>
        <div className="result-title">
          <div><a className="product-detail-link" href={"/product/" + product.id}>{product.name_ar}</a>{product.brand && <small>{product.brand}</small>}</div>
          <button className="save-product" type="button" onClick={() => saveProduct(product.id)} disabled={saving === product.id}>{saving === product.id ? "جارٍ الحفظ…" : "♡ حفظ للمقارنة لاحقاً"}</button>
        </div>
        {listings.length ? listings.map((l) => <div className="listing" key={l.id}>
          <span>{l.stores?.name_ar ?? l.title_at_store}</span>
          <b>{l.price != null ? `${Number(l.price).toFixed(2)} ر.س` : "السعر غير متاح"}</b>
          <a href={l.product_url} target="_blank" rel="noreferrer">زيارة المتجر ↗</a>
          {l.observedAt && <small className="price-observed">آخر رصد: {new Date(l.observedAt).toLocaleString("ar-SA", { dateStyle: "medium", timeStyle: "short" })}{Date.now() - new Date(l.observedAt).getTime() > 86400000 ? " · قد يكون السعر قديماً" : ""}</small>}
        </div>) : <small>لا توجد عروض مسجلة لهذا المنتج حتى الآن.</small>}
      </article>
    )}</div>}
    {!busy && term.trim().length >= 2 && results.length === 0 && !error && <p className="search-message">لم نعثر على منتجات مطابقة حالياً.</p>}
  </div>;
}
