const SERVICE_NAME = "XTB.testnet";
const TEST_AMOUNT = "0.01";
const VALIDATION_KEY = "PUT_XTB_VALIDATION_KEY_HERE";

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Admin-Key",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function jsonResponse(request, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...corsHeaders(request),
    },
  });
}

function textResponse(request, text, status = 200) {
  return new Response(text, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...corsHeaders(request),
    },
  });
}

function htmlResponse(request, html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      ...corsHeaders(request),
    },
  });
}

async function callPiApi(env, path, method = "POST", body = null) {
  if (!env.PI_API_KEY) {
    throw new Error("PI_API_KEY secret is missing");
  }
  const res = await fetch(`https://api.minepi.com/v2${path}`, {
    method,
    headers: {
      Authorization: `Key ${env.PI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const raw = await res.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    data = { raw };
  }
  return { ok: res.ok, status: res.status, data };
}

async function saveKvRecord(env, key, value) {
  if (!env.XTB_KV) return false;
  await env.XTB_KV.put(key, JSON.stringify(value));
  return true;
}

function renderLegalPage(title, content) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title} - ${SERVICE_NAME}</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; margin: 0; padding: 24px; line-height: 1.8; }
    main { max-width: 720px; margin: auto; background: #1e293b; border-radius: 18px; padding: 24px; border: 1px solid #334155; }
    h1 { margin-top: 0; color: #38bdf8; }
    a { color: #7dd3fc; text-decoration: none; font-weight: 700; }
  </style>
</head>
<body>
  <main>
    <h1>${title}</h1>
    <p>${content}</p>
    <p><a href="/">العودة إلى ${SERVICE_NAME}</a></p>
  </main>
</body>
</html>`;
}

function renderAppPage() {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${SERVICE_NAME}</title>
  <script src="https://sdk.minepi.com/pi-sdk.js"></script>
  <style>
    body { font-family: system-ui, sans-serif; background: #0b1120; color: #f8fafc; margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 18px; }
    .card { width: 100%; max-width: 480px; background: #111827; border: 1px solid #1f2937; border-radius: 20px; padding: 22px; display: grid; gap: 12px; }
    h1 { margin: 0; font-size: 20px; color: #38bdf8; }
    p { margin: 0; color: #94a3b8; font-size: 13px; }
    button { padding: 12px 14px; border: 0; border-radius: 12px; font-weight: 700; cursor: pointer; font-size: 14px; }
    .auth { background: #0284c7; color: #fff; }
    .pay { background: #16a34a; color: #fff; }
    pre { margin: 0; background: #030712; padding: 12px; border-radius: 12px; font-size: 12px; white-space: pre-wrap; word-break: break-word; color: #a7f3d0; }
    .links { display: flex; gap: 14px; justify-content: center; font-size: 12.5px; }
    .links a { color: #38bdf8; text-decoration: none; }
  </style>
</head>
<body>
  <main class="card">
    <h1>${SERVICE_NAME}</h1>
    <p>بوابة اختبار Pi Testnet (دعم U2A وA2U)</p>
    <button class="auth" id="authBtn" type="button">تسجيل الدخول وربط UID</button>
    <button class="pay" id="payBtn" type="button">دفع تجريبي ${TEST_AMOUNT} Test-Pi</button>
    <pre id="log">الحالة: جاهز</pre>
    <div class="links">
      <a href="/privacy">الخصوصية</a>
      <a href="/terms">الشروط</a>
      <a href="/validation-key.txt">Validation Key</a>
    </div>
  </main>
  <script>
    const logEl = document.getElementById("log");
    let session = null;
    const setLog = (t) => { logEl.textContent = "الحالة: " + t; };

    function initPi() {
      if (!window.Pi) return setLog("Pi SDK غير متاح خارج Pi Browser.");
      window.Pi.init({ version: "2.0", sandbox: true });
    }

    async function postJson(url, body) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
      return data;
    }

    document.getElementById("authBtn").onclick = async () => {
      initPi();
      try {
        session = await window.Pi.authenticate(["username", "payments"], async (payment) => {
          if (payment?.identifier && payment?.transaction?.txid) {
            await postJson("/api/payments/complete", {
              paymentId: payment.identifier,
              txid: payment.transaction.txid,
              uid: session?.user?.uid,
            });
          }
        });
        const reg = await postJson("/register-uid", {
          uid: session.user.uid,
          username: session.user.username,
        });
        setLog("تم الربط @" + session.user.username + " | " + JSON.stringify(reg));
      } catch (e) {
        setLog("خطأ الربط: " + (e?.message || e));
      }
    };

    document.getElementById("payBtn").onclick = async () => {
      initPi();
      if (!session?.user?.uid) return setLog("اربط الحساب أولاً.");
      try {
        await window.Pi.createPayment(
          { amount: ${TEST_AMOUNT}, memo: "${SERVICE_NAME} test", metadata: { uid: session.user.uid } },
          {
            onReadyForServerApproval: (paymentId) => postJson("/api/payments/approve", { paymentId }),
            onReadyForServerCompletion: async (paymentId, txid) => {
              const out = await postJson("/api/payments/complete", { paymentId, txid, uid: session.user.uid });
              setLog("اكتمل الدفع: " + JSON.stringify(out));
            },
            onCancel: () => setLog("تم إلغاء الدفع."),
            onError: (e) => setLog("خطأ الدفع: " + (e?.message || e)),
          }
        );
      } catch (e) {
        setLog("تعذر بدء الدفع: " + (e?.message || e));
      }
    };

    initPi();
  </script>
</body>
</html>`;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const { pathname } = new URL(request.url);

    try {
      if (request.method === "GET" && pathname === "/") {
        return htmlResponse(request, renderAppPage());
      }

      if (
        request.method === "GET" &&
        (pathname === "/validation-key.txt" || pathname === "/.well-known/validation-key.txt")
      ) {
        return textResponse(request, VALIDATION_KEY);
      }

      if (request.method === "GET" && pathname === "/privacy") {
        return htmlResponse(
          request,
          renderLegalPage(
            "سياسة الخصوصية",
            "يستخدم تطبيق XTB.testnet معرّف المستخدم (UID) وبيانات المعاملات التجريبية فقط لاختبار التكامل مع Pi Testnet، ولا يطلب عبارة الاسترداد (Passphrase)."
          )
        );
      }

      if (request.method === "GET" && pathname === "/terms") {
        return htmlResponse(
          request,
          renderLegalPage(
            "شروط الاستخدام",
            "تطبيق XTB.testnet مخصص لأغراض الاختبار والتطوير على شبكة Pi Testnet."
          )
        );
      }

      if (request.method === "POST" && pathname === "/register-uid") {
        const body = await request.json().catch(() => ({}));
        const uid = String(body.uid || "").trim();
        const username = String(body.username || "").trim();
        if (!uid) return jsonResponse(request, { error: "uid is required" }, 400);

        const record = { uid, username, updatedAt: new Date().toISOString() };
        await saveKvRecord(env, `user:${uid}`, record);
        return jsonResponse(request, { ok: true, ...record });
      }

      if (request.method === "POST" && pathname === "/api/payments/approve") {
        const body = await request.json().catch(() => ({}));
        const paymentId = String(body.paymentId || "").trim();
        if (!paymentId) return jsonResponse(request, { error: "paymentId is required" }, 400);

        const piRes = await callPiApi(env, `/payments/${paymentId}/approve`, "POST");
        if (!piRes.ok) return jsonResponse(request, { error: "approve failed", details: piRes.data }, piRes.status);
        return jsonResponse(request, { ok: true, paymentId, pi: piRes.data });
      }

      if (request.method === "POST" && pathname === "/api/payments/complete") {
        const body = await request.json().catch(() => ({}));
        const paymentId = String(body.paymentId || "").trim();
        const txid = String(body.txid || "").trim();
        if (!paymentId || !txid) {
          return jsonResponse(request, { error: "paymentId and txid are required" }, 400);
        }

        const piRes = await callPiApi(env, `/payments/${paymentId}/complete`, "POST", { txid });
        if (!piRes.ok) return jsonResponse(request, { error: "complete failed", details: piRes.data }, piRes.status);

        const record = { paymentId, txid, uid: body.uid || "", completedAt: new Date().toISOString() };
        await saveKvRecord(env, `payment:${paymentId}`, record);
        return jsonResponse(request, { ok: true, ...record });
      }

      if (request.method === "POST" && pathname === "/api/payments/a2u") {
        const adminKey = request.headers.get("X-Admin-Key") || "";
        if (!env.ADMIN_SECRET || adminKey !== env.ADMIN_SECRET) {
          return jsonResponse(request, { error: "Unauthorized" }, 401);
        }
        const body = await request.json().catch(() => ({}));
        const uid = String(body.uid || "").trim();
        const amount = Number(body.amount || TEST_AMOUNT);
        const memo = String(body.memo || `${SERVICE_NAME} A2U`).trim();
        if (!uid) return jsonResponse(request, { error: "uid is required" }, 400);

        const piRes = await callPiApi(env, "/payments", "POST", {
          payment: { amount, memo, metadata: { uid, type: "a2u", service: SERVICE_NAME }, uid },
        });
        if (!piRes.ok) return jsonResponse(request, { error: "a2u failed", details: piRes.data }, piRes.status);
        return jsonResponse(request, { ok: true, pi: piRes.data });
      }

      return jsonResponse(request, { error: "Not found" }, 404);
    } catch (err) {
      return jsonResponse(request, { error: err?.message || "Internal error" }, 500);
    }
  },
};
