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
      const fallbackKey =
        "6015321b5e0e43af1c5baa77b1503a46e0b"; // استبدله بالمفتاح الكامل من بوابة Pi إذا لزم
      const validationKey = (env.VALIDATION_KEY || fallbackKey).trim();

      if (!validationKey) {
        return new Response("VALIDATION_KEY missing", {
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

    // 2. مسارات الدفع التجريبي (Testnet Platform API)
    if (
      url.pathname === "/api/payments/approve" ||
      url.pathname === "/api/payments/complete"
    ) {
      const action = url.pathname.endsWith("/approve") ? "approve" : "complete";
      return handlePiPayment(request, env, action, corsHeaders);
    }

    // 3. خدمة ملفات الواجهة الثابتة (index.html وغيرها)
    if (env.ASSETS) {
      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status !== 404) {
        return assetResponse;
      }

      // دعم SPA للروابط الفرعية دون كسر المسارات
      const indexRequest = new Request(new URL("/index.html", url.origin), request);
      return env.ASSETS.fetch(indexRequest);
    }

    return new Response("XTB Testnet Worker is running.", {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        ...corsHeaders,
      },
    });
  },
};

async function handlePiPayment(request, env, action, corsHeaders) {
  try {
    if (!env.PI_API_KEY) {
      return new Response(
        JSON.stringify({ ok: false, error: "PI_API_KEY is not configured" }),
        {
          status: 500,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            ...corsHeaders,
          },
        }
      );
    }

    if (request.method !== "POST") {
      return new Response(
        JSON.stringify({ ok: false, error: "Method not allowed" }),
        {
          status: 405,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            ...corsHeaders,
          },
        }
      );
    }

    const body = await request.json().catch(() => ({}));
    const paymentId = body.paymentId;
    const txid = body.txid;

    if (!paymentId) {
      return new Response(
        JSON.stringify({ ok: false, error: "paymentId is required" }),
        {
          status: 400,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            ...corsHeaders,
          },
        }
      );
    }

    const endpoint =
      action === "approve"
        ? `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}/approve`
        : `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}/complete`;

    const payload =
      action === "complete" ? JSON.stringify({ txid: txid || "" }) : undefined;

    const piRes = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Key ${env.PI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: payload,
    });

    const dataText = await piRes.text();

    return new Response(dataText, {
      status: piRes.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ...corsHeaders,
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : "Payment handler error",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          ...corsHeaders,
        },
      }
    );
  }
}
