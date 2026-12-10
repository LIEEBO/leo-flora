const crypto = require('node:crypto');
const { setCors, parseBody } = require('./_lib/supabase');
const { getStore } = require('./_lib/quote_store');
const { extractClientIp, isRequestBlocked } = require('./_lib/security');

const CHANNEL_LABELS = {
  excel: '官网导出Excel',
  online_quote: '官网在线提交询盘',
  whatsapp: '官网WhatsApp询盘',
};

module.exports = async (req, res) => {
  setCors(res, 'POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = parseBody(req);
    const clientIp = extractClientIp(req);
    const blockCheck = await isRequestBlocked({
      ip: clientIp,
      email: String(body.email || '').trim().toLowerCase(),
    });
    if (blockCheck.blocked) {
      return res.status(403).json({ ok: false, error: 'Access denied.' });
    }
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const validItems = [];
    let totalQty = 0;

    for (const it of rawItems.slice(0, 500)) {
      const sku = String(it?.sku || '').trim().toUpperCase();
      if (!sku || sku === 'NOTE') continue;
      const qty = Math.max(1, Math.min(999999, parseInt(it?.qty, 10) || 1));
      totalQty += qty;
      validItems.push({
        sku,
        name_zh: String(it?.name_zh || '').trim().slice(0, 120),
        name_en: String(it?.name_en || '').trim().slice(0, 160),
        size: String(it?.size || '').trim().slice(0, 80),
        qty,
        img: String(it?.img || '').trim().slice(0, 400),
      });
    }

    if (validItems.length === 0) {
      return res.status(400).json({ ok: false, error: 'Wishlist items cannot be empty.' });
    }

    const rawChannel = String(body.channel || 'excel').trim().toLowerCase();
    const channel = CHANNEL_LABELS[rawChannel] ? rawChannel : 'excel';
    const customerName = String(body.customer_name || '').trim().slice(0, 120) || 'Guest Buyer';
    const email = String(body.email || '').trim().slice(0, 160);
    const phone = String(body.phone || '').trim().slice(0, 80);
    const contact = String(body.contact || '').trim().slice(0, 240)
      || [email, phone].filter(Boolean).join(' | ')
      || '(官网未留联系方式)';
    const note = String(body.note || '').trim().slice(0, 1000);
    const lang = String(body.lang || 'en').trim().toLowerCase().slice(0, 10);

    // Derive geo from payload or Vercel request headers
    const hdr = req.headers || {};
    const country = String(body.country || hdr['x-vercel-ip-country'] || '').trim().slice(0, 64);
    const region = String(body.region || hdr['x-vercel-ip-country-region'] || '').trim().slice(0, 64);
    const city = String(body.city || hdr['x-vercel-ip-city'] || '').trim().slice(0, 64);

    const nowIso = new Date().toISOString();
    const dateTag = nowIso.slice(0, 10).replace(/-/g, '');
    const wishlistId = `WL-${dateTag}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const doc = {
      wishlist_id: wishlistId,
      source: 'website_shop',
      channel,
      customer_name: customerName,
      email,
      phone,
      contact,
      lang,
      country,
      region,
      city,
      note,
      total_styles: validItems.length,
      total_qty: totalQty,
      items: validItems,
      created_at: nowIso,
    };

    const store = getStore();
    await store.putJson(`wishlists/${wishlistId}.json`, doc);

    const idx = (await store.getJson('wishlists/_index.json', [])) || [];
    idx.unshift({
      wishlist_id: wishlistId,
      channel,
      customer_name: customerName,
      contact,
      country,
      city,
      total_styles: validItems.length,
      total_qty: totalQty,
      created_at: nowIso,
    });
    await store.putJson('wishlists/_index.json', idx.slice(0, 500));

    if (typeof store.notifyOrderEmail === 'function') {
      const locText = [country, region, city].filter(Boolean).join(' / ') || '未知地区';
      const mailLines = validItems.slice(0, 80).map(
        (x) => `- ${x.sku} (${x.name_zh || x.name_en || '-'}): ${x.qty} pcs${x.size ? ` [${x.size}]` : ''}`
      );
      if (validItems.length > 80) {
        mailLines.push(`... 其余 ${validItems.length - 80} 款请在极速报价系统「💖 官网心愿单」中查看`);
      }
      await store.notifyOrderEmail({
        subject: `💖 官网心愿单${CHANNEL_LABELS[channel]} ${wishlistId} — ${customerName} (${validItems.length}款 / ${totalQty}件)`,
        text: [
          `触发方式: ${CHANNEL_LABELS[channel]}`,
          `客户名称: ${customerName}`,
          `联系方式: ${contact}`,
          `访客地区: ${locText}`,
          `总计: ${validItems.length} 款 / ${totalQty} 件`,
          note ? `客户备注: ${note}` : '',
          '',
          '心愿单款式明细:',
          ...mailLines,
        ].filter(Boolean).join('\n'),
      });
    }

    return res.status(200).json({ ok: true, wishlist_id: wishlistId });
  } catch (err) {
    console.error('wishlist-push error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to sync wishlist.' });
  }
};
