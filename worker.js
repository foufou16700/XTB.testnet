export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // 1. خدمة ملف التحقق /validation-key.txt كنص خام
    if (url.pathname === "/validation-key.txt") {
      const key = (env.VALIDATION_KEY || "").trim();

      if (key) {
        return new Response(key, {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            ...corsHeaders,
          },
        });
      }

      if (env.ASSETS) {
        const assetRes = await env.ASSETS.fetch(request);
        if (assetRes && assetRes.status === 200) {
          const text = (await assetRes.text()).trim();
          return new Response(text, {
            status: 200,
            headers: {
              "Content-Type": "text/plain; charset=utf-8",
              "Cache-Control": "no-store",
              ...corsHeaders,
            },
          });
        }
      }

      return new Response("VALIDATION_KEY missing", {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          ...corsHeaders,
        },
      });
    }

    // 2. مسارات الدفع التجريبي (Testnet Platform API)
    if (url.pathname === "/api/payments/approve" && request.method === "POST") {
      return handlePiPayment(request, env, "approve", corsHeaders);
    }

    if (url.pathname === "/api/payments/complete" && request.method === "POST") {
      return handlePiPayment(request, env, "complete", corsHeaders);
    }

    // 3. خدمة ملفات الواجهة (index.html)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("XTB Testnet Worker is running", {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...corsHeaders },
    });
  },
};

async function handlePiPayment(request, env, action, corsHeaders) {
  try {
    if (!env.PI_API_KEY) {
      return new Response(
        JSON.stringify({ ok: false, error: "PI_API_KEY is not configured" }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const body = await request.json();
    const paymentId = body?.paymentId;
    const txid = body?.txid;

    if (!paymentId) {
      return new Response(
        JSON.stringify({ ok: false, error: "paymentId is required" }),
        { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const endpoint =
      action === "approve"
        ? `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}/approve`
        : `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}/complete`;

    const payload = action === "complete" && txid ? JSON.stringify({ txid }) : undefined;

    const piRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Key ${env.PI_API_KEY.trim()}`,
        "Content-Type": "application/json",
      },
      body: payload,
    });

    const dataText = await piRes.text();
    return new Response(dataText, {
      status: piRes.status,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || "Payment request failed" }),
      { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }
}
