"use client";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type Product={id:string;name_ar:string;name_en:string|null;brand:string|null;model:string|null;barcode:string|null;description:string|null;image_url:string|null};
type Offer={id:string;title_at_store:string;product_url:string;availability:string;stores:{name_ar:string}|null};
type Price={id:number;store_product_id:string;price:number;currency:string;observed_at:string;availability:string};

export function ProductDetails({productId}:{productId:string}){
 const [product,setProduct]=useState<Product|null>(null);const [offers,setOffers]=useState<Offer[]>([]);const [prices,setPrices]=useState<Price[]>([]);
 const [loading,setLoading]=useState(true);const [error,setError]=useState("");
 useEffect(()=>{let alive=true;async function load(){try{const s=getSupabaseBrowserClient();
  const p=await s.from("products").select("id,name_ar,name_en,brand,model,barcode,description,image_url").eq("id",productId).eq("status","active").single();if(p.error)throw p.error;
  const o=await s.from("store_products").select("id,title_at_store,product_url,availability,stores(name_ar)").eq("product_id",productId).eq("status","active");if(o.error)throw o.error;
  const ids=(o.data??[]).map(x=>x.id);const h=ids.length?await s.from("price_history").select("id,store_product_id,price,currency,observed_at,availability").in("store_product_id",ids).order("observed_at",{ascending:false}).limit(150):{data:[],error:null};if(h.error)throw h.error;
  if(alive){setProduct(p.data as Product);setOffers((o.data??[]) as unknown as Offer[]);setPrices((h.data??[]) as Price[]);}
 }catch(e){if(alive)setError(e instanceof Error?e.message:"تعذر تحميل تفاصيل المنتج.");}finally{if(alive)setLoading(false);}}
 void load();return()=>{alive=false;};},[productId]);
 const latest=new Map<string,Price>();for(const p of prices)if(!latest.has(p.store_product_id))latest.set(p.store_product_id,p);
 const sorted=[...offers].sort((a,b)=>(latest.get(a.id)?.price??Infinity)-(latest.get(b.id)?.price??Infinity));
 if(loading)return <main className="product-shell">جارٍ تحميل تفاصيل المنتج…</main>;
 if(error||!product)return <main className="product-shell"><p className="admin-message">{error||"المنتج غير موجود أو غير متاح."}</p><a href="/">العودة للبحث</a></main>;
 return <main className="product-shell"><header className="admin-top"><a className="brand" href="/">قارن<span>.</span></a><a href="/">العودة للمقارنة</a></header>
  <section className="product-detail-head"><div><p className="admin-kicker">تفاصيل المنتج ومقارنة المتاجر</p><h1>{product.name_ar}</h1>{product.brand&&<p>{product.brand}{product.model?(" · "+product.model):""}</p>}{product.description&&<p>{product.description}</p>}{product.barcode&&<small>الباركود: {product.barcode}</small>}<small>معرّف المنتج للتنبيهات: <code>{product.id}</code></small></div>{product.image_url&&<img src={product.image_url} alt={product.name_ar}/>}</section>
  <section className="admin-panel"><h2>أفضل الأسعار المسجلة</h2><p>الأسعار مرتبة من الأقل إلى الأعلى. تحقق من السعر النهائي لدى المتجر قبل الشراء.</p>
   <div className="offer-list">{sorted.map((offer,index)=>{const p=latest.get(offer.id);return <article key={offer.id}><div><b>{offer.stores?.name_ar??offer.title_at_store}</b><small>{offer.title_at_store} · {offer.availability==="in_stock"?"متوفر":offer.availability}</small></div><div className="offer-price">{p?<><b>{Number(p.price).toFixed(2)} {p.currency==="SAR"?"ر.س":p.currency}</b><small>آخر رصد: {new Date(p.observed_at).toLocaleString("ar-SA")}{Date.now()-new Date(p.observed_at).getTime()>86400000?" · قديم":""}</small></>:"<small>لا يوجد سعر مسجل</small>"}</div><a href={offer.product_url} target="_blank" rel="noreferrer">زيارة المتجر</a>{index===0&&p&&<span className="status-active">الأقل سعراً</span>}</article>})}{!sorted.length&&<p>لا توجد عروض متاجر مسجلة لهذا المنتج حالياً.</p>}</div>
  </section>
  <section className="admin-panel"><h2>سجل تغيّر الأسعار</h2><p>قراءات الأسعار المسجلة من مصادر المتاجر.</p><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>المتجر</th><th>السعر</th><th>التوفر</th><th>وقت الرصد</th></tr></thead><tbody>{prices.map(p=><tr key={p.id}><td>{offers.find(o=>o.id===p.store_product_id)?.stores?.name_ar??"متجر"}</td><td>{Number(p.price).toFixed(2)} {p.currency==="SAR"?"ر.س":p.currency}</td><td>{p.availability}</td><td>{new Date(p.observed_at).toLocaleString("ar-SA")}</td></tr>)}{!prices.length&&<tr><td colSpan={4}>لا يوجد سجل أسعار بعد.</td></tr>}</tbody></table></div></section>
 </main>;
}
