export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // 1. التحقق من ملكية الدومين عبر validation-key.txt
    if (url.pathname === "/validation-key.txt") {
      const fallbackKey = "6015321b5e0e43af1c5baa77b1503a46e0b";
      const validationKey = env.VALIDATION_KEY || fallbackKey;

      if (!validationKey) {
        return new Response("VALIDATION_KEY_NOT_FOUND", {
          status: 404,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            ...corsHeaders,
          },
        });
      }

      return new Response(validationKey, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          ...corsHeaders,
        },
      });
    }

    // 2. الموافقة والإكمال على مدفوعات Pi من الخادم
    if (url.pathname === "/api/payments/approve" || url.pathname === "/api/payments/complete") {
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });
      }

      if (!env.PI_API_KEY) {
        return new Response(JSON.stringify({ error: "Missing PI_API_KEY secret" }), {
          status: 500,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });
      }

      const body = await request.json().catch(() => ({}));
      const paymentId = body.paymentId || body.payment_id;
      const txid = body.txid;

      if (!paymentId) {
        return new Response(JSON.stringify({ error: "Missing paymentId" }), {
          status: 400,
          headers: { "Content-Type": "application/json", ...corsHeaders },
        });
      }

      const action = url.pathname.endsWith("/approve") ? "approve" : "complete";
      const piEndpoint = `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}/${action}`;

      const piResponse = await fetch(piEndpoint, {
        method: "POST",
        headers: {
          "Authorization": `Key ${env.PI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: action === "complete" ? JSON.stringify({ txid }) : undefined,
      });

      const responseText = await piResponse.text();
      return new Response(responseText, {
        status: piResponse.status,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders,
        },
      });
    }

    // 3. خدمة الملفات الثابتة (index.html وغيرها)
    if (env.ASSETS && typeof env.ASSETS.fetch === "function") {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404, headers: corsHeaders });
  },
};
