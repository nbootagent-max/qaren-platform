# قارن | Qaren

منصة عربية لمقارنة أسعار المنتجات بين المتاجر الإلكترونية. تتكون من واجهة Next.js وقاعدة Supabase وخدمة جمع أسعار مستقلة.

## المتطلبات

- Windows 10/11.
- Node.js 20.9 أو أحدث.
- Python 3.12.
- مشروع Supabase مع مخطط قاعدة البيانات وسياسات RLS.
- مفتاح Supabase Publishable للواجهة فقط. لا تضع Secret أو `service_role` في متغيرات `NEXT_PUBLIC_*` أو Git.

## إعداد الواجهة على Windows

من PowerShell في جذر المشروع:

```powershell
npm install
Copy-Item .env.example .env.local
```

تأكد من وجود `NEXT_PUBLIC_SUPABASE_URL` و`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` في `.env.local`، ثم شغّل:

```powershell
npm run dev
```

افتح `http://localhost:3000`. لتشغيل الإنتاج محلياً استخدم `npm run build` ثم `npm run start`.

## إعداد جامع الأسعار دون Docker

```powershell
py -3.12 -m venv collector\.venv
collector\.venv\Scripts\Activate.ps1
py -m pip install -r collector\requirements.txt
Copy-Item .env.collector.example .env.collector
```

أدخل مفتاح Supabase السري وWorker Token في `.env.collector` محلياً فقط، ثم:

```powershell
cd collector
py -m uvicorn app:app --host 127.0.0.1 --port 8088
```

اختبار الصحة: `http://127.0.0.1:8088/health`. يعمل المجدول داخل الخدمة؛ لا تحتاج Redis أو Celery أو Docker. شغّل الخدمة بنسخة واحدة فقط.

## Cloudflare Tunnel

اضبط النفق الموجود بحيث يوجّه:
- `qaren.mzaiabot.bid` إلى `http://localhost:3000`
- `api-qaren.mzaiabot.bid` إلى `http://localhost:8088`

يجب تشغيل تطبيق Next.js وخدمة Python على الجهاز قبل اختبار النطاقين. لا تغيّر نفق مشروع صفقات.

## متغيرات البيئة

- `NEXT_PUBLIC_SUPABASE_URL`: رابط Supabase للواجهة.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: المفتاح العام Publishable.
- `SUPABASE_URL`: رابط Supabase لخدمة Python.
- `SUPABASE_SERVICE_ROLE_KEY`: مفتاح سري للخادم فقط داخل `.env.collector`.
- `WORKER_TOKEN`: رمز عشوائي طويل لحماية تشغيل الموصل يدوياً.

لا ترفع `.env.local` أو `.env.collector` إلى GitHub.

## حالة التنفيذ

- [x] واجهة عربية أولية متجاوبة.
- [x] بحث المنتجات والعروض والأسعار المسجلة مع تاريخ الرصد.
- [x] لوحة إدارة أولية للمتاجر والموصلات وسجل المهام.
- [x] حساب العميل وقائمة المتابعة وتنبيهات السعر المستهدف (التخزين متاح؛ إرسال التنبيه الآلي لم يُفعّل بعد).
- [x] خدمة جمع أسعار JSON Feed مع مطابقة باركود فقط.
- [x] جامع صفحات محلي يبحث في المتجر ويقرأ صفحات المنتجات العامة التي تعرض Schema.org Product/Offer، مع احترام robots.txt وإيقاف الجمع عند المنع.
- [x] تشغيل خدمة الجمع مباشرة على Windows دون Docker أو Redis.
- [ ] إعداد أول حساب مدير موثوق.
- [ ] تهيئة مصادر فعلية مصرح بها واختبارها.
- [ ] تفعيل إرسال تنبيهات الأسعار.
- [ ] اختبارات قبول شاملة وتشغيل Cloudflare Tunnel على جهاز Windows.

## إعداد المدير

راجع [دليل إعداد حساب المدير](docs/ADMIN_SETUP.md).

## سياسة مصادر الأسعار

لا يتم تجاوز وسائل الحماية أو شروط المتاجر. تضاف الموصلات فقط عند توفر API رسمي أو موجز بيانات أو إذن واضح لجمع البيانات. لا تعرض أي نتيجة على أنها سعر حالي ما لم تتوفر لها قراءة حديثة موثقة. لا توجد أسعار تجريبية ضمن بيانات الإنتاج.
