"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type Watched = { id: string; product_id: string; created_at: string; products: { name_ar: string; brand: string | null } | null };
type Alert = { id: string; product_id: string; target_price: number | null; percent_drop: number | null; channel: string; is_active: boolean; products: { name_ar: string } | null };

export function AccountDashboard() {
  const [email,setEmail]=useState(""); const [password,setPassword]=useState(""); const [name,setName]=useState("");
  const [userEmail,setUserEmail]=useState<string|null>(null); const [userId,setUserId]=useState<string|null>(null);
  const [loading,setLoading]=useState(true); const [busy,setBusy]=useState(false); const [message,setMessage]=useState("");
  const [watchlist,setWatchlist]=useState<Watched[]>([]); const [alerts,setAlerts]=useState<Alert[]>([]);
  const [productId,setProductId]=useState(""); const [targetPrice,setTargetPrice]=useState("");

  const loadData=useCallback(async()=>{
    const supabase=getSupabaseBrowserClient();
    const {data:{user}}=await supabase.auth.getUser();
    if(!user){setUserEmail(null);setUserId(null);setWatchlist([]);setAlerts([]);return;}
    setUserEmail(user.email??null);setUserId(user.id);
    const [w,a]=await Promise.all([
      supabase.from("watchlists").select("id,product_id,created_at,products(name_ar,brand)").order("created_at",{ascending:false}),
      supabase.from("price_alerts").select("id,product_id,target_price,percent_drop,channel,is_active,products(name_ar)").order("created_at",{ascending:false})
    ]);
    if(w.error)throw w.error;if(a.error)throw a.error;
    setWatchlist((w.data??[]) as unknown as Watched[]);setAlerts((a.data??[]) as unknown as Alert[]);
  },[]);
  useEffect(()=>{let alive=true;void loadData().catch(e=>{if(alive)setMessage(e instanceof Error?e.message:"تعذر تحميل الحساب.");}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};},[loadData]);
  async function signIn(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setMessage("");try{const s=getSupabaseBrowserClient();const {error}=await s.auth.signInWithPassword({email,password});if(error)throw error;await loadData();setMessage("تم تسجيل الدخول.");}catch(e){setMessage(e instanceof Error?e.message:"تعذر تسجيل الدخول.");}finally{setBusy(false);}}
  async function signUp(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setMessage("");try{const s=getSupabaseBrowserClient();const {data,error}=await s.auth.signUp({email,password,options:{data:{display_name:name.trim()}}});if(error)throw error;if(data.session){await loadData();setMessage("تم إنشاء الحساب.");}else{setMessage("تم إرسال رابط تأكيد إلى بريدك الإلكتروني. أكّد البريد ثم سجّل الدخول.");}}catch(e){setMessage(e instanceof Error?e.message:"تعذر إنشاء الحساب.");}finally{setBusy(false);}}
  async function removeWatch(id:string){const s=getSupabaseBrowserClient();const {error}=await s.from("watchlists").delete().eq("id",id);if(error){setMessage(error.message);return;}setWatchlist(v=>v.filter(x=>x.id!==id));}
  async function addAlert(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!userId)return;setBusy(true);setMessage("");try{const price=Number(targetPrice);if(!Number.isFinite(price)||price<=0)throw new Error("أدخل سعراً مستهدفاً صحيحاً.");const s=getSupabaseBrowserClient();const {error}=await s.from("price_alerts").insert({user_id:userId,product_id:productId.trim(),target_price:price,channel:"email",is_active:true});if(error)throw error;setProductId("");setTargetPrice("");await loadData();setMessage("تم إنشاء التنبيه. سيتم تفعيله عند توفر بيانات أسعار حديثة.");}catch(e){setMessage(e instanceof Error?e.message:"تعذر إنشاء التنبيه.");}finally{setBusy(false);}}
  async function toggleAlert(item:Alert){const s=getSupabaseBrowserClient();const {error}=await s.from("price_alerts").update({is_active:!item.is_active}).eq("id",item.id);if(error){setMessage(error.message);return;}setAlerts(v=>v.map(a=>a.id===item.id?{...a,is_active:!a.is_active}:a));}
  async function signOut(){await getSupabaseBrowserClient().auth.signOut();setUserEmail(null);setUserId(null);setWatchlist([]);setAlerts([]);setMessage("تم تسجيل الخروج.");}
  if(loading)return <main className="account-shell"><p>جارٍ تحميل حسابك…</p></main>;
  return <main className="account-shell">
    <header className="admin-top"><a className="brand" href="/">قارن<span>.</span></a><a className="admin-back" href="/">العودة للمقارنة</a></header>
    {!userEmail?<section className="account-auth"><p className="admin-kicker">حساب قارن</p><h1>احفظ المنتجات وتابع أسعارها</h1><p>أنشئ حساباً لتجميع المنتجات التي تهمك وإعداد تنبيهات الأسعار.</p>
      <form onSubmit={signUp}><h2>إنشاء حساب جديد</h2><label>الاسم<input value={name} onChange={e=>setName(e.target.value)} required/></label><label>البريد الإلكتروني<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>كلمة المرور<input type="password" minLength={8} value={password} onChange={e=>setPassword(e.target.value)} required/></label><button disabled={busy}>إنشاء حساب</button></form>
      <form onSubmit={signIn}><h2>لديك حساب؟ سجّل الدخول</h2><label>البريد الإلكتروني<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>كلمة المرور<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required/></label><button className="account-secondary" disabled={busy}>تسجيل الدخول</button></form>
      {message&&<p className="admin-message" role="status">{message}</p>}
    </section>:<>
      <section className="admin-heading"><div><p className="admin-kicker">مساحتك الشخصية</p><h1>مرحباً بك</h1><p>{userEmail}</p></div><button className="admin-quiet" onClick={signOut}>تسجيل الخروج</button></section>
      {message&&<p className="admin-message" role="status">{message}</p>}
      <section className="admin-panel"><h2>قائمة المتابعة</h2><p>المنتجات التي حفظتها لمراجعتها لاحقاً.</p><div className="account-items">{watchlist.map(item=><article key={item.id}><div><b>{item.products?.name_ar??"منتج"}</b><small>{item.products?.brand??" "}</small></div><button className="admin-quiet" onClick={()=>removeWatch(item.id)}>إزالة</button></article>)}{!watchlist.length&&<p>لم تحفظ منتجات بعد. استخدم زر الحفظ في نتائج البحث.</p>}</div></section>
      <section className="admin-panel"><h2>تنبيهات انخفاض السعر</h2><p>أدخل معرّف المنتج الذي نسخته من صفحة المنتج وسعراً مستهدفاً.</p><form className="account-alert-form" onSubmit={addAlert}><label>معرّف المنتج<input value={productId} onChange={e=>setProductId(e.target.value)} placeholder="UUID" required/></label><label>السعر المستهدف (ر.س)<input type="number" min="0.01" step="0.01" value={targetPrice} onChange={e=>setTargetPrice(e.target.value)} required/></label><button disabled={busy}>إنشاء تنبيه</button></form><div className="account-items">{alerts.map(item=><article key={item.id}><div><b>{item.products?.name_ar??item.product_id}</b><small>{item.target_price?("السعر المستهدف: "+item.target_price+" ر.س"):("انخفاض بنسبة "+(item.percent_drop??0)+"%")}</small></div><button className="admin-quiet" onClick={()=>toggleAlert(item)}>{item.is_active?"إيقاف":"تفعيل"}</button></article>)}{!alerts.length&&<p>لا توجد تنبيهات حالياً.</p>}</div></section>
    </>}
  </main>;
}
