import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { storeId?: unknown };
    if (typeof body.storeId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.storeId)) {
      return NextResponse.json({ error: "معرّف المتجر غير صحيح." }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!supabaseUrl || !publishableKey) {
      return NextResponse.json({ error: "إعدادات Supabase على الخادم غير مكتملة." }, { status: 500 });
    }

    const cookieStore = await cookies();
    const supabase = createServerClient(supabaseUrl, publishableKey, {
      cookies: {
        getAll() { return cookieStore.getAll(); },
        setAll(values: Array<{ name: string; value: string; options?: Parameters<typeof cookieStore.set>[2] }>) {
          try {
            values.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Server Components cannot always mutate cookies; route handlers can.
          }
        },
      },
    });

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: "يلزم تسجيل الدخول." }, { status: 401 });

    const { data: profile, error: profileError } = await supabase
      .from("profiles").select("role").eq("id", user.id).single();
    if (profileError || profile?.role !== "admin") {
      return NextResponse.json({ error: "هذه العملية متاحة لمدير النظام فقط." }, { status: 403 });
    }

    const { data: store, error: storeError } = await supabase
      .from("stores").select("website_url").eq("id", body.storeId).single();
    if (storeError || !store?.website_url) {
      return NextResponse.json({ error: "المتجر غير موجود أو لا يحتوي على رابط." }, { status: 404 });
    }

    const collectorUrl = (process.env.COLLECTOR_URL || "http://127.0.0.1:8088").replace(/\/$/, "");
    const workerToken = process.env.COLLECTOR_WORKER_TOKEN;
    if (!workerToken) {
      return NextResponse.json({ error: "خدمة جامع الأسعار غير مربوطة بالخادم. أضف COLLECTOR_WORKER_TOKEN في بيئة تشغيل Next.js." }, { status: 503 });
    }

    const response = await fetch(`${collectorUrl}/discover`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Worker-Token": workerToken },
      body: JSON.stringify({ website_url: store.website_url }),
      cache: "no-store",
      signal: AbortSignal.timeout(45_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return NextResponse.json({ error: result.detail || "تعذر فحص مصادر المتجر." }, { status: response.status });
    }
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "حدث خطأ غير متوقع أثناء فحص المتجر.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
