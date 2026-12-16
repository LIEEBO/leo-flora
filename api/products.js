const { SUPABASE_URL, getServiceKey, supabaseRest } = require('./_lib/supabase');
const { verifyCatalogRequest, clearCatalogCookie } = require('./_lib/catalog_auth');
const { extractClientIp, isRequestBlocked } = require('./_lib/security');

let STATIC_CATS = {};
let STATIC_TH_NAMES = {};
let STATIC_TAGS = {};
try {
  STATIC_CATS = require('../assets/product-categories.json');
} catch {
  STATIC_CATS = {};
}
try {
  STATIC_TH_NAMES = require('../assets/product-names-th.json');
} catch {
  STATIC_TH_NAMES = {};
}
try {
  STATIC_TAGS = require('../assets/product-tags.json');
} catch {
  STATIC_TAGS = {};
}

const CAT_KEYWORDS = {
  all: [],
  single: ['单支', 'single', 'stem', 'rose', '玫瑰', '牡丹', '绣球', '百合', '郁金香', '向日葵'],
  bouquets: ['把', '束', 'bouquet', 'bunch', '花头'],
  greenery: ['叶', '草', '尤加利', '绿', '芦苇', '枯枝', 'leaf', 'leaves', 'eucalyptus', 'grass'],
  walls: ['墙', 'wall', 'backdrop', '花排'],
  trees: ['树', 'tree', '竹', '芭蕉', '蕨'],
  vines: ['藤', '条', '花环', '花圈', 'vine', 'garland', 'wreath', 'wisteria', '紫藤'],
  orchids: ['蝴蝶兰', '兰花', '泰国兰', '蕙兰', 'phalaenopsis', 'orchid'],
  fruits: ['果枝', '红果', '浆果', '柠檬', '石榴', '柿子', '苹果果', 'fruit', 'berry', 'lemon', 'pomegranate'],
  potted: ['盆栽', '盆景', '带盆', '小盆', 'potted', 'bonsai'],
};

const VALID_CATEGORIES = new Set(Object.keys(CAT_KEYWORDS));
const CACHE_TTL_MS = 60 * 1000;
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 48;

let catalogCache = {
  loadedAt: 0,
  products: [],
  categoryCounts: { all: 0 },
};

async function loadLiveCategories() {
  let merged = { ...STATIC_CATS };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const bust = Math.floor(Date.now() / 60000);
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/public/quote-product-images/public-categories.json?t=${bust}`,
      { signal: controller.signal, cache: 'no-store' }
    );
    clearTimeout(timer);
    if (res.ok) {
      const live = await res.json();
      if (live && typeof live === 'object') {
        merged = { ...merged, ...live };
      }
    }
  } catch {
    // Graceful fallback to static categories
  }
  return merged;
}

async function fetchAllProductsServerSide() {
  const now = Date.now();
  if (catalogCache.products.length > 0 && now - catalogCache.loadedAt < CACHE_TTL_MS) {
    return catalogCache;
  }

  if (!getServiceKey()) {
    throw new Error('SUPABASE_SECRET_KEY is not configured in Vercel Environment Variables.');
  }

  const visionCats = await loadLiveCategories();
  const allRows = [];
  const batchSize = 1000;
  let offset = 0;

  while (true) {
    const query = `products?select=id,sku,img,name_zh,name_en,name_es,name_ar,desc&order=id.asc&limit=${batchSize}&offset=${offset}`;
    const r = await supabaseRest(query, { useServiceRole: true });
    if (!r.ok) {
      throw new Error(`Supabase products query failed (${r.status})`);
    }
    const rows = Array.isArray(r.data) ? r.data : [];
    if (rows.length === 0) break;
    allRows.push(...rows);
    if (rows.length < batchSize) break;
    offset += batchSize;
  }

  const categoryCounts = { all: allRows.length };
  const normalized = allRows.map((p) => {
    const upperSku = String(p.sku || '').toUpperCase();
    const cats = Array.isArray(visionCats[upperSku]) ? visionCats[upperSku] : [];
    cats.forEach((c) => {
      categoryCounts[c] = (categoryCounts[c] || 0) + 1;
    });

    const nameTh = STATIC_TH_NAMES[upperSku] || '';
    const tagInfo = STATIC_TAGS[upperSku] || null;
    const tagColors = tagInfo && Array.isArray(tagInfo.c) ? tagInfo.c : [];
    const tagOccasions = tagInfo && Array.isArray(tagInfo.o) ? tagInfo.o : [];
    const tagMaterials = tagInfo && Array.isArray(tagInfo.m) ? tagInfo.m : [];
    const tagFlower = tagInfo && tagInfo.f ? String(tagInfo.f).replace(/_/g, ' ') : '';
    const tagSearchText = [
      tagFlower,
      ...tagColors.map((x) => x.replace(/_/g, ' ')),
      ...tagOccasions.map((x) => x.replace(/_/g, ' ')),
      ...tagMaterials.map((x) => x.replace(/_/g, ' ')),
    ].join(' ');
    const searchBlob = `${p.sku || ''} ${p.name_zh || ''} ${p.name_en || ''} ${p.name_es || ''} ${p.name_ar || ''} ${nameTh} ${tagSearchText}`.toLowerCase();

    return {
      item: {
        id: p.id,
        sku: p.sku || '',
        img: p.img || '',
        name_zh: p.name_zh || '',
        name_en: p.name_en || '',
        name_es: p.name_es || '',
        name_ar: p.name_ar || '',
        name_th: nameTh,
        size: p.desc || '',
        cats,
      },
      tagColors,
      tagOccasions,
      tagMaterials,
      searchBlob,
      fallbackCatBlob: `${p.name_zh || ''} ${p.name_en || ''}`.toLowerCase(),
    };
  });

  catalogCache = {
    loadedAt: now,
    products: normalized,
    categoryCounts,
  };
  return catalogCache;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Vary', 'Cookie');

  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    return res.status(200).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  // 第一步：严格校验服务端签名的 HttpOnly 注册凭证，未通过直接返回 401，不查数据
  const auth = verifyCatalogRequest(req);
  if (!auth.valid) {
    return res.status(401).json({
      ok: false,
      error: 'Registration required to access the product catalog.',
    });
  }

  // 第二步：校验当前 IP 与该注册账号是否已被管理员封禁，命中则立即吊销 Cookie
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

  try {
    const cache = await fetchAllProductsServerSide();

    const rawCat = String((req.query && req.query.category) || 'all').trim().toLowerCase();
    const category = VALID_CATEGORIES.has(rawCat) ? rawCat : 'all';

    const rawColor = String((req.query && req.query.color) || 'all').trim().toLowerCase().slice(0, 32);
    const rawOccasion = String((req.query && req.query.occasion) || 'all').trim().toLowerCase().slice(0, 32);
    const rawMaterial = String((req.query && req.query.material) || 'all').trim().toLowerCase().slice(0, 32);

    const rawQ = String((req.query && req.query.q) || '').trim().toLowerCase().slice(0, 120);
    const keywords = rawQ ? rawQ.split(/\s+/).filter(Boolean) : [];

    const page = Math.max(parseInt(req.query && req.query.page, 10) || 1, 1);
    const requestedLimit = parseInt(req.query && req.query.limit, 10) || DEFAULT_LIMIT;
    const limit = Math.min(Math.max(requestedLimit, 1), MAX_LIMIT);

    const matched = cache.products.filter((entry) => {
      if (category !== 'all') {
        if (entry.item.cats.length > 0) {
          if (!entry.item.cats.includes(category)) return false;
        } else {
          const catKws = CAT_KEYWORDS[category] || [];
          if (catKws.length > 0 && !catKws.some((ck) => entry.fallbackCatBlob.includes(ck))) {
            return false;
          }
        }
      }
      if (rawColor !== 'all' && !entry.tagColors.includes(rawColor)) return false;
      if (rawOccasion !== 'all' && !entry.tagOccasions.includes(rawOccasion)) return false;
      if (rawMaterial !== 'all' && !entry.tagMaterials.includes(rawMaterial)) return false;
      if (keywords.length > 0) {
        if (!keywords.every((kw) => entry.searchBlob.includes(kw))) return false;
      }
      return true;
    });

    const total = matched.length;
    const start = (page - 1) * limit;
    const items = matched.slice(start, start + limit).map((e) => e.item);

    return res.status(200).json({
      ok: true,
      page,
      limit,
      total,
      total_all: cache.products.length,
      has_more: start + items.length < total,
      category,
      category_counts: cache.categoryCounts,
      items,
      user: {
        name: auth.payload.name || '',
        email: auth.payload.email || '',
      },
    });
  } catch (err) {
    console.error('products api error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to load catalog.' });
  }
};

module.exports.fetchAllProductsServerSide = fetchAllProductsServerSide;
