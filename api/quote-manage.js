const { authenticateRequest, setCors, parseBody } = require('./_lib/supabase');
const {
  roundHalfUp,
  fetchLiveFxRates,
  generateSecureToken,
  isValidToken,
  getStore,
  loadMasterCatalog,
} = require('./_lib/quote_store');

const SITE_BASE_URL = (process.env.SITE_BASE_URL || 'https://www.leofaux.com').replace(/\/$/, '');

module.exports = async (req, res) => {
  setCors(res, 'GET,POST,PATCH,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const auth = await authenticateRequest(req);
  if (!auth.authorized) {
    return res.status(401).json({ ok: false, error: 'Unauthorized. Admin login or x-api-key required.' });
  }
  if (auth.actor === 'admin') {
    const allowedAdmin = (process.env.ADMIN_EMAIL || 'yiwuleofaux@gmail.com').trim().toLowerCase();
    if (String(auth.email || '').trim().toLowerCase() !== allowedAdmin) {
      return res.status(403).json({ ok: false, error: 'Forbidden: unauthorized user account.' });
    }
  }

  const store = getStore();

  try {
    if (req.method === 'GET') {
      const mode = String((req.query || {}).mode || 'dashboard');
      if (mode === 'fx_rates') {
        const liveFx = await fetchLiveFxRates(String((req.query || {}).refresh || '') === '1');
        return res.status(200).json({ ok: true, live_fx: liveFx });
      }

      if (mode === 'catalog_summary') {
        const [master, liveFx] = await Promise.all([loadMasterCatalog(true), fetchLiveFxRates()]);
        const activeItems = (master.items || []).filter((x) => x.status === 'active');
        const catCounts = {};
        const subCounts = {};
        for (const it of activeItems) {
          catCounts[it.primary_cat] = (catCounts[it.primary_cat] || 0) + 1;
          subCounts[it.sub_cat] = (subCounts[it.sub_cat] || 0) + 1;
        }
        return res.status(200).json({
          ok: true,
          total_active: activeItems.length,
          updated_at: master.updated_at || null,
          cat_counts: catCounts,
          sub_counts: subCounts,
          live_fx: liveFx,
        });
      }

      if (mode === 'order_detail') {
        const orderId = String((req.query || {}).order_id || '').trim();
        if (!/^ORD-[A-Za-z0-9-]+$/.test(orderId)) {
          return res.status(400).json({ ok: false, error: 'Invalid order_id' });
        }
        const ord = await store.getJson(`orders/${orderId}.json`, null);
        if (!ord) return res.status(404).json({ ok: false, error: 'Order not found' });
        return res.status(200).json({ ok: true, order: ord });
      }

      const links = (await store.getJson('links/_index.json', [])) || [];
      const orders = (await store.getJson('orders/_index.json', [])) || [];
      // Enrich top 40 links with live view_count & last_viewed_at from per-token JSON
      const topSlice = links.slice(0, 40);
      await Promise.all(
        topSlice.map(async (l) => {
          if (!l || !isValidToken(l.token)) return;
          const liveDoc = await store.getJson(`links/${l.token}.json`, null);
          if (liveDoc) {
            l.view_count = liveDoc.view_count || 0;
            l.last_viewed_at = liveDoc.last_viewed_at || null;
            l.is_revoked = Boolean(liveDoc.is_revoked);
            l.expires_at = liveDoc.expires_at;
          }
        })
      );
      const decoratedLinks = links.map((l) => ({
        ...l,
        url: `${SITE_BASE_URL}/quote.html?s=${l.token}`,
      }));
      return res.status(200).json({ ok: true, links: decoratedLinks, orders });
    }

    if (req.method === 'POST') {
      const body = parseBody(req);
      const master = await loadMasterCatalog(true);
      let candidates = (master.items || []).filter((x) => x.status === 'active' && Number(x.base_price_rmb) > 0);

      if (Array.isArray(body.primary_cats) && body.primary_cats.length > 0) {
        const pset = new Set(body.primary_cats);
        candidates = candidates.filter((x) => pset.has(x.primary_cat));
      }
      if (Array.isArray(body.sub_cats) && body.sub_cats.length > 0) {
        const sset = new Set(body.sub_cats);
        candidates = candidates.filter((x) => sset.has(x.sub_cat));
      }
      if (body.tag) {
        candidates = candidates.filter((x) => Array.isArray(x.tags) && x.tags.includes(body.tag));
      }
      const reqSeason = String(body.season || '').trim().toLowerCase();
      if (reqSeason === 'spring' || reqSeason === 'autumn') {
        candidates = candidates.filter((x) => (x.season === 'autumn' ? 'autumn' : 'spring') === reqSeason);
      }
      if (body.max_price !== undefined && body.max_price !== null && String(body.max_price).trim() !== '') {
        const mp = Number(body.max_price);
        if (mp > 0) candidates = candidates.filter((x) => Number(x.base_price_rmb) <= mp);
      }
      if (Array.isArray(body.skus) && body.skus.length > 0) {
        const skuSet = new Set(body.skus.map((s) => String(s || '').trim().toUpperCase()).filter(Boolean));
        if (skuSet.size > 0) candidates = candidates.filter((x) => skuSet.has(x.sku));
      }

      const lockedPrices = {};
      for (const c of candidates) {
        lockedPrices[c.sku] = Number(c.base_price_rmb || 0);
      }

      const token = generateSecureToken(12);
      const now = new Date();
      const vDays = body.validity_days;
      const expiresAt =
        vDays !== null && vDays !== undefined && String(vDays).trim() !== '' && Number(vDays) > 0
          ? new Date(now.getTime() + Number(vDays) * 86400 * 1000).toISOString()
          : null;

      const curCode = String(body.currency || 'RMB').toUpperCase();
      let resolvedRate = Number(body.exchange_rate);
      if (!(resolvedRate > 0)) {
        const fx = await fetchLiveFxRates();
        resolvedRate = curCode === 'THB' ? roundHalfUp(fx.cny_thb, 2) : (curCode === 'USD' ? roundHalfUp(fx.usd_cny, 2) : 1.0);
      }

      const linkDoc = {
        token,
        client_name: String(body.client_name || '').trim(),
        lang: String(body.lang || 'en').toLowerCase(),
        currency: curCode,
        exchange_rate: resolvedRate,
        price_factor: Number(body.price_factor) > 0 ? Number(body.price_factor) : 1.0,
        fixed_add_rmb: Number(body.fixed_add_rmb || 0),
        hangtag_mode: String(body.hangtag_mode || 'none'),
        hangtag_rmb_per_pc: Number(body.hangtag_rmb_per_pc || 0.2),
        trucking_enabled: body.trucking_enabled !== false,
        trucking_threshold_ctns: Number(body.trucking_threshold_ctns || 3),
        trucking_fee_in_currency: Number(body.trucking_fee_in_currency !== undefined ? body.trucking_fee_in_currency : 80),
        tax_disclaimer_enabled: body.tax_disclaimer_enabled !== false,
        access_code: String(body.access_code || '').trim(),
        created_at: now.toISOString(),
        expires_at: expiresAt,
        is_revoked: false,
        view_count: 0,
        last_viewed_at: null,
        sku_count: candidates.length,
        locked_prices: lockedPrices,
      };

      await store.putJson(`links/${token}.json`, linkDoc);
      const idx = (await store.getJson('links/_index.json', [])) || [];
      const { locked_prices, ...summary } = linkDoc;
      idx.unshift(summary);
      await store.putJson('links/_index.json', idx.slice(0, 1000));

      return res.status(200).json({
        ok: true,
        link: {
          ...summary,
          url: `${SITE_BASE_URL}/quote.html?s=${token}`,
        },
      });
    }

    if (req.method === 'PATCH') {
      const body = parseBody(req);
      const token = String(body.token || '').trim();
      const action = String(body.action || '').trim();
      if (!isValidToken(token)) {
        return res.status(400).json({ ok: false, error: 'Invalid token' });
      }

      const doc = await store.getJson(`links/${token}.json`, null);
      if (!doc) return res.status(404).json({ ok: false, error: 'Link not found' });

      if (action === 'revoke') {
        doc.is_revoked = true;
      } else if (action === 'restore') {
        doc.is_revoked = false;
      } else if (action === 'extend') {
        const days = Math.max(1, Number(body.extend_days) || 15);
        doc.is_revoked = false;
        doc.expires_at = new Date(Date.now() + days * 86400 * 1000).toISOString();
      } else if (action === 'permanent') {
        doc.is_revoked = false;
        doc.expires_at = null;
      } else if (action === 'refresh_prices') {
        const master = await loadMasterCatalog(true);
        const latestMap = new Map(
          (master.items || [])
            .filter((x) => x.status === 'active')
            .map((x) => [x.sku, Number(x.base_price_rmb || 0)])
        );
        const nextLocked = {};
        for (const sku of Object.keys(doc.locked_prices || {})) {
          if (latestMap.has(sku)) nextLocked[sku] = latestMap.get(sku);
        }
        doc.locked_prices = nextLocked;
        doc.sku_count = Object.keys(nextLocked).length;
      } else {
        return res.status(400).json({ ok: false, error: `Unknown action: ${action}` });
      }

      await store.putJson(`links/${token}.json`, doc);
      const idx = (await store.getJson('links/_index.json', [])) || [];
      const { locked_prices, ...summary } = doc;
      const updatedIdx = idx.map((x) => (x.token === token ? summary : x));
      await store.putJson('links/_index.json', updatedIdx);

      return res.status(200).json({
        ok: true,
        link: { ...summary, url: `${SITE_BASE_URL}/quote.html?s=${token}` },
      });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    console.error('quote-manage error:', err);
    return res.status(500).json({ ok: false, error: err.message || 'Server error' });
  }
};
