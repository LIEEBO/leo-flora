const net = require('node:net');
const { supabaseRest } = require('./supabase');

const CACHE_TTL_MS = 15 * 1000;
const blockCache = new Map();

function normalizeIp(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let ip = raw.trim();
  if (!ip) return '';
  // 处理逗号分隔（x-forwarded-for 取第一个真实客户端 IP）
  if (ip.includes(',')) {
    ip = ip.split(',')[0].trim();
  }
  // 去掉 IPv6 方括号 [::1]
  if (ip.startsWith('[') && ip.includes(']')) {
    ip = ip.slice(1, ip.indexOf(']')).trim();
  }
  // 处理 IPv4:port 形式（仅当恰好 1 个冒号且左侧像 IPv4 时）
  const colonParts = ip.split(':');
  if (colonParts.length === 2 && net.isIP(colonParts[0]) === 4) {
    ip = colonParts[0];
  }
  // 处理 IPv4-mapped IPv6（::ffff:1.2.3.4）
  if (ip.toLowerCase().startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIP(mapped) === 4) {
      ip = mapped;
    }
  }
  return net.isIP(ip) ? ip : '';
}

function isValidIp(ip) {
  return Boolean(normalizeIp(ip));
}

function extractClientIp(req) {
  const hdr = (req && req.headers) || {};
  const candidates = [
    hdr['cf-connecting-ip'],
    hdr['true-client-ip'],
    hdr['x-real-ip'],
    hdr['x-forwarded-for'],
    req && req.socket && req.socket.remoteAddress,
  ];
  for (const cand of candidates) {
    const ip = normalizeIp(cand);
    if (ip) return ip;
  }
  return '';
}

function mergeIpHistory(existingHistory, ...ips) {
  const set = new Set();
  if (Array.isArray(existingHistory)) {
    for (const item of existingHistory) {
      const clean = normalizeIp(item);
      if (clean) set.add(clean);
    }
  }
  for (const item of ips) {
    const clean = normalizeIp(item);
    if (clean) set.add(clean);
  }
  return Array.from(set).slice(-20);
}

function invalidateBlockCache() {
  blockCache.clear();
}

function getCachedDecision(key) {
  const hit = blockCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    blockCache.delete(key);
    return null;
  }
  return hit.value;
}

function setCachedDecision(key, value) {
  if (blockCache.size > 500) {
    blockCache.clear();
  }
  blockCache.set(key, { ts: Date.now(), value });
}

/**
 * 检查当前请求（IP / 邮箱 / 客户ID）是否被封禁。
 * 若数据库尚未执行升级 SQL（表或列不存在），安全降级为不拦截，避免影响正常业务。
 */
async function isRequestBlocked({ ip = '', email = '', leadId = '' } = {}) {
  const cleanIp = normalizeIp(ip);
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanLeadId = String(leadId || '').trim();

  if (!cleanIp && !cleanEmail && !cleanLeadId) {
    return { blocked: false, reason: null };
  }

  const cacheKey = `${cleanIp}|${cleanEmail}|${cleanLeadId}`;
  const cached = getCachedDecision(cacheKey);
  if (cached) return cached;

  let result = { blocked: false, reason: null };

  try {
    // 1. 检查 IP 黑名单表
    if (cleanIp) {
      const ipRes = await supabaseRest(
        `blocked_ips?select=id,ip,reason&ip=eq.${encodeURIComponent(cleanIp)}&is_active=eq.true&limit=1`,
        { useServiceRole: true }
      );
      if (ipRes.ok && Array.isArray(ipRes.data) && ipRes.data.length > 0) {
        result = {
          blocked: true,
          scope: 'ip',
          reason: ipRes.data[0].reason || 'IP blocked',
        };
        setCachedDecision(cacheKey, result);
        return result;
      }
    }

    // 2. 检查客户账号封禁状态
    const leadFilters = [];
    if (cleanLeadId) leadFilters.push(`id.eq.${encodeURIComponent(cleanLeadId)}`);
    if (cleanEmail) leadFilters.push(`email.eq.${encodeURIComponent(cleanEmail)}`);

    if (leadFilters.length > 0) {
      const orExpr = leadFilters.length === 1 ? leadFilters[0].replace('.eq.', '=eq.') : `or=(${leadFilters.join(',')})`;
      const leadRes = await supabaseRest(
        `customer_leads?select=id,status,is_banned,ban_reason&${orExpr}&limit=5`,
        { useServiceRole: true }
      );
      if (leadRes.ok && Array.isArray(leadRes.data)) {
        const bannedRow = leadRes.data.find((row) => row && (row.is_banned === true || row.status === 'banned'));
        if (bannedRow) {
          result = {
            blocked: true,
            scope: 'account',
            reason: bannedRow.ban_reason || 'Account banned',
          };
          setCachedDecision(cacheKey, result);
          return result;
        }
      }
    }
  } catch (err) {
    console.error('isRequestBlocked check error (fail-open):', err.message);
  }

  setCachedDecision(cacheKey, result);
  return result;
}

// ============================================================
// Cloudflare WAF IP Access Rules API 联动
// 环境变量：CLOUDFLARE_API_TOKEN、CLOUDFLARE_ZONE_ID
// ============================================================

function getCfConfig() {
  const token = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const zoneId = (process.env.CLOUDFLARE_ZONE_ID || '').trim();
  return {
    configured: Boolean(token && zoneId),
    token,
    zoneId,
  };
}

async function cfFetch(path, options = {}) {
  const { token, zoneId } = getCfConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => null);
    return { ok: res.ok && data && data.success === true, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

async function cfFindRuleByIp(ip) {
  const cleanIp = normalizeIp(ip);
  if (!cleanIp) return null;
  const res = await cfFetch(
    `/firewall/access_rules/rules?configuration.value=${encodeURIComponent(cleanIp)}&per_page=5`,
    { method: 'GET' }
  );
  if (res.ok && Array.isArray(res.data.result) && res.data.result.length > 0) {
    return res.data.result[0];
  }
  return null;
}

async function cfBlockIp(ip, note = '') {
  const cleanIp = normalizeIp(ip);
  if (!cleanIp) {
    return { configured: false, synced: false, status: 'failed', ruleId: null, error: 'Invalid IP address' };
  }

  const cfg = getCfConfig();
  if (!cfg.configured) {
    return {
      configured: false,
      synced: false,
      status: 'not_configured',
      ruleId: null,
      error: 'CLOUDFLARE_API_TOKEN or CLOUDFLARE_ZONE_ID not configured in Vercel',
    };
  }

  try {
    const target = net.isIP(cleanIp) === 6 ? 'ip6' : 'ip';
    const safeNote = String(note || `Leo Faux Admin Block (${cleanIp})`).slice(0, 200);
    const res = await cfFetch('/firewall/access_rules/rules', {
      method: 'POST',
      body: JSON.stringify({
        mode: 'block',
        configuration: { target, value: cleanIp },
        notes: safeNote,
      }),
    });

    if (res.ok && res.data && res.data.result && res.data.result.id) {
      return {
        configured: true,
        synced: true,
        status: 'synced',
        ruleId: res.data.result.id,
        error: null,
      };
    }

    // 如果 Cloudflare 提示该 IP 规则已存在（code 10009），查询已有规则 ID 并视为同步成功
    const errors = (res.data && Array.isArray(res.data.errors) && res.data.errors) || [];
    const isDuplicate = errors.some((e) => e.code === 10009 || /duplicate/i.test(e.message || ''));
    if (isDuplicate) {
      const existing = await cfFindRuleByIp(cleanIp);
      return {
        configured: true,
        synced: true,
        status: 'synced',
        ruleId: existing ? existing.id : null,
        error: null,
      };
    }

    const errMsg = errors.map((e) => `${e.code || ''}: ${e.message || ''}`).join('; ') || `Cloudflare HTTP ${res.status}`;
    return {
      configured: true,
      synced: false,
      status: 'failed',
      ruleId: null,
      error: errMsg.slice(0, 300),
    };
  } catch (err) {
    return {
      configured: true,
      synced: false,
      status: 'failed',
      ruleId: null,
      error: String(err.message || err).slice(0, 300),
    };
  }
}

async function cfUnblockIp(ip, cfRuleId = '') {
  const cfg = getCfConfig();
  if (!cfg.configured) {
    return { configured: false, synced: false, error: 'Cloudflare not configured' };
  }

  try {
    let ruleId = String(cfRuleId || '').trim();
    if (!ruleId && ip) {
      const existing = await cfFindRuleByIp(ip);
      if (existing && existing.id) ruleId = existing.id;
    }
    if (!ruleId) {
      // Cloudflare 上本就没有这条规则，视为已解封
      return { configured: true, synced: true, error: null };
    }

    const res = await cfFetch(`/firewall/access_rules/rules/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
    });
    if (res.ok || res.status === 404) {
      return { configured: true, synced: true, error: null };
    }

    const errors = (res.data && Array.isArray(res.data.errors) && res.data.errors) || [];
    const errMsg = errors.map((e) => `${e.code || ''}: ${e.message || ''}`).join('; ') || `Cloudflare HTTP ${res.status}`;
    return { configured: true, synced: false, error: errMsg.slice(0, 300) };
  } catch (err) {
    return { configured: true, synced: false, error: String(err.message || err).slice(0, 300) };
  }
}

module.exports = {
  normalizeIp,
  isValidIp,
  extractClientIp,
  mergeIpHistory,
  invalidateBlockCache,
  isRequestBlocked,
  getCfConfig,
  cfBlockIp,
  cfUnblockIp,
};
