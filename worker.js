const AMOUNT = 0.01, MAX_RECIPIENTS = 20;
const PI = "https://api.minepi.com/v2";
const HORIZON = "https://api.testnet.minepi.com";
const PASSPHRASE = "Pi Testnet";

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const enc = new TextEncoder();
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
const u64 = n => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n)); return b; };
const vbytes = b => cat(u32(b.length), b, new Uint8Array((4 - (b.length % 4)) % 4));
const b64 = b => btoa(String.fromCharCode(...b));
const sha = async b => new Uint8Array(await crypto.subtle.digest("SHA-256", b));

function decodeKey(s) {
  let bits = 0, val = 0; const out = [];
  for (const c of s) {
    const i = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c);
    if (i < 0) throw new Error("Invalid wallet key");
    val = ((val << 5) | i) & 0xffff; bits += 5;
    if (bits >= 8) { out.push((val >> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out.slice(1, 33));
}

async function loadWallet(seed) {
  const s = (seed || "").trim();
  if (!/^S[A-Z2-7]{55}$/.test(s)) throw new Error("WALLET_PRIVATE_SEED is missing or wrong");
  const pkcs8 = cat(new Uint8Array([48,46,2,1,0,48,5,6,3,43,101,112,4,34,4,32]), decodeKey(s));
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, true, ["sign"]);
  const x = (await crypto.subtle.exportKey("jwk", key)).x.replace(/-/g, "+").replace(/_/g, "/");
  return { key, pub: Uint8Array.from(atob(x), c => c.charCodeAt(0)) };
}

export async function buildTx({ wallet, to, sequence, fee, memo, maxTime }) {
  const account = k => cat(u32(0), k);
  const tx = cat(
    account(wallet.pub), u32(fee), u64(sequence),
    u32(1), u64(0), u64(maxTime),
    u32(1), vbytes(enc.encode(memo)),
    u32(1), u32(0), u32(1), account(decodeKey(to)), u32(0), u64(Math.round(AMOUNT * 1e7)),
    u32(0)
  );
  const hash = await sha(cat(await sha(enc.encode(PASSPHRASE)), u32(2), tx));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, wallet.key, hash));
  const xdr = b64(cat(u32(2), tx, u32(1), wallet.pub.slice(28), vbytes(sig)));
  return { xdr, txid: [...hash].map(x => x.toString(16).padStart(2, "0")).join("") };
}

async function pi(env, path, method = "GET", body) {
  const res = await fetch(PI + path, { method, headers: { Authorization: `Key ${env.PI_API_KEY}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Pi ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

async function horizon(path, init) {
  const res = await fetch(HORIZON + path, init);
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function send(env, kv, payment) {
  const id = payment.identifier;
  let txid = payment.transaction?.txid || await kv.get(`tx:${id}`);
  const onChain = txid && (await horizon(`/transactions/${txid}`)).ok;
  if (!payment.transaction?.txid && !onChain) {
    const wallet = await loadWallet(env.WALLET_PRIVATE_SEED);
    if (decodeKey(payment.from_address).join() !== wallet.pub.join()) throw new Error("WALLET_PRIVATE_SEED does not match the app wallet");
    const acc = await horizon(`/accounts/${payment.from_address}`);
    if (!acc.ok) throw new Error("App wallet not found on Testnet");
    const last = await horizon("/ledgers?order=desc&limit=1");
    const fee = last.data?._embedded?.records?.[0]?.base_fee_in_stroops || 100000;
    const tx = await buildTx({ wallet, to: payment.to_address, sequence: BigInt(acc.data.sequence) + 1n, fee, memo: id, maxTime: Math.floor(Date.now() / 1000) + 180 });
    txid = tx.txid;
    await kv.put(`tx:${id}`, txid);
    const sent = await horizon("/transactions", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "tx=" + encodeURIComponent(tx.xdr) });
    if (!sent.ok) throw new Error("Blockchain: " + JSON.stringify(sent.data?.extras?.result_codes || sent.data));
  }
  await pi(env, `/payments/${id}/complete`, "POST", { txid });
  return txid;
}

async function claim(env, kv, accessToken) {
  const me = await fetch(PI + "/me", { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!me.ok) return json({ error: "Login again" }, 401);
  const { uid } = await me.json();
  const count = async () => (await kv.list({ prefix: "a2u:" })).keys.length;
  if (await kv.get(`a2u:${uid}`)) return json({ ok: true, already: true, recipients: await count() });
  if (await count() >= MAX_RECIPIENTS) return json({ error: "Test limit reached" }, 403);
  const open = (await pi(env, "/payments/incomplete_server_payments")).incomplete_server_payments || [];
  let mine;
  for (const p of open) {
    if (p.user_uid === uid) mine = p;
    else {
      await send(env, kv, p);
      await kv.put(`a2u:${p.user_uid}`, p.to_address);
    }
  }
  const payment = mine || await pi(env, "/payments", "POST", { payment: { amount: AMOUNT, memo: "XTB testnet reward", metadata: { type: "a2u" }, uid } });
  const txid = await send(env, kv, payment);
  await kv.put(`a2u:${uid}`, payment.to_address);
  return json({ ok: true, txid, recipients: await count() });
}

const legal = (title, text) => new Response(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:system-ui;padding:24px;line-height:1.8"><h1>${title}</h1><p>${text}</p><a href="/">العودة</a>`, { headers: { "content-type": "text/html; charset=utf-8" } });

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const kv = env.PIONEERS_KV;
    try {
      if (pathname === "/health") return json({ ok: true, hasApiKey: !!env.PI_API_KEY, hasWalletSeed: !!env.WALLET_PRIVATE_SEED, hasKv: !!kv });
      if (pathname === "/privacy") return legal("سياسة الخصوصية", "نستخدم معرّف المستخدم وعنوان المحفظة وبيانات المعاملات التجريبية لاختبار Pi Testnet فقط، ولا نطلب عبارة الاسترداد.");
      if (pathname === "/terms") return legal("شروط الاستخدام", "تطبيق مخصص للاختبار على شبكة Pi Testnet. عملات Test-Pi بلا قيمة.");
      if (request.method !== "POST") return env.ASSETS.fetch(request);
      const body = await request.json().catch(() => ({}));
      if (pathname === "/register-uid") {
        if (!body.uid) return json({ error: "uid is required" }, 400);
        await kv.put(`uid:${body.uid}`, JSON.stringify({ uid: body.uid, username: body.username }));
        return json({ ok: true });
      }
      if (pathname === "/api/a2u/claim") return await claim(env, kv, body.accessToken);
      const m = pathname.match(/^\/api\/payments\/(approve|complete)$/);
      if (m && /^[\w-]+$/.test(body.paymentId || "")) {
        await pi(env, `/payments/${body.paymentId}/${m[1]}`, "POST", m[1] === "complete" ? { txid: body.txid } : undefined);
        return json({ ok: true });
      }
      return json({ error: "Not found" }, 404);
    } catch (e) {
      return json({ error: e.message }, 500);
    }
  }
};
