# Qaren Collector

خدمة مستقلة لقراءة موجزات JSON المصرح بها، والتحقق من المنتجات، وتسجيل تاريخ الأسعار.

## تشغيل Windows
1. انسخ `.env.collector.example` إلى `.env.collector`.
2. أدخل `SUPABASE_SERVICE_ROLE_KEY` و`WORKER_TOKEN` محلياً. لا ترفع الملف إلى Git.
3. شغّل من جذر المستودع:
   ```powershell
   docker compose -f docker-compose.collector.yml up -d --build
   ```
4. فحص الصحة: `http://127.0.0.1:8088/health`.

## إعداد الموصل
في لوحة الإدارة أضف الموصل، ثم عدّل `config` في سجل `store_connectors` عبر بيئة إدارية موثوقة لتحتوي:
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
يجب أن يكون المصدر HTTPS ومصرحاً به. يرسل العامل Bearer token اختيارياً من متغير بيئة باسم `CONNECTOR_<CONNECTOR_KEY>_TOKEN` بعد تحويل الأحرف إلى كبيرة واستبدال الرموز غير الأبجدية الرقمية بشرطة سفلية.

بعد التحقق من الموجز، غيّر حالة الموصل إلى `active`. الجدولة الافتراضية كل 15 دقيقة، وتحترم `min_interval_minutes`.

## المطابقة والسلامة
- تتم المطابقة التلقائية فقط عند وجود باركود فريد مطابق لمنتج نشط.
- أي منتج غير معروف أو غير قابل للمطابقة يُسجل كمسودة، ولا يظهر في البحث العام.
- لا يتم تجاوز تسجيل الدخول أو الحماية أو شروط المتاجر.
- لا تضع مفاتيح API في جدول `config` أو في Git.
- استخدم فقط feeds وواجهات APIs التي تملك إذناً صريحاً لاستخدامها.
- راجع السجل `scraping_jobs` و`sync_logs` بعد كل مزامنة.
