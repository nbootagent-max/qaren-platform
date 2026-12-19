import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { connectorId?: unknown };
    const connectorId = body.connectorId;
    if (typeof connectorId !== "string" || !/^[0-9a-f-]{36}$/i.test(connectorId)) {
      return NextResponse.json({ error: "معرّف الموصل غير صحيح." }, { status: 400 });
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
            // Cookie writes may be unavailable in some server rendering contexts.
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

    const { data: connector, error: connectorError } = await supabase
      .from("store_connectors").select("id,status").eq("id", connectorId).single();
    if (connectorError || !connector) {
      return NextResponse.json({ error: "الموصل غير موجود." }, { status: 404 });
    }
    if (connector.status !== "active") {
      return NextResponse.json({ error: "فعّل الموصل قبل طلب المزامنة اليدوية." }, { status: 409 });
    }

    const collectorUrl = (process.env.COLLECTOR_URL || "http://127.0.0.1:8088").replace(/\/$/, "");
    const workerToken = process.env.COLLECTOR_WORKER_TOKEN;
    if (!workerToken) {
      return NextResponse.json({ error: "رمز حماية جامع الأسعار غير مضبوط على الخادم." }, { status: 503 });
    }

    const response = await fetch(`${collectorUrl}/collect/${connectorId}`, {
      method: "POST",
      headers: { "X-Worker-Token": workerToken },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return NextResponse.json({ error: result.detail || "تعذر إرسال طلب المزامنة إلى جامع الأسعار." }, { status: response.status });
    }
    return NextResponse.json({ queued: true, connectorId, message: "تم إرسال طلب المزامنة إلى جامع الأسعار." }, {
      status: 202,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "تعذر تشغيل المزامنة.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
