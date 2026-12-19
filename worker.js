// Cloudflare Worker for Pi Network Testnet Payments (App & A2U)

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // إضافة ترويسات CORS للسماح بالطلبات من الواجهة الأمامية
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      // 1. مسار الموافقة على الدفع (Approve Payment)
      if (url.pathname === "/api/payments/approve" && request.method === "POST") {
        const { paymentId } = await request.json();
        if (!paymentId) {
          return new Response(JSON.stringify({ error: "Missing paymentId" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        const res = await fetch(`https://api.minepi.com/v2/payments/${paymentId}/approve`, {
          method: "POST",
          headers: {
            "Authorization": `Key ${env.PI_API_KEY}`,
            "Content-Type": "application/json"
          }
        });

        const data = await res.json();
        return new Response(JSON.stringify(data), {
          status: res.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // 2. مسار إكمال الدفع (Complete Payment)
      if (url.pathname === "/api/payments/complete" && request.method === "POST") {
        const { paymentId, txid } = await request.json();
        if (!paymentId || !txid) {
          return new Response(JSON.stringify({ error: "Missing paymentId or txid" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        const res = await fetch(`https://api.minepi.com/v2/payments/${paymentId}/complete`, {
          method: "POST",
          headers: {
            "Authorization": `Key ${env.PI_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ txid })
        });

        const data = await res.json();
        return new Response(JSON.stringify(data), {
          status: res.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // 3. مسار دفع App-to-User (A2U) لإرسال Pi إلى المستخدم (شرط الـ 5 محافظ)
      if (url.pathname === "/api/payments/a2u" && request.method === "POST") {
        const { uid, amount, memo } = await request.json();
        if (!uid || !amount) {
          return new Response(JSON.stringify({ error: "Missing uid or amount" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        const res = await fetch("https://api.minepi.com/v2/payments", {
          method: "POST",
          headers: {
            "Authorization": `Key ${env.PI_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            payment: {
              amount: parseFloat(amount),
              memo: memo || "Testnet Reward",
              metadata: { type: "a2u_test" },
              uid: uid
            }
          })
        });

        const data = await res.json();
        return new Response(JSON.stringify(data), {
          status: res.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // إذا لم يطابق أي مسار، قم بتمرير الطلب للملفات الثابتة (index.html)
      return env.ASSETS ? await env.ASSETS.fetch(request) : new Response("Not Found", { status: 404 });

    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
  }
};
