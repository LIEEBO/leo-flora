const crypto = require('node:crypto');

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://pdenhgnxrgngwvqtrmhk.supabase.co').replace(/\/$/, '');
const PRIVATE_BUCKET = 'quote-private-store';
const TOKEN_REGEX = /^[A-Za-z0-9]{10,24}$/;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function getSecretKey() {
  const k = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!k) {
    throw new Error('SUPABASE_SECRET_KEY is not configured in Vercel Environment Variables.');
  }
  return k;
}

function roundHalfUp(val, decimals = 2) {
  const factor = Math.pow(10, decimals);
  return Math.round((Number(val) + Number.EPSILON) * factor) / factor;
}

function generateSecureToken(len = 12) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

function isValidToken(token) {
  return typeof token === 'string' && TOKEN_REGEX.test(token.trim());
}

// Default production adapter backed by Supabase Private Storage Bucket
const prodAdapter = {
  async getJson(key, defaultValue = null) {
    const sk = getSecretKey();
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${PRIVATE_BUCKET}/${key}`, {
      method: 'GET',
      headers: {
        apikey: sk,
        Authorization: `Bearer ${sk}`,
      },
    });
    if (res.status === 400 || res.status === 404) return defaultValue;
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Storage read error (${res.status}): ${errText}`);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : defaultValue;
  },

  async putJson(key, obj) {
    const sk = getSecretKey();
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${PRIVATE_BUCKET}/${key}`, {
      method: 'POST',
      headers: {
        apikey: sk,
        Authorization: `Bearer ${sk}`,
        'Content-Type': 'application/json',
        'x-upsert': 'true',
        'Cache-Control': '15',
      },
      body: JSON.stringify(obj),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Storage write error (${res.status}): ${errText}`);
    }
  },

  async deleteKey(key) {
    const sk = getSecretKey();
    await fetch(`${SUPABASE_URL}/storage/v1/object/${PRIVATE_BUCKET}/${key}`, {
      method: 'DELETE',
      headers: {
        apikey: sk,
        Authorization: `Bearer ${sk}`,
      },
    });
  },

  async notifyOrderEmail({ subject, text }) {
    const adminEmail = (process.env.GMAIL_USER || 'yiwuleofaux@gmail.com').trim();
    try {
      const { sendLeadEmail } = require('./mailer');
      return await sendLeadEmail({ to: adminEmail, subject, text });
    } catch (err) {
      console.warn('Order notification email warning:', err.message);
      return { sent: false };
    }
  },

  async recordInquiryRow(payload) {
    try {
      const { supabaseRest } = require('./supabase');
      return await supabaseRest('inquiries', {
        method: 'POST',
        body: payload,
        prefer: 'return=minimal',
        useServiceRole: true,
      });
    } catch (err) {
      console.warn('Inquiry table sync warning:', err.message);
      return { ok: false };
    }
  },
};

let activeAdapter = prodAdapter;

function _setStorageAdapterForTest(mockAdapter) {
  activeAdapter = mockAdapter || prodAdapter;
}

function getStore() {
  return activeAdapter;
}

let cachedMaster = { data: null, ts: 0 };
async function loadMasterCatalog(forceFresh = false) {
  const now = Date.now();
  if (!forceFresh && activeAdapter === prodAdapter && cachedMaster.data && now - cachedMaster.ts < 25000) {
    return cachedMaster.data;
  }
  const doc = await activeAdapter.getJson('catalog/master.json', { items: [] });
  if (activeAdapter === prodAdapter) {
    cachedMaster = { data: doc, ts: now };
  }
  return doc || { items: [] };
}

function currencySymbol(currency) {
  const c = String(currency || 'RMB').toUpperCase();
  if (c === 'USD') return '$';
  if (c === 'THB') return '฿';
  return '¥';
}

let cachedFx = { data: null, ts: 0 };
async function fetchLiveFxRates(forceFresh = false) {
  const now = Date.now();
  if (!forceFresh && cachedFx.data && now - cachedFx.ts < 15 * 60 * 1000) {
    return cachedFx.data;
  }

  const endpoints = [
    {
      url: 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=CNY,THB',
      parse: (d) => ({
        usd_cny: Number(d?.rates?.CNY),
        usd_thb: Number(d?.rates?.THB),
        updated_date: d?.date || new Date().toISOString().slice(0, 10),
        source: 'ecb_frankfurter',
      }),
    },
    {
      url: 'https://open.er-api.com/v6/latest/USD',
      parse: (d) => ({
        usd_cny: Number(d?.rates?.CNY),
        usd_thb: Number(d?.rates?.THB),
        updated_date: new Date().toISOString().slice(0, 10),
        source: 'er_api',
      }),
    },
  ];

  for (const ep of endpoints) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3200);
      const res = await fetch(ep.url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      clearTimeout(timer);
      if (!res || !res.ok) continue;
      const raw = await res.json();
      const p = ep.parse(raw);
      if (p.usd_cny > 3 && p.usd_thb > 10) {
        const fx = {
          usd_cny: roundHalfUp(p.usd_cny, 4),
          cny_thb: roundHalfUp(p.usd_thb / p.usd_cny, 4),
          usd_thb: roundHalfUp(p.usd_thb, 4),
          updated_date: p.updated_date,
          source: p.source,
        };
        cachedFx = { data: fx, ts: now };
        return fx;
      }
    } catch {
      // Try next FX provider
    }
  }

  return cachedFx.data || {
    usd_cny: 6.65,
    cny_thb: 5.09,
    usd_thb: 33.93,
    updated_date: new Date().toISOString().slice(0, 10),
    source: 'fallback',
  };
}

function computeFinalUnitPrice({
  basePriceRmb,
  priceFactor = 1.0,
  fixedAddRmb = 0.0,
  hangtagMode = 'none',
  hangtagRmbPerPc = 0.0,
  currency = 'RMB',
  exchangeRate = 6.65,
}) {
  let adj = Number(basePriceRmb || 0) * Number(priceFactor || 1) + Number(fixedAddRmb || 0);
  if (hangtagMode === 'included' && Number(hangtagRmbPerPc || 0) > 0) {
    adj += Number(hangtagRmbPerPc);
  }
  adj = Math.max(0, adj);
  const cur = String(currency || 'RMB').toUpperCase();
  if (cur === 'USD') {
    const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 6.65;
    return roundHalfUp(adj / rate, 2);
  }
  if (cur === 'THB') {
    const rate = Number(exchangeRate) > 0 ? Number(exchangeRate) : 5.09;
    return roundHalfUp(adj * rate, 1);
  }
  return roundHalfUp(adj, 1);
}

function checkLinkState(linkDoc) {
  if (!linkDoc) return { ok: false, status: 404, code: 'NOT_FOUND', error: 'Quotation link not found.' };
  if (linkDoc.is_revoked) {
    return { ok: false, status: 410, code: 'REVOKED', error: 'This quotation link has expired or been updated. Please contact Leo Faux for the latest quote.' };
  }
  if (linkDoc.expires_at) {
    const expMs = Date.parse(linkDoc.expires_at);
    if (!Number.isNaN(expMs) && expMs < Date.now()) {
      return { ok: false, status: 410, code: 'EXPIRED', error: 'This quotation link has expired. Please contact Leo Faux on WhatsApp (+86 186 5792 6791) for an updated quote.' };
    }
  }
  return { ok: true };
}

function buildSanitizedQuotePayload(linkDoc, masterItems, liveFx = null) {
  const lockedMap = linkDoc.locked_prices || {};
  const bySku = new Map();
  for (const it of masterItems || []) {
    if (it && it.status === 'active') {
      bySku.set(String(it.sku || '').toUpperCase(), it);
    }
  }

  const currency = String(linkDoc.currency || 'RMB').toUpperCase();
  const defaultRate = currency === 'THB' ? 5.09 : (currency === 'USD' ? 6.65 : 1.0);
  const exchangeRate = Number(linkDoc.exchange_rate) > 0 ? Number(linkDoc.exchange_rate) : defaultRate;
  const hangtagMode = String(linkDoc.hangtag_mode || 'none');
  const hangtagRmb = Number(linkDoc.hangtag_rmb_per_pc || 0);
  let optionalHangtagFeeInCurrency = 0;
  if (hangtagMode === 'optional' && hangtagRmb > 0) {
    if (currency === 'USD') optionalHangtagFeeInCurrency = roundHalfUp(hangtagRmb / exchangeRate, 2);
    else if (currency === 'THB') optionalHangtagFeeInCurrency = roundHalfUp(hangtagRmb * exchangeRate, 2);
    else optionalHangtagFeeInCurrency = roundHalfUp(hangtagRmb, 2);
  }

  const sanitizedItems = [];
  for (const [rawSku, lockedBase] of Object.entries(lockedMap)) {
    const baseNum = Number(lockedBase);
    if (!(baseNum > 0)) continue;
    const sku = String(rawSku || '').toUpperCase();
    const src = bySku.get(sku);
    if (!src || src.status !== 'active' || !(Number(src.base_price_rmb) > 0)) continue;

    const unitPrice = computeFinalUnitPrice({
      basePriceRmb: baseNum,
      priceFactor: Number(linkDoc.price_factor || 1.0),
      fixedAddRmb: Number(linkDoc.fixed_add_rmb || 0.0),
      hangtagMode,
      hangtagRmbPerPc: hangtagRmb,
      currency,
      exchangeRate,
    });
    if (!(unitPrice > 0)) continue;

    sanitizedItems.push({
      sku: src.sku,
      name_zh: src.name_zh || '',
      name_en: src.name_en || '',
      name_ar: src.name_ar || '',
      name_es: src.name_es || '',
      name_th: src.name_th || '',
      primary_cat: src.primary_cat || 'single',
      sub_cat: src.sub_cat || 'other',
      season: src.season === 'autumn' ? 'autumn' : 'spring',
      tags: src.tags || [],
      unit_price: unitPrice,
      size_text: src.size_text || '',
      qty_per_ctn: Number(src.qty_per_ctn || 1),
      inner_box: Number(src.inner_box || 0),
      cbm: src.cbm !== undefined ? src.cbm : null,
      carton_dim_display: src.carton_dim_display || '-',
      unit_weight_g: src.unit_weight_g !== undefined ? src.unit_weight_g : null,
      net_weight_kg: src.net_weight_kg !== undefined ? src.net_weight_kg : null,
      gross_weight_kg: src.gross_weight_kg !== undefined ? src.gross_weight_kg : null,
      moq_pcs: Number(src.moq_pcs || 1),
      moq_ctns: Number(src.moq_ctns || 1),
      image_url: src.image_url || '',
    });
  }

  return {
    quoteMeta: {
      token: linkDoc.token,
      client_name: linkDoc.client_name || '',
      lang: linkDoc.lang || 'en',
      currency,
      exchange_rate: exchangeRate,
      live_fx: liveFx,
      hangtag_mode: hangtagMode,
      optional_hangtag_fee_per_pc: optionalHangtagFeeInCurrency,
      trucking_enabled: Boolean(linkDoc.trucking_enabled !== false),
      trucking_threshold_ctns: Number(linkDoc.trucking_threshold_ctns || 3),
      trucking_fee: roundHalfUp(Number(linkDoc.trucking_fee_in_currency || 0), 2),
      tax_disclaimer_enabled: Boolean(linkDoc.tax_disclaimer_enabled !== false),
      expires_at: linkDoc.expires_at || null,
    },
    items: sanitizedItems,
  };
}

module.exports = {
  roundHalfUp,
  currencySymbol,
  fetchLiveFxRates,
  generateSecureToken,
  isValidToken,
  getStore,
  loadMasterCatalog,
  computeFinalUnitPrice,
  checkLinkState,
  buildSanitizedQuotePayload,
  _setStorageAdapterForTest,
};
