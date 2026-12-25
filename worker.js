const VALIDATION_KEY = "a2ecb35ee7cf0d3346e5039bbda0dc50ce4daa199fe32b52f084e57d764aa6a3aa403cde442f732143387c28a5d44ad7a67d2fcaee0c264e1158c932e89f65b5";
const SERVICE_NAME = "darkweb-club-testnet";
const MAX_PIONEERS = 5;
const TEST_AMOUNT = "0.01";

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function isAuthorizedAdmin(request, env) {
  if (!env.ADMIN_SECRET) return false;
  const provided = request.headers.get("X-Admin-Key") || "";
  return provided.length > 0 && provided === env.ADMIN_SECRET;
}

async function getStats(env) {
  if (!env.PIONEERS_KV) {
    return { paidCount: 0, remainingSlots: MAX_PIONEERS, pioneers: [] };
  }
  const raw = await env.PIONEERS_KV.get("pioneers_index");
  const list = raw ? JSON.parse(raw) : [];
  const paidCount = list.length;
  return {
    paidCount,
    remainingSlots: Math.max(0, MAX_PIONEERS - paidCount),
    pioneers: list,
  };
}

async function recordPioneerPayment(env, payload) {
  if (!env.PIONEERS_KV) {
    throw new Error("PIONEERS_KV binding is missing");
  }
  const uid = String(payload.uid || "").trim();
  const username = String(payload.username || "").trim();
  const paymentId = String(payload.paymentId || "").trim();
  const txid = String(payload.txid || "").trim();

  if (!uid || !paymentId) {
    return { ok: false, error: "uid and paymentId are required" };
  }

  const current = await getStats(env);
  const existing = current.pioneers.find((p) => p.uid === uid || p.paymentId === paymentId);
  if (existing) {
    return { ok: true, duplicate: true, paidCount: current.paidCount };
  }

  if (current.paidCount >= MAX_PIONEERS) {
    return { ok: false, error: "Pioneer quota (5) is full" };
  }

  const entry = {
    uid,
    username,
    paymentId,
    txid,
    amount: TEST_AMOUNT,
    service: SERVICE_NAME,
    paidAt: new Date().toISOString(),
  };

  const updated = [...current.pioneers, entry];
  await env.PIONEERS_KV.put("pioneers_index", JSON.stringify(updated));
  await env.PIONEERS_KV.put(`payment:${paymentId}`, JSON.stringify(entry));

  return {
    ok: true,
    duplicate: false,
    paidCount: updated.length,
    remainingSlots: Math.max(0, MAX_PIONEERS - updated.length),
  };
}

async function callPiApi(env, path, method = "POST", body = null) {
  if (!env.PI_API_KEY) {
    throw new Error("PI_API_KEY secret is missing");
  }
  const res = await fetch(`https://api.minepi.com/v2${path}`, {
    method,
