# Qaren Collector

خدمة مستقلة لقراءة موجزات JSON المصرح بها، والتحقق من المنتجات، وتسجيل تاريخ الأسعار. تعمل مباشرة على Windows دون Docker أو Redis.

## تشغيل Windows

من PowerShell في مجلد المشروع:

```powershell
py -3.12 -m venv collector\.venv
collector\.venv\Scripts\Activate.ps1
py -m pip install -r collector\requirements.txt
Copy-Item .env.collector.example .env.collector
```

افتح ملف `.env.collector` في جذر المشروع وأدخل `SUPABASE_SERVICE_ROLE_KEY` و`WORKER_TOKEN` محلياً. لا ترفع هذا الملف إلى Git.

شغّل الخدمة من مجلد `collector`:

```powershell
cd collector
py -m uvicorn app:app --host 127.0.0.1 --port 8088
```

اختبار الصحة: `http://127.0.0.1:8088/health`. يجب أن يعرض `scheduler_running: true`. اترك نافذة PowerShell مفتوحة أثناء التشغيل.

## الجدولة والتشغيل اليدوي

- المجدول المدمج يفحص الموصلات النشطة كل دقيقة، ويطبق `min_interval_minutes` لكل موصل.
- لا تحتاج الخدمة إلى Redis أو Celery أو Docker.
- طلب التشغيل اليدوي: `POST /collect/{connector_id}` مع ترويسة `X-Worker-Token`. تتم إضافته إلى مهام FastAPI الخلفية.
- شغّل نسخة واحدة من الخدمة على المنفذ نفسه لتجنب تكرار المهام المجدولة.

## فحص مصادر الأسعار من لوحة الإدارة

- شغّل جامع الأسعار محلياً على Windows أولاً.
- في ملف `.env.local` بجذر المشروع (خادم Next.js) أضف `COLLECTOR_URL=http://127.0.0.1:8088` و`COLLECTOR_WORKER_TOKEN` بنفس قيمة `WORKER_TOKEN` الموجودة في `.env.collector`.
- أعد تشغيل `npm run dev`، ثم افتح لوحة الإدارة واضغط «فحص مصادر الأسعار» بجانب المتجر.
- الفحص يقرأ الصفحة الرئيسية و`robots.txt` وخرائط الموقع، ويبحث عن RSS/Atom/JSON feeds وبيانات Schema.org Product/Offer. يعرض عينات الأسعار المنظمة للمراجعة فقط.
- الفحص لا ينشئ موصلاً ولا يفعّل جمع الأسعار تلقائياً. يجب التحقق من شروط المتجر والإذن أولاً، ثم إعداد Feed/API معتمد.

المسار `POST /api/admin/discover-store` يتحقق من جلسة Supabase وصلاحية المدير على الخادم. لا ترسل `COLLECTOR_WORKER_TOKEN` إلى المتصفح ولا تضعه في متغير يبدأ بـ`NEXT_PUBLIC_`.

## موصل Muwazin المرخّص

- من لوحة الإدارة اختر نوع المصدر `Muwazin Data API`، وأدخل اسم موصل مثل `muwazin_catalog`، واختر أي متجر مرجعي. الموصل يبحث بالباركود ويحدّث كل المتاجر المحلية التي يطابق `slug` الخاص بها رمز سلسلة Muwazin.
- أضف `MUWAZIN_API_KEY` إلى `.env.collector` محلياً، ثم أعد تشغيل جامع الأسعار. لا تضع المفتاح في قاعدة البيانات أو المتصفح أو Git.
- اقبل شروط استخدام API من لوحة Muwazin أولاً؛ المفتاح الجديد لا يتيح سوى `/v1/me` حتى يتم قبول الشروط.
- يجب أن تكون المنتجات في قارن بحالة `active` وأن تحتوي على باركود. يقرأ الموصل حتى 20 منتجاً في كل دورة، ويجمع أسعار السلاسل المحلية المطابقة فقط.
- الأسعار القديمة (`stale`) أو التي لا تحتوي رابط منتج HTTPS أو ليست على أساس `item` لا تُنشر: تُخفى عروض الباركود القديمة كمسودات، ولا يُضاف سجل سعر جديد للعرض القديم. دعم أسعار الوزن/الكيلو يتطلب توسيع مخطط قاعدة البيانات قبل المقارنة.
- اضبط الموصل على `active` بعد إعداد المفتاح والتحقق من الترخيص. يعمل مرة يومياً افتراضياً.
- مفتاح Muwazin التجريبي للاختبار فقط وليس للتشغيل التجاري. خطة Developer المدفوعة تسمح ببناء تطبيق مقارنة أسعار وعرض الأسعار للمستخدمين؛ إعادة بيع البيانات نفسها كملف أو Feed أو API تتطلب إذناً كتابياً منفصلاً.

مرجع المصدر والشروط: https://muwazin.me/developers/docs/ و https://muwazin.me/developers/terms/

## إعداد الموصل

في لوحة الإدارة أضف المتجر والموصل، ثم اضبط `config` في سجل `store_connectors` عبر بيئة إدارية موثوقة:

```json
{
  "feed_url": "https://merchant.example/api/products",
  "items_path": "products",
  "field_mapping": {
    "external_id": "id",
    "title": "name",
    "product_url": "url",
    "price": "price",
    "barcode": "gtin",
    "brand": "brand",
    "model": "model",
    "image_url": "image",
    "currency": "currency",
    "availability": "availability"
  }
}
```

يجب أن يكون المصدر HTTPS ومصرحاً به. يمكن ضبط Bearer token اختياري من متغير بيئة باسم `CONNECTOR_<CONNECTOR_KEY>_TOKEN` بعد تحويل الأحرف إلى كبيرة واستبدال الرموز غير الأبجدية الرقمية بشرطة سفلية.

بعد التحقق من الموجز، غيّر حالة الموصل إلى `active`.

## المطابقة والسلامة

- تتم المطابقة التلقائية فقط عند وجود باركود فريد مطابق لمنتج نشط.
- أي منتج غير معروف أو غير قابل للمطابقة يُسجل كمسودة، ولا يظهر في البحث العام.
- لا يتم تجاوز تسجيل الدخول أو الحماية أو شروط المتاجر.
- لا تضع مفاتيح API في جدول `config` أو في Git.
- استخدم فقط feeds وواجهات APIs التي تملك إذناً صريحاً لاستخدامها.
- راجع `scraping_jobs` و`sync_logs` بعد كل مزامنة.
