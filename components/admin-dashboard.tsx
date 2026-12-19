"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Json } from "@/types/database";

type Store = {
  id: string; name_ar: string; slug: string; website_url: string;
  status: "active" | "draft" | "archived"; currency: string;
  last_successful_sync_at: string | null;
};
type Connector = { id: string; store_id: string; connector_key: string; access_method: string; status: "planned" | "active" | "paused" | "error"; min_interval_minutes: number; max_interval_minutes: number; stores: { name_ar: string } | null };
type Job = {
  id: string; status: string; job_type: string; products_seen: number;
  prices_changed: number; error_count: number; created_at: string;
};
type ReviewListing = {
  id: string; title_at_store: string; product_url: string; external_id: string | null;
  status: string; stores: { name_ar: string } | null;
  price_history: { price: number; observed_at: string }[];
};
type ReviewProduct = {
  id: string; name_ar: string; brand: string | null; barcode: string | null;
  store_products: ReviewListing[];
};


function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some(value => value !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some(value => value !== "")) rows.push(row);
  return rows;
}

export function AdminDashboard() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [stores, setStores] = useState<Store[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [reviewProducts, setReviewProducts] = useState<ReviewProduct[]>([]);
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);
  const [connectorStore, setConnectorStore] = useState("");
  const [connectorKey, setConnectorKey] = useState("");
  const [accessMethod, setAccessMethod] = useState("official_api");
  const [sourceProvider, setSourceProvider] = useState<"json_feed" | "muwazin" | "store_crawler" | "store_catalog_crawler">("json_feed");
  const [searchTemplate, setSearchTemplate] = useState("/search?q={query}");
  const [productPatterns, setProductPatterns] = useState("/products/,/product/,/p/");
  const [feedUrl, setFeedUrl] = useState("");
  const [itemsPath, setItemsPath] = useState("products");
  const [fieldMapping, setFieldMapping] = useState('{"external_id":"id","title":"name","product_url":"url","price":"price","barcode":"gtin","brand":"brand","model":"model","image_url":"image","currency":"currency","availability":"availability"}');
  const [counts, setCounts] = useState({ products: 0, publishedProducts: 0, pendingProducts: 0, listings: 0, connectors: 0 });
  const [storeName, setStoreName] = useState("");
  const [storeUrl, setStoreUrl] = useState("");
  const [importStoreId, setImportStoreId] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [discoveryBusyStore, setDiscoveryBusyStore] = useState<string | null>(null);
  const [manualSyncId, setManualSyncId] = useState<string | null>(null);
  const [discoveryReport, setDiscoveryReport] = useState<{ store: Store; storeId: string; storeName: string; candidates: { kind: string; url: string; label: string; confidence: string; sample_count?: number }[]; diagnostics: { check: string; status: string; detail?: string }[]; notes: string[]; sitemap_url_count?: number; product_samples: { name: string; price: string; currency: string; gtin: string }[] } | null>(null);

  const loadDashboard = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    const [storeResult, productResult, publishedProductResult, pendingProductResult, listingResult, connectorResult, connectorListResult, jobResult, reviewResult] = await Promise.all([
      supabase.from("stores").select("id,name_ar,slug,website_url,status,currency,last_successful_sync_at").order("created_at", { ascending: false }),
      supabase.from("products").select("id", { count: "exact", head: true }),
      supabase.from("products").select("id", { count: "exact", head: true }).eq("status", "active"),
      supabase.from("products").select("id", { count: "exact", head: true }).eq("status", "draft"),
      supabase.from("store_products").select("id", { count: "exact", head: true }),
      supabase.from("store_connectors").select("id", { count: "exact", head: true }),
      supabase.from("store_connectors").select("id,store_id,connector_key,access_method,status,min_interval_minutes,max_interval_minutes,stores(name_ar)").order("created_at", { ascending: false }),
      supabase.from("scraping_jobs").select("id,status,job_type,products_seen,prices_changed,error_count,created_at").order("created_at", { ascending: false }).limit(8),
      supabase.from("products").select("id,name_ar,brand,barcode,store_products(id,title_at_store,product_url,external_id,status,stores(name_ar),price_history(price,observed_at))").eq("status", "draft").order("created_at", { ascending: false }).limit(30),
    ]);
    const failure = storeResult.error || productResult.error || publishedProductResult.error || pendingProductResult.error || listingResult.error || connectorResult.error || connectorListResult.error || jobResult.error || reviewResult.error;
    if (failure) throw failure;
    setStores((storeResult.data ?? []) as Store[]);
    setConnectors((connectorListResult.data ?? []) as unknown as Connector[]);
    setReviewProducts((reviewResult.data ?? []) as unknown as ReviewProduct[]);
    setCounts({ products: productResult.count ?? 0, publishedProducts: publishedProductResult.count ?? 0, pendingProducts: pendingProductResult.count ?? 0, listings: listingResult.count ?? 0, connectors: connectorResult.count ?? 0 });
    setJobs((jobResult.data ?? []) as Job[]);
  }, []);

  useEffect(() => {
    let alive = true;
    async function checkAccess() {
      try {
        const supabase = getSupabaseBrowserClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!alive) return;
        if (user) {
          setUserId(user.id);
          const { data: profile, error } = await supabase.from("profiles").select("role").eq("id", user.id).single();
          if (error) throw error;
          if (profile?.role === "admin") {
            setAuthorized(true);
            await loadDashboard();
          } else {
            setMessage("هذا الحساب لا يملك صلاحية مدير النظام.");
          }
        }
      } catch (error) {
        if (alive) setMessage(error instanceof Error ? error.message : "تعذر التحقق من الصلاحيات.");
      } finally {
        if (alive) setLoading(false);
      }
    }
    void checkAccess();
    return () => { alive = false; };
  }, [loadDashboard]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("تعذر قراءة الحساب بعد تسجيل الدخول.");
      const { data: profile, error: profileError } = await supabase.from("profiles").select("role").eq("id", user.id).single();
      if (profileError) throw profileError;
      if (profile?.role !== "admin") {
        await supabase.auth.signOut();
        throw new Error("هذا الحساب ليس حساب مدير. اطلب تفعيل صلاحية المدير.");
      }
      setUserId(user.id); setAuthorized(true); await loadDashboard();
    } catch (error) { setMessage(error instanceof Error ? error.message : "تعذر تسجيل الدخول."); }
    finally { setBusy(false); }
  }

  async function addStore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const supabase = getSupabaseBrowserClient();
      const parsedUrl = new URL(storeUrl.trim());
      if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname || parsedUrl.username || parsedUrl.password) {
        throw new Error("استخدم رابط متجر HTTPS عاماً ومن دون بيانات دخول؛ الفحص الآمن لا يقبل HTTP.");
      }
      const normalizedHost = (hostname: string) => hostname.toLowerCase().replace(/^www\\./, "");
      const host = normalizedHost(parsedUrl.hostname);
      const { data: existingStores, error: lookupError } = await supabase
        .from("stores").select("id,website_url").limit(500);
      if (lookupError) throw lookupError;
      const existing = (existingStores ?? []).find((store: { id: string; website_url: string }) => {
        try { return normalizedHost(new URL(store.website_url).hostname) === host; }
        catch { return false; }
      });
      let savedStore: Store;
      if (existing) {
        const { data, error } = await supabase.from("stores").update({
          name_ar: storeName.trim(), website_url: parsedUrl.toString(), currency: "SAR", country_code: "SA",
        }).eq("id", existing.id).select("id,name_ar,slug,website_url,status,currency,last_successful_sync_at").single();
        if (error) throw error;
        savedStore = data as Store;
      } else {
        const slug = host.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const { data, error } = await supabase.from("stores").insert({
          name_ar: storeName.trim(), slug, website_url: parsedUrl.toString(),
          status: "draft", currency: "SAR", country_code: "SA",
        }).select("id,name_ar,slug,website_url,status,currency,last_successful_sync_at").single();
        if (error) {
          if (error.code === "23505") throw new Error("تعذرت الإضافة لأن رمز المتجر مستخدم مسبقاً. حدّث قائمة المتاجر أو راجع المتجر المسجل.");
          throw error;
        }
        savedStore = data as Store;
      }
      setStoreName("");
      setStoreUrl("");
      await loadDashboard();
      setMessage("تم حفظ الموقع كمسودة. يبدأ الآن تحليل مصادر المنتجات والأسعار.");
      await discoverStore(savedStore);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذرت إضافة الموقع أو تحليله. تحقق من صلاحيات المدير وتشغيل خدمة الجامع.");
    } finally {
      setBusy(false);
    }
  }

  async function addConnector(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const supabase = getSupabaseBrowserClient();
      let config: Json;
      let selectedAccessMethod = accessMethod;
      let minInterval = 360;
      if (sourceProvider === "muwazin") {
        if (!connectorKey.trim()) throw new Error("أدخل مفتاحاً للموصل مثل muwazin_catalog.");
        config = { provider: "muwazin", catalog_import: true, catalog_page_size: 200, max_products_per_run: 20 };
        selectedAccessMethod = "official_api";
        minInterval = 1440;
      } else if (sourceProvider === "store_catalog_crawler") {
        const store = stores.find(item => item.id === connectorStore);
        if (!store?.website_url) throw new Error("المتجر المحدد لا يحتوي على رابط موقع.");
        const parsedStore = new URL(store.website_url);
        if (parsedStore.protocol !== "https:") throw new Error("جامع الصفحات يتطلب رابط متجر HTTPS.");
        config = { provider: "store_catalog_crawler", store_url: parsedStore.origin, product_url_patterns: productPatterns.split(",").map(value => value.trim()).filter(Boolean), max_product_pages: 50, max_sitemaps: 10, max_discovered_pages: 20000, request_delay_seconds: 3, catalog_offset: 0 };
        selectedAccessMethod = "merchant_feed";
        minInterval = 720;
      } else if (sourceProvider === "store_crawler") {
        const store = stores.find(item => item.id === connectorStore);
        if (!store?.website_url) throw new Error("المتجر المحدد لا يحتوي على رابط موقع.");
        const parsedStore = new URL(store.website_url);
        if (parsedStore.protocol !== "https:") throw new Error("جامع الصفحات يتطلب رابط متجر HTTPS.");
        if (!searchTemplate.includes("{query}") && !searchTemplate.includes("{barcode}")) throw new Error("قالب البحث يجب أن يحتوي {query} أو {barcode}.");
        config = { provider: "store_crawler", store_url: parsedStore.origin, search_url_template: searchTemplate.trim(), product_url_patterns: productPatterns.split(",").map(value => value.trim()).filter(Boolean), max_search_queries: 10, max_product_pages: 30, request_delay_seconds: 3 };
        selectedAccessMethod = "merchant_feed";
        minInterval = 360;
      } else {
        const parsedFeed = new URL(feedUrl);
        if (parsedFeed.protocol !== "https:") throw new Error("يجب أن يكون رابط Feed آمناً باستخدام HTTPS.");
        let mapping: Record<string, string>;
        try { mapping = JSON.parse(fieldMapping) as Record<string, string>; } catch { throw new Error("صيغة ربط الحقول JSON غير صحيحة."); }
        config = { feed_url: parsedFeed.toString(), items_path: itemsPath.trim() || "products", field_mapping: mapping };
      }
      const { error } = await supabase.from("store_connectors").insert({ store_id: connectorStore, connector_key: connectorKey.trim(), access_method: selectedAccessMethod, status: "planned", min_interval_minutes: minInterval, max_interval_minutes: 1440, config });
      if (error) throw error;
      setConnectorKey(""); setFeedUrl(""); setItemsPath("products"); setSourceProvider("json_feed"); setMessage(sourceProvider === "muwazin" ? "تم تسجيل موصل Muwazin بحالة مخطط. أضف MUWAZIN_API_KEY على الخادم واستخدم خطة مدفوعة قبل التشغيل التجاري، ثم فعّل الموصل."  : sourceProvider === "store_catalog_crawler" ? "تم تسجيل جامع الكتالوج الكامل بحالة مخطط. سيستورد روابط المنتجات من خرائط الموقع على دفعات بعد اجتياز فحص robots.txt." : sourceProvider === "store_crawler" ? "تم تسجيل جامع صفحات المتجر بحالة مخطط. راجع شروط المتجر واختبر القالب قبل التفعيل." : "تم تسجيل الموصل بحالة مخطط فقط. راجع إعدادات مصدر البيانات ثم فعّله بعد التحقق من الإذن وصحة الموجز.");
      await loadDashboard();
    } catch (error) { setMessage(error instanceof Error ? error.message : "تعذرت إضافة الموصل."); }
    finally { setBusy(false); }
  }


  async function importProducts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!importFile || !importStoreId) { setMessage("اختر المتجر وملف CSV أولاً."); return; }
    setImportBusy(true); setMessage("");
    let added = 0, skipped = 0, failed = 0;
    try {
      const rows = parseCsv((await importFile.text()).replace(/^\uFEFF/, ""));
      if (rows.length < 2) throw new Error("الملف فارغ أو لا يحتوي على صفوف منتجات.");
      const headers = rows[0].map(h => h.toLowerCase().replace(/[\s-]+/g, "_"));
      const col = (...names: string[]) => headers.findIndex(h => names.includes(h));
      const nameCol = col("name_ar", "name", "title", "product_name");
      const urlCol = col("product_url", "url", "link");
      const priceCol = col("price", "current_price");
      const barcodeCol = col("barcode", "gtin", "ean", "upc");
      const brandCol = col("brand", "maker");
      const modelCol = col("model", "sku_model");
      const imageCol = col("image_url", "image", "image_link");
      if (nameCol < 0 || urlCol < 0 || priceCol < 0) throw new Error("الأعمدة المطلوبة: name_ar أو name، وproduct_url أو url، وprice.");
      const supabase = getSupabaseBrowserClient();
      for (const row of rows.slice(1)) {
        try {
          const name = row[nameCol]?.trim();
          const productUrl = row[urlCol]?.trim();
          const price = Number((row[priceCol] ?? "").replace(/[^0-9.]/g, ""));
          const barcode = barcodeCol >= 0 ? row[barcodeCol]?.trim() : "";
          if (!name || !productUrl || !Number.isFinite(price) || price <= 0) { skipped++; continue; }
          const parsedUrl = new URL(productUrl);
          if (parsedUrl.protocol !== "https:") { skipped++; continue; }
          const normalized = name.toLocaleLowerCase("ar").replace(/\s+/g, " ").trim();
          let query = supabase.from("products").select("id").limit(1);
          query = barcode ? query.eq("barcode", barcode) : query.eq("normalized_name", normalized);
          const { data: found, error: findError } = await query;
          if (findError) throw findError;
          let productId = found?.[0]?.id;
          if (!productId) {
            const { data: created, error: createError } = await supabase.from("products").insert({
              name_ar: name.slice(0, 250), barcode: barcode || null,
              brand: brandCol >= 0 ? row[brandCol] || null : null,
              model: modelCol >= 0 ? row[modelCol] || null : null,
              image_url: imageCol >= 0 ? row[imageCol] || null : null,
              normalized_name: normalized, status: "active"
            }).select("id").single();
            if (createError) throw createError;
            productId = created.id;
          }
          const externalId = barcode || parsedUrl.toString();
          const { data: listing, error: listingError } = await supabase.from("store_products").upsert({
            store_id: importStoreId, product_id: productId, external_id: externalId,
            title_at_store: name.slice(0, 250), product_url: parsedUrl.toString(),
            image_url: imageCol >= 0 ? row[imageCol] || null : null,
            currency: "SAR", availability: "unknown", is_verified_match: false,
            match_method: "manual", match_confidence: 0.5, last_seen_at: new Date().toISOString(),
            last_price_at: new Date().toISOString(), status: "active"
          }, { onConflict: "store_id,external_id" }).select("id").single();
          if (listingError) throw listingError;
          const { data: latest, error: latestError } = await supabase.from("price_history").select("price").eq("store_product_id", listing.id).order("observed_at", { ascending: false }).limit(1);
          if (latestError) throw latestError;
          if (!latest?.length || Number(latest[0].price) !== price) {
            const { error: priceError } = await supabase.from("price_history").insert({ store_product_id: listing.id, price, currency: "SAR", observed_at: new Date().toISOString(), source_reference: "admin_csv_import" });
            if (priceError) throw priceError;
          }
          added++;
        } catch (error) {
          failed++;
          console.error("CSV import row failed", error);
        }
      }
      setMessage(`اكتمل الاستيراد: ${added} سجل ناجح، ${skipped} صف متجاوز، ${failed} أخطاء. المنتجات المستوردة لا تُعد مطابقة بين المتاجر تلقائياً إلا بعد تحقق الباركود أو المراجعة.`);
      await loadDashboard();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذر استيراد الملف.");
    } finally { setImportBusy(false); }
  }

  async function approveListing(product: ReviewProduct, listing: ReviewListing) {
    const confirmed = window.confirm(
      `اعتماد يدوي للمنتج «${product.name_ar}» من متجر ${listing.stores?.name_ar ?? "المتجر"}؟ تأكد من تطابق الاسم والعلامة التجارية والحجم والعبوة. هذا الاعتماد لا يعني وجود سعر من متجر آخر.`
    );
    if (!confirmed) return;
    setReviewBusyId(listing.id);
    setMessage("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { error } = await supabase.rpc("admin_approve_store_listing", {
        p_product_id: product.id,
        p_store_product_id: listing.id,
      });
      if (error) throw error;
      setMessage("تم اعتماد المنتج يدوياً ونشر عرضه الحالي. ستظهر مقارنة المتاجر الأخرى عند توفر عروض مطابقة ومعتمدة.");
      await loadDashboard();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذر اعتماد المنتج.");
    } finally {
      setReviewBusyId(null);
    }
  }

  function prepareConnectorFromDiscovery(store: Store, candidate: { kind: string; url: string; label: string }) {
    setConnectorStore(store.id);
    setConnectorKey(`${store.slug}_${candidate.kind === "feed" ? "feed" : "catalog"}`);
    if (candidate.kind === "schema_product_offers") {
      setSourceProvider("store_catalog_crawler");
      setAccessMethod("merchant_feed");
      setProductPatterns("/products/,/product/,/p/,/item/");
      setMessage("تم تجهيز إعداد جامع صفحات الكتالوج كمسودة. راجع شروط الموقع وrobots.txt قبل تسجيل الموصل أو تفعيله.");
    } else if (candidate.kind === "feed" && /json/i.test(candidate.label)) {
      setSourceProvider("json_feed");
      setAccessMethod("merchant_feed");
      setFeedUrl(candidate.url);
      setItemsPath("products");
      setMessage("تم تعبئة رابط JSON Feed المكتشف. تحقق من بنية الاستجابة وربط الحقول قبل تسجيل الموصل.");
    } else {
      setMessage("المصدر المكتشف ليس JSON Feed مؤكداً؛ لا يمكن تحويله تلقائياً إلى موصل. استخدم API/Feed موثقاً أو راجع بنية المصدر يدوياً.");
      return;
    }
    document.getElementById("qaren-connector-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function discoverStore(store: Store) {
    setDiscoveryBusyStore(store.id);
    setDiscoveryReport(null);
    setMessage("جارٍ فحص الموقع بحثاً عن مصادر منتجات عامة…");
    try {
      const response = await fetch("/api/admin/discover-store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId: store.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "تعذر فحص مصادر المتجر.");
      setDiscoveryReport({ store, storeId: store.id, storeName: store.name_ar, ...result });
      setMessage("اكتمل الفحص. راجع المصادر المكتشفة؛ لم يتم تفعيل أي موصل أو نشر أي سعر تلقائياً.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذر فحص المتجر.");
    } finally {
      setDiscoveryBusyStore(null);
    }
  }

  async function setConnectorStatus(connector: Connector, status: Connector["status"]) {
    const supabase = getSupabaseBrowserClient();
    const { error } = await supabase.from("store_connectors").update({ status }).eq("id", connector.id);
    if (error) { setMessage(error.message); return; }
    setConnectors(items => items.map(item => item.id === connector.id ? { ...item, status } : item));
  }

  async function runConnectorNow(connector: Connector) {
    if (connector.status !== "active") {
      setMessage("فعّل الموصل أولاً قبل تشغيل المزامنة اليدوية.");
      return;
    }
    setManualSyncId(connector.id);
    setMessage("");
    try {
      const response = await fetch("/api/admin/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectorId: connector.id }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "تعذر تشغيل المزامنة.");
      setMessage("تم إرسال طلب المزامنة. ستظهر النتيجة في سجل المهام بعد انتهاء الجمع.");
      await loadDashboard();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذر الاتصال بجامع الأسعار.");
    } finally {
      setManualSyncId(null);
    }
  }

  async function toggleStore(store: Store) {
    const supabase = getSupabaseBrowserClient();
    const next = store.status === "active" ? "archived" : "active";
    const { error } = await supabase.from("stores").update({ status: next }).eq("id", store.id);
    if (error) { setMessage(error.message); return; }
    setStores(current => current.map(item => item.id === store.id ? { ...item, status: next } : item));
  }

  async function signOut() {
    const supabase = getSupabaseBrowserClient();
    await supabase.auth.signOut(); setAuthorized(false); setUserId(null); setStores([]); setMessage("تم تسجيل الخروج.");
  }

  if (loading) return <main className="admin-shell"><p>جارٍ التحقق من صلاحية الدخول…</p></main>;
  if (!authorized) return <main className="admin-shell"><section className="admin-login">
    <a className="brand" href="/">قارن<span>.</span></a><p className="admin-kicker">لوحة التحكم</p>
    <h1>مرحباً بعودتك</h1><p>سجّل الدخول بحساب المدير لإدارة المتاجر والبيانات.</p>
    <form onSubmit={signIn}><label>البريد الإلكتروني<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required autoComplete="username"/></label>
    <label>كلمة المرور<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required autoComplete="current-password"/></label>
    <button disabled={busy}>{busy ? "جارٍ الدخول…" : "تسجيل الدخول"}</button></form>
    {message && <p className="admin-message" role="alert">{message}</p>}<a href="/" className="admin-back">العودة إلى الموقع</a>
  </section></main>;

  return <main className="admin-shell">
    <header className="admin-top"><a className="brand" href="/">قارن<span>.</span></a><div><span>لوحة الإدارة</span><button className="admin-quiet" onClick={signOut}>تسجيل الخروج</button></div></header>
    <section className="admin-heading"><div><p className="admin-kicker">نظرة عامة</p><h1>إدارة المنصة</h1><p>إدارة المتاجر ومراقبة حالة البيانات ومهام التحديث.</p></div><span className="admin-role">مدير النظام</span></section>
    {message && <p className="admin-message" role="status">{message}</p>}
    <section className="admin-metrics">
      <article><span>إجمالي المنتجات</span><b>{counts.products}</b></article><article><span>منتجات منشورة</span><b>{counts.publishedProducts}</b></article><article><span>بانتظار المراجعة</span><b>{counts.pendingProducts}</b></article><article><span>عروض المتاجر</span><b>{counts.listings}</b></article><article><span>موصلات المتاجر</span><b>{counts.connectors}</b></article><article><span>المتاجر المسجلة</span><b>{stores.length}</b></article>
    </section>
    <section className="admin-panel">
      <div className="admin-panel-title"><div><h2>مراجعة المنتجات قبل النشر</h2><p>المنتجات المستوردة تبقى مخفية حتى يراجعها المدير ويؤكد تطابق بياناتها.</p></div></div>
      <p className="admin-footnote">الاعتماد هنا يدوي، وليس استنتاجاً من رقم SKU أو رقم الموديل. راجع اسم المنتج والعلامة التجارية والوزن/الحجم وعدد القطع. المنتج المعتمد من متجر واحد قد يظهر بسعر متجر واحد فقط إلى أن تتوفر عروض أخرى مطابقة.</p>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>المنتج</th><th>المتجر</th><th>العرض لدى المتجر</th><th>الباركود</th><th>آخر سعر مرصود</th><th>الإجراء</th></tr></thead><tbody>
        {reviewProducts.flatMap(product => product.store_products.filter(listing => listing.status === "draft").map(listing => {
          const latestPrice = [...(listing.price_history ?? [])].sort((a, b) => Date.parse(b.observed_at) - Date.parse(a.observed_at))[0];
          return <tr key={listing.id}>
            <td>{product.name_ar}{product.brand ? <small> · {product.brand}</small> : null}</td>
            <td>{listing.stores?.name_ar ?? "—"}</td>
            <td><a href={listing.product_url} target="_blank" rel="noreferrer">{listing.title_at_store}</a></td>
            <td>{product.barcode || "غير متوفر"}</td>
            <td>{latestPrice ? `${latestPrice.price} ر.س` : "—"}</td>
            <td><button className="admin-quiet" disabled={reviewBusyId === listing.id} onClick={() => approveListing(product, listing)}>{reviewBusyId === listing.id ? "جارٍ الاعتماد…" : "اعتماد يدوي"}</button></td>
          </tr>;
        }))}
        {!reviewProducts.some(product => product.store_products.some(listing => listing.status === "draft")) && <tr><td colSpan={6}>لا توجد منتجات بانتظار المراجعة حالياً.</td></tr>}
      </tbody></table></div>
    </section>

    <section className="admin-panel"><div className="admin-panel-title"><div><h2>المتاجر</h2><p>أضف المتاجر التي ستُربط لاحقاً بمصادر أسعار موثوقة.</p></div></div>
      <form className="store-form" onSubmit={addStore}><label>اسم المتجر<input value={storeName} onChange={e=>setStoreName(e.target.value)} placeholder="مثال: متجر تجريبي" required/></label><label>رابط الموقع<input type="url" value={storeUrl} onChange={e=>setStoreUrl(e.target.value)} placeholder="https://example.com" required/></label><button disabled={busy}>{busy ? "جارٍ الحفظ والتحليل…" : "إضافة الموقع وتحليله"}</button></form>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>المتجر</th><th>الموقع</th><th>الحالة</th><th>آخر مزامنة ناجحة</th><th>إجراء</th></tr></thead><tbody>
        {stores.map(store=><tr key={store.id}><td>{store.name_ar}</td><td><a href={store.website_url} target="_blank" rel="noreferrer">{store.website_url}</a></td><td><span className={store.status==="active"?"status-active":"status-muted"}>{store.status==="active"?"نشط":store.status==="draft"?"قيد الإعداد":"مؤرشف"}</span></td><td>{store.last_successful_sync_at ? new Date(store.last_successful_sync_at).toLocaleString("ar-SA") : "لم تتم المزامنة"}</td><td><button className="admin-quiet" disabled={!!discoveryBusyStore} onClick={()=>discoverStore(store)}>{discoveryBusyStore===store.id?"جارٍ الفحص…":"فحص مصادر الأسعار"}</button> <button className="admin-quiet" onClick={()=>toggleStore(store)}>{store.status==="active"?"أرشفة":store.status==="draft"?"تفعيل":"إعادة تفعيل"}</button></td></tr>)}
        {!stores.length && <tr><td colSpan={5}>لا توجد متاجر مسجلة. أضف أول متجر من النموذج أعلاه.</td></tr>}
      </tbody></table></div>
      {discoveryReport && <div className="admin-discovery-report">
        <h3>نتيجة فحص: {discoveryReport.storeName}</h3>
        <p>المصادر المرشحة: {discoveryReport.candidates.length} · عينات عروض منظمة: {discoveryReport.product_samples.length} · روابط خريطة الموقع: {discoveryReport.sitemap_url_count ?? 0}</p>
        <p className="admin-footnote">تحليل مبدئي للطريقة: {discoveryReport.candidates.some(item => item.kind === "feed") ? "عُثر على موجز بيانات محتمل؛ افحصه واعتمد عنوانه وحقوله قبل إعداد موصل Feed." : discoveryReport.candidates.some(item => item.kind === "schema_product_offers") ? "عُثر على بيانات Product/Offer منظمة؛ يمكن اختبار جامع صفحات المنتجات المسموح بها على عينة محدودة." : "لم يُكتشف Feed أو ترميز أسعار كافٍ؛ يلزم فحص يدوي أو الحصول على API/Feed رسمي من المتجر."} لا يبدأ الاستيراد الكامل قبل مراجعة شروط المصدر واختبار عينة.</p>
        {discoveryReport.candidates.map((candidate, index)=><article key={candidate.kind+candidate.url+index}>
          <strong>{candidate.kind==="schema_product_offers"?"بيانات منتجات وأسعار منظمة":candidate.kind==="feed"?"موجز بيانات":"مؤشر منصة"}</strong>
          <span> · الثقة: {candidate.confidence}</span>
          <p>{candidate.label}</p><a href={candidate.url} target="_blank" rel="noreferrer">{candidate.url}</a>
          {(candidate.kind === "schema_product_offers" || candidate.kind === "feed") && <button type="button" className="admin-quiet" onClick={() => prepareConnectorFromDiscovery(discoveryReport.store, candidate)}>تجهيز إعداد الموصل</button>}
        </article>)}
        {discoveryReport.product_samples.length>0 && <div><h4>عينات أسعار مستخرجة (للمراجعة فقط)</h4>{discoveryReport.product_samples.slice(0,8).map((item,index)=><p key={index}>{item.name || "منتج بلا اسم"} — {item.price} {item.currency} {item.gtin ? "· باركود "+item.gtin : ""}</p>)}</div>}
        <details><summary>تفاصيل الفحص</summary>{discoveryReport.diagnostics.map((item,index)=><p key={index}>{item.check}: {item.status} {item.detail || ""}</p>)}</details>
        {discoveryReport.notes.map((note,index)=><p className="admin-footnote" key={index}>{note}</p>)}
      </div>}
    </section>

    <section className="admin-panel"><div className="admin-panel-title"><div><h2>استيراد المنتجات والأسعار</h2><p>ارفع ملف CSV لكل متجر. استخدم الأعمدة الموضحة في نموذج CSV، وتُسجل الأسعار مع وقت الاستيراد.</p></div></div>
      <form className="store-form" onSubmit={importProducts}>
        <label>المتجر<select value={importStoreId} onChange={e=>setImportStoreId(e.target.value)} required><option value="">اختر المتجر</option>{stores.filter(s=>s.status!=="archived").map(s=><option key={s.id} value={s.id}>{s.name_ar}</option>)}</select></label>
        <label>ملف المنتجات CSV<input type="file" accept=".csv,text/csv" onChange={e=>setImportFile(e.target.files?.[0] ?? null)} required/></label>
        <button disabled={importBusy || !importFile || !importStoreId}>{importBusy ? "جارٍ الاستيراد…" : "استيراد المنتجات والأسعار"}</button>
      </form>
      <p className="admin-footnote">الحقول الإلزامية: name_ar أو name، وproduct_url أو url، وprice. الحقول الاختيارية: barcode، brand، model، image_url. الترميز UTF-8 والفاصل فاصلة. لا ترفع بيانات غير مصرح باستخدامها.</p>
      <a className="admin-quiet" href="/qaren-products-template.csv" download>تحميل نموذج CSV</a>
    </section>
    <section className="admin-panel"><div className="admin-panel-title"><div><h2>موصلات مصادر الأسعار</h2><p>سجّل نوع المصدر ومفتاح الموصل ومعدل التحديث. الموصل الجديد يبقى مخططاً حتى برمجة واختبار مصدره.</p></div></div>
      <form id="qaren-connector-form" className="store-form" onSubmit={addConnector}>
        <label>المتجر<select value={connectorStore} onChange={e=>setConnectorStore(e.target.value)} required><option value="">اختر متجراً</option>{stores.filter(s=>s.status!=="archived").map(s=><option key={s.id} value={s.id}>{s.name_ar}</option>)}</select></label>
        <label>مفتاح الموصل<input value={connectorKey} onChange={e=>setConnectorKey(e.target.value)} placeholder="مثال: store_official_api" required/></label>
        <label>نوع المصدر<select value={sourceProvider} onChange={e=>{const value=e.target.value as "json_feed" | "muwazin" | "store_crawler" | "store_catalog_crawler";setSourceProvider(value);if(value==="muwazin"){setConnectorKey("muwazin_catalog");setAccessMethod("official_api");}else{setConnectorKey("");}}}><option value="json_feed">JSON Feed من المتجر</option><option value="store_crawler">بحث وصفحات المتجر العامة</option><option value="store_catalog_crawler">جرد الكتالوج الكامل من Sitemap</option><option value="muwazin">Muwazin Data API (مصدر مرخّص)</option></select></label>
        {sourceProvider === "muwazin" ? (
          <p className="admin-footnote">هذا الموصل يستورد أول صفحة حتى 200 منتج من كتالوج Muwazin، ثم يحدّث الباركودات ويغذي كل متجر محلي يطابق رمز السلسلة (مثل panda وothaim). يتطلب MUWAZIN_API_KEY في ملف .env.collector. مفتاح التقييم يسمح بـ200 منتج تصفح إجمالاً للاختبار فقط؛ التشغيل التجاري يتطلب خطة مدفوعة.</p>
         ) : sourceProvider === "store_catalog_crawler" ? (
          <>
            <label>مسارات صفحات المنتج (افصل بينها بفواصل)<input value={productPatterns} onChange={e=>setProductPatterns(e.target.value)} placeholder="/products/,/product/,/p/"/></label>
            <p className="admin-footnote">يجرد روابط المنتجات من خرائط Sitemap المعلنة في robots.txt، ويستورد حتى 50 صفحة في الدورة مع حفظ موضع الاستكمال. يقرأ صفحات المنتجات المسموح بها فقط، ويستبعد كل ما ليس غذائياً. يبقى الموصل مخططاً حتى التحقق من موافقة المتجر ونجاح فحص robots.txt.</p>
          </>
        ) : sourceProvider === "store_crawler" ? (
          <>
            <label>قالب رابط البحث داخل المتجر<input value={searchTemplate} onChange={e=>setSearchTemplate(e.target.value)} placeholder="/search?q={query}" required/></label>
            <label>مسارات صفحات المنتج (افصل بينها بفواصل)<input value={productPatterns} onChange={e=>setProductPatterns(e.target.value)} placeholder="/products/,/product/,/p/"/></label>
            <p className="admin-footnote">يبحث في المتجر باستخدام اسم المنتج أو الباركود، ثم يزور صفحات المنتج العامة ويقرأ بيانات السعر المنظمة. القالب يدعم {"{query}"} و{"{barcode}"}؛ مثال /search?q={"{query}"}. يلتزم robots.txt ويوقف المصدر عند الحظر أو حد الطلبات. يلزم الإذن وشروط استخدام المتجر.</p>
          </>
        ) : (
          <>
            <label>طريقة الوصول<select value={accessMethod} onChange={e=>setAccessMethod(e.target.value)}><option value="official_api">API رسمي</option><option value="merchant_feed">ملف Feed مصرح</option><option value="affiliate_feed">Feed شريك/عمولة</option></select></label>
            <label>رابط Feed (HTTPS)<input type="url" value={feedUrl} onChange={e=>setFeedUrl(e.target.value)} placeholder="https://merchant.example/api/products" required/></label>
            <label>مسار مصفوفة المنتجات<input value={itemsPath} onChange={e=>setItemsPath(e.target.value)} placeholder="products أو data.items"/></label>
            <label>ربط حقول JSON<textarea rows={4} value={fieldMapping} onChange={e=>setFieldMapping(e.target.value)} spellCheck={false}/></label>
          </>
        )}
        <button disabled={busy || !stores.some(s=>s.status!=="archived")}>تسجيل الموصل</button>
      </form>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>المتجر</th><th>المفتاح</th><th>المصدر</th><th>الحالة</th><th>الحد الأدنى</th><th>الحد الأقصى</th><th>إجراء</th></tr></thead><tbody>
        {connectors.map(item=><tr key={item.id}><td>{item.stores?.name_ar??item.store_id}</td><td>{item.connector_key}</td><td>{item.access_method}</td><td>{item.status}</td><td>{item.min_interval_minutes} دقيقة</td><td>{item.max_interval_minutes} دقيقة</td><td><button className="admin-quiet" disabled={manualSyncId===item.id || item.status!=="active"} onClick={()=>runConnectorNow(item)}>{manualSyncId===item.id?"جارٍ الإرسال…":"مزامنة الآن"}</button> <button className="admin-quiet" onClick={()=>setConnectorStatus(item,item.status==="active"?"paused":"active")}>{item.status==="active"?"إيقاف":item.status==="paused"?"استئناف":"تفعيل"}</button></td></tr>)}
        {!connectors.length&&<tr><td colSpan={7}>لا توجد موصلات مسجلة بعد.</td></tr>}
      </tbody></table></div>
    </section>
    <section className="admin-panel"><div className="admin-panel-title"><div><h2>آخر مهام التحديث</h2><p>سجل موجز للمهام المسجلة في قاعدة البيانات.</p></div></div>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>التاريخ</th><th>النوع</th><th>الحالة</th><th>منتجات مرصودة</th><th>تغيّر الأسعار</th><th>الأخطاء</th></tr></thead><tbody>
        {jobs.map(job=><tr key={job.id}><td>{new Date(job.created_at).toLocaleString("ar-SA")}</td><td>{job.job_type}</td><td>{job.status}</td><td>{job.products_seen}</td><td>{job.prices_changed}</td><td>{job.error_count}</td></tr>)}
        {!jobs.length && <tr><td colSpan={6}>لا توجد مهام مسجلة بعد. لن تظهر بيانات حتى تفعيل موصلات مصادر الأسعار.</td></tr>}
      </tbody></table></div>
    </section>
    <p className="admin-footnote">حساب المدير: {userId?.slice(0,8)}… · لا تُعرض أسعار تجريبية أو بيانات غير مرصودة.</p>
  </main>;
}
