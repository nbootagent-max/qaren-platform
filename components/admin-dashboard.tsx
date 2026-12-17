"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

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
  const [connectorStore, setConnectorStore] = useState("");
  const [connectorKey, setConnectorKey] = useState("");
  const [accessMethod, setAccessMethod] = useState("official_api");
  const [feedUrl, setFeedUrl] = useState("");
  const [itemsPath, setItemsPath] = useState("products");
  const [fieldMapping, setFieldMapping] = useState('{"external_id":"id","title":"name","product_url":"url","price":"price","barcode":"gtin","brand":"brand","model":"model","image_url":"image","currency":"currency","availability":"availability"}');
  const [counts, setCounts] = useState({ products: 0, listings: 0, connectors: 0 });
  const [storeName, setStoreName] = useState("");
  const [storeUrl, setStoreUrl] = useState("");

  const loadDashboard = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    const [storeResult, productResult, listingResult, connectorResult, connectorListResult, jobResult] = await Promise.all([
      supabase.from("stores").select("id,name_ar,slug,website_url,status,currency,last_successful_sync_at").order("created_at", { ascending: false }),
      supabase.from("products").select("id", { count: "exact", head: true }),
      supabase.from("store_products").select("id", { count: "exact", head: true }),
      supabase.from("store_connectors").select("id", { count: "exact", head: true }),
      supabase.from("store_connectors").select("id,store_id,connector_key,access_method,status,min_interval_minutes,max_interval_minutes,stores(name_ar)").order("created_at", { ascending: false }),
      supabase.from("scraping_jobs").select("id,status,job_type,products_seen,prices_changed,error_count,created_at").order("created_at", { ascending: false }).limit(8),
    ]);
    const failure = storeResult.error || productResult.error || listingResult.error || connectorResult.error || connectorListResult.error || jobResult.error;
    if (failure) throw failure;
    setStores((storeResult.data ?? []) as Store[]);
    setConnectors((connectorListResult.data ?? []) as unknown as Connector[]);
    setCounts({ products: productResult.count ?? 0, listings: listingResult.count ?? 0, connectors: connectorResult.count ?? 0 });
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
      if (!["https:", "http:"].includes(parsedUrl.protocol) || !parsedUrl.hostname || parsedUrl.username || parsedUrl.password) {
        throw new Error("أدخل رابط متجر صحيحاً يبدأ بـ https:// أو http:// ومن دون بيانات دخول.");
      }
      const normalizedHost = (hostname: string) => hostname.toLowerCase().replace(/^www\./, "");
      const host = normalizedHost(parsedUrl.hostname);
      const { data: existingStores, error: lookupError } = await supabase
        .from("stores").select("id,website_url").limit(500);
      if (lookupError) throw lookupError;
      const existing = (existingStores ?? []).find((store: { id: string; website_url: string }) => {
        try { return normalizedHost(new URL(store.website_url).hostname) === host; }
        catch { return false; }
      });
      if (existing) {
        const { error } = await supabase.from("stores").update({
          name_ar: storeName.trim(), website_url: parsedUrl.toString(), currency: "SAR", country_code: "SA",
        }).eq("id", existing.id).select("id").single();
        if (error) throw error;
        setMessage("هذا المتجر مسجل مسبقاً؛ تم تحديث بياناته. بقي ربط مصدر الأسعار واختباره.");
      } else {
        const slug = host.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const { error } = await supabase.from("stores").insert({
          name_ar: storeName.trim(), slug, website_url: parsedUrl.toString(),
          status: "draft", currency: "SAR", country_code: "SA",
        }).select("id").single();
        if (error) {
          if (error.code === "23505") throw new Error("تعذرت الإضافة لأن رمز المتجر مستخدم مسبقاً. حدّث قائمة المتاجر أو راجع المتجر المسجل.");
          throw error;
        }
        setMessage("تم حفظ المتجر كمسودة. يمكنك ربط مصدر الأسعار واختباره قبل إظهاره للزوار.");
      }
      setStoreName("");
      setStoreUrl("");
      await loadDashboard();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذرت إضافة المتجر. تحقق من صلاحيات المدير واتصال Supabase.");
    } finally {
      setBusy(false);
    }
  }

  async function addConnector(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const supabase = getSupabaseBrowserClient();
      const parsedFeed = new URL(feedUrl);
      if (parsedFeed.protocol !== "https:") throw new Error("يجب أن يكون رابط Feed آمناً باستخدام HTTPS.");
      let mapping: Record<string, string>;
      try { mapping = JSON.parse(fieldMapping) as Record<string, string>; } catch { throw new Error("صيغة ربط الحقول JSON غير صحيحة."); }
      const { error } = await supabase.from("store_connectors").insert({ store_id: connectorStore, connector_key: connectorKey.trim(), access_method: accessMethod, status: "planned", min_interval_minutes: 360, max_interval_minutes: 1440, config: { feed_url: parsedFeed.toString(), items_path: itemsPath.trim() || "products", field_mapping: mapping } });
      if (error) throw error;
      setConnectorKey(""); setFeedUrl(""); setItemsPath("products"); setMessage("تم تسجيل الموصل بحالة مخطط فقط. راجع إعدادات مصدر البيانات ثم فعّله بعد التحقق من الإذن وصحة الموجز.");
      await loadDashboard();
    } catch (error) { setMessage(error instanceof Error ? error.message : "تعذرت إضافة الموصل."); }
    finally { setBusy(false); }
  }

  async function setConnectorStatus(connector: Connector, status: Connector["status"]) {
    const supabase = getSupabaseBrowserClient();
    const { error } = await supabase.from("store_connectors").update({ status }).eq("id", connector.id);
    if (error) { setMessage(error.message); return; }
    setConnectors(items => items.map(item => item.id === connector.id ? { ...item, status } : item));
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
      <article><span>المنتجات</span><b>{counts.products}</b></article><article><span>عروض المتاجر</span><b>{counts.listings}</b></article><article><span>موصلات المتاجر</span><b>{counts.connectors}</b></article><article><span>المتاجر المسجلة</span><b>{stores.length}</b></article>
    </section>
    <section className="admin-panel"><div className="admin-panel-title"><div><h2>المتاجر</h2><p>أضف المتاجر التي ستُربط لاحقاً بمصادر أسعار موثوقة.</p></div></div>
      <form className="store-form" onSubmit={addStore}><label>اسم المتجر<input value={storeName} onChange={e=>setStoreName(e.target.value)} placeholder="مثال: متجر تجريبي" required/></label><label>رابط الموقع<input type="url" value={storeUrl} onChange={e=>setStoreUrl(e.target.value)} placeholder="https://example.com" required/></label><button disabled={busy}>إضافة متجر</button></form>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>المتجر</th><th>الموقع</th><th>الحالة</th><th>آخر مزامنة ناجحة</th><th>إجراء</th></tr></thead><tbody>
        {stores.map(store=><tr key={store.id}><td>{store.name_ar}</td><td><a href={store.website_url} target="_blank" rel="noreferrer">{store.website_url}</a></td><td><span className={store.status==="active"?"status-active":"status-muted"}>{store.status==="active"?"نشط":store.status==="draft"?"قيد الإعداد":"مؤرشف"}</span></td><td>{store.last_successful_sync_at ? new Date(store.last_successful_sync_at).toLocaleString("ar-SA") : "لم تتم المزامنة"}</td><td><button className="admin-quiet" onClick={()=>toggleStore(store)}>{store.status==="active"?"أرشفة":store.status==="draft"?"تفعيل":"إعادة تفعيل"}</button></td></tr>)}
        {!stores.length && <tr><td colSpan={5}>لا توجد متاجر مسجلة. أضف أول متجر من النموذج أعلاه.</td></tr>}
      </tbody></table></div>
    </section>
    <section className="admin-panel"><div className="admin-panel-title"><div><h2>موصلات مصادر الأسعار</h2><p>سجّل نوع المصدر ومفتاح الموصل ومعدل التحديث. الموصل الجديد يبقى مخططاً حتى برمجة واختبار مصدره.</p></div></div>
      <form className="store-form" onSubmit={addConnector}>
        <label>المتجر<select value={connectorStore} onChange={e=>setConnectorStore(e.target.value)} required><option value="">اختر متجراً</option>{stores.filter(s=>s.status!=="archived").map(s=><option key={s.id} value={s.id}>{s.name_ar}</option>)}</select></label>
        <label>مفتاح الموصل<input value={connectorKey} onChange={e=>setConnectorKey(e.target.value)} placeholder="مثال: store_official_api" required/></label>
        <label>طريقة الوصول<select value={accessMethod} onChange={e=>setAccessMethod(e.target.value)}><option value="official_api">API رسمي</option><option value="merchant_feed">ملف Feed مصرح</option><option value="partner_api">واجهة شريك</option></select></label>
        <label>رابط Feed (HTTPS)<input type="url" value={feedUrl} onChange={e=>setFeedUrl(e.target.value)} placeholder="https://merchant.example/api/products" required/></label>
        <label>مسار مصفوفة المنتجات<input value={itemsPath} onChange={e=>setItemsPath(e.target.value)} placeholder="products أو data.items"/></label>
        <label>ربط حقول JSON<textarea rows={4} value={fieldMapping} onChange={e=>setFieldMapping(e.target.value)} spellCheck={false}/></label>
        <button disabled={busy || !stores.some(s=>s.status!=="archived")}>تسجيل الموصل</button>
      </form>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>المتجر</th><th>المفتاح</th><th>المصدر</th><th>الحالة</th><th>الحد الأدنى</th><th>الحد الأقصى</th><th>إجراء</th></tr></thead><tbody>
        {connectors.map(item=><tr key={item.id}><td>{item.stores?.name_ar??item.store_id}</td><td>{item.connector_key}</td><td>{item.access_method}</td><td>{item.status}</td><td>{item.min_interval_minutes} دقيقة</td><td>{item.max_interval_minutes} دقيقة</td><td><button className="admin-quiet" onClick={()=>setConnectorStatus(item,item.status==="active"?"paused":"active")}>{item.status==="active"?"إيقاف":item.status==="paused"?"استئناف":"تفعيل"}</button></td></tr>)}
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
