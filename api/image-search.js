const { verifyCatalogRequest, clearCatalogCookie } = require('./_lib/catalog_auth');
const { extractClientIp, isRequestBlocked } = require('./_lib/security');
const { fetchAllProductsServerSide } = require('./products');

const MAX_B64_CHARS = 700 * 1024; // ~500KB binary max

function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return null;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Vary', 'Cookie');

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
    return res.status(200).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  // 第一道安全门禁：严格校验 HttpOnly 登录凭证，未注册登录一律拒绝
  const auth = verifyCatalogRequest(req);
  if (!auth.valid) {
    return res.status(401).json({
      ok: false,
      error: 'Please register and sign in to use Visual Search.',
    });
  }

  // 第二道安全门禁：校验 IP 与账号黑名单，命中立即拦截并吊销 Cookie
  const clientIp = extractClientIp(req);
  const blockCheck = await isRequestBlocked({
    ip: clientIp,
    email: auth.payload.email || '',
    leadId: auth.payload.lid || '',
  });
  if (blockCheck.blocked) {
    clearCatalogCookie(res, req);
    return res.status(403).json({
      ok: false,
      error: 'Access denied.',
    });
  }

  const upstreamUrl = String(process.env.IMAGE_SEARCH_API_URL || '').trim();
  const upstreamSecret = String(process.env.IMAGE_SEARCH_SECRET || '').trim();
  if (!upstreamUrl || !upstreamSecret) {
    return res.status(503).json({
      ok: false,
      error: 'Visual search service is temporarily unavailable.',
    });
  }

  const body = parseJsonBody(req);
  const rawB64 = String((body && body.image_base64) || '').trim();
  if (!rawB64 || rawB64.length > MAX_B64_CHARS) {
    return res.status(400).json({
      ok: false,
      error: 'Invalid or oversized image payload.',
    });
  }

  const match = rawB64.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
  const mime = match ? `image/${match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase()}` : 'image/jpeg';
  const cleanB64 = match ? match[2] : rawB64;

  let imgBuffer;
  try {
    imgBuffer = Buffer.from(cleanB64, 'base64');
  } catch {
    return res.status(400).json({ ok: false, error: 'Malformed base64 image.' });
  }
  if (!imgBuffer || imgBuffer.length < 100 || imgBuffer.length > 512 * 1024) {
    return res.status(400).json({ ok: false, error: 'Image size out of allowed range.' });
  }

  const topK = Math.min(Math.max(parseInt(body && body.top_k, 10) || 24, 1), 36);

  try {
    const form = new FormData();
    form.append('file', new Blob([imgBuffer], { type: mime }), 'query.jpg');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    const sep = upstreamUrl.includes('?') ? '&' : '?';
    const upstreamRes = await fetch(`${upstreamUrl}${sep}top_k=${topK}`, {
      method: 'POST',
      headers: {
        'X-Search-Secret': upstreamSecret,
      },
      body: form,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!upstreamRes.ok) {
      const errText = await upstreamRes.text().catch(() => '');
      console.error('image-search upstream error:', upstreamRes.status, errText.slice(0, 200));
      return res.status(502).json({
        ok: false,
        error: 'Visual search engine busy, please try again shortly.',
      });
    }

    const upstreamJson = await upstreamRes.json();
    const rawResults = Array.isArray(upstreamJson && upstreamJson.results)
      ? upstreamJson.results
      : [];

    // 第三道安全保障：严格只映射到官网公开商品库，自动过滤任何已下架/禁发款式
    const cache = await fetchAllProductsServerSide();
    const bySku = new Map();
    for (const entry of cache.products) {
      const k = String(entry.item.sku || '').toUpperCase();
      if (k && !bySku.has(k)) {
        bySku.set(k, entry.item);
      }
    }

    const items = [];
    for (const r of rawResults) {
      const skuKey = String(r.sku || '').toUpperCase();
      const prod = bySku.get(skuKey);
      if (prod) {
        items.push({
          ...prod,
          similarity: typeof r.score === 'number' ? r.score : null,
        });
      }
    }

    return res.status(200).json({
      ok: true,
      elapsed_ms: upstreamJson.elapsed_ms || 0,
      total: items.length,
      items,
    });
  } catch (err) {
    console.error('image-search api error:', err);
    return res.status(502).json({
      ok: false,
      error: 'Visual search timed out, please retry.',
    });
  }
};
