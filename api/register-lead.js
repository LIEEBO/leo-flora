const { supabaseRest, setCors, parseBody } = require('./_lib/supabase');
const { validateName, validateEmailStrict, validatePhoneStrict } = require('./_lib/validator');
const { extractClientIp, mergeIpHistory, isRequestBlocked } = require('./_lib/security');
const { createAndSendVerification } = require('./_lib/email_verification');
const { sanitizeClientMeta, evaluateGeoRisk } = require('./_lib/risk');

function decodeGeoHeader(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
}

function readGeo(req) {
  const hdr = (req && req.headers) || {};
  // 站点套了 Cloudflare CDN，优先读取 Cloudflare 原始访客地理头；
  // 否则 x-vercel-ip-* 会读到 Cloudflare 回源边缘节点国家（如 MX->US, VN->SG, TR->NL）。
  const cfCountryRaw = String(hdr['cf-ipcountry'] || '').trim().toUpperCase();
  const cfCountry = cfCountryRaw && cfCountryRaw !== 'XX' && cfCountryRaw !== 'T1' ? cfCountryRaw : null;
  const vercelCountry = String(hdr['x-vercel-ip-country'] || '').trim().toUpperCase() || null;
  const country = cfCountry || vercelCountry;

  const cfRegion = decodeGeoHeader(hdr['cf-region-code'] || hdr['cf-region']);
  const cfCity = decodeGeoHeader(hdr['cf-ipcity']);
  const sameCountryAsVercel = Boolean(!cfCountry || !vercelCountry || cfCountry === vercelCountry);

  const region = cfRegion || (sameCountryAsVercel ? decodeGeoHeader(hdr['x-vercel-ip-country-region']) : null);
  const city = cfCity || (sameCountryAsVercel ? decodeGeoHeader(hdr['x-vercel-ip-city']) : null);

  return { country, region, city };
}

module.exports = async (req, res) => {
  setCors(res, 'POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method Not Allowed' });

  try {
    const clientIp = extractClientIp(req);
    const body = parseBody(req);

    // 1. 优先拦截已被拉黑的 IP
    const ipBlock = await isRequestBlocked({ ip: clientIp });
    if (ipBlock.blocked) {
      return res.status(403).json({ ok: false, error: 'Access denied.' });
    }

    // 2. 严格格式校验（含一次性临时邮箱黑名单、DNS MX 校验、禁止中国大陆手机号）
    const nameCheck = validateName(body.name);
    if (!nameCheck.ok) return res.status(400).json({ ok: false, field: 'name', error: nameCheck.error });

    const emailCheck = await validateEmailStrict(body.email);
    if (!emailCheck.ok) return res.status(400).json({ ok: false, field: 'email', error: emailCheck.error });

    // 检查该邮箱账号是否已被管理员封禁
    const accountBlock = await isRequestBlocked({ email: emailCheck.value });
    if (accountBlock.blocked) {
      return res.status(403).json({ ok: false, error: 'Access denied.' });
    }

    const phoneCheck = validatePhoneStrict(body.phone);
    if (!phoneCheck.ok) {
      return res.status(400).json({
        ok: false,
        field: 'phone',
        code: phoneCheck.code || null,
        error: phoneCheck.error,
      });
    }

    const interests = Array.isArray(body.product_interest)
      ? body.product_interest.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 12)
      : [];
    const message = String(body.message || '').trim().slice(0, 1500);
    const previousLeadId = String(body.previous_lead_id || '').trim();
    const geo = readGeo(req);
    const clientMeta = sanitizeClientMeta(body.client_meta);
    const risk = evaluateGeoRisk({
      country: geo.country,
      phone: phoneCheck.value,
      clientMeta,
    });

    const contactSummary = `${emailCheck.value} | ${phoneCheck.value}`;
    const nowIso = new Date().toISOString();

    // 3. 查找是否已有同邮箱客户
    const existingRes = await supabaseRest(
      `customer_leads?select=*&or=(email.eq.${encodeURIComponent(emailCheck.value)},contact.eq.${encodeURIComponent(emailCheck.value)},contact.eq.${encodeURIComponent(contactSummary)})&limit=1`,
      { useServiceRole: true }
    );

    let targetExisting =
      existingRes.ok && Array.isArray(existingRes.data) && existingRes.data.length > 0
        ? existingRes.data[0]
        : null;

    // 支持用户在「待验证」阶段修改邮箱：若原记录仍未验证且新邮箱尚未被他人占用，直接原地更新邮箱避免产生废记录
    if (!targetExisting && previousLeadId && /^[0-9a-f-]{36}$/i.test(previousLeadId)) {
      const prevRes = await supabaseRest(
        `customer_leads?select=*&id=eq.${encodeURIComponent(previousLeadId)}&limit=1`,
        { useServiceRole: true }
      );
      if (prevRes.ok && Array.isArray(prevRes.data) && prevRes.data[0]) {
        const prev = prevRes.data[0];
        if (prev.email_verified !== true && prev.is_banned !== true && prev.status !== 'banned') {
          targetExisting = prev;
        }
      }
    }

    let savedLead = null;
    let isNewLead = false;

    if (targetExisting) {
      if (targetExisting.is_banned === true || targetExisting.status === 'banned') {
        return res.status(403).json({ ok: false, error: 'Access denied.' });
      }

      const patchPayload = {
        name: nameCheck.value,
        email: emailCheck.value,
        phone: phoneCheck.value,
        contact: contactSummary,
        last_seen_at: nowIso,
        country: geo.country,
        region: geo.region,
        city: geo.city,
        risk_flags: risk.risk_flags,
        risk_level: risk.risk_level,
      };
      if (clientMeta) patchPayload.client_meta = clientMeta;
      if (interests.length > 0) patchPayload.product_interest = interests;
      if (message) patchPayload.message = message;
      if (clientIp) {
        if (!targetExisting.ip_address) patchPayload.ip_address = clientIp;
        patchPayload.last_ip = clientIp;
        patchPayload.ip_history = mergeIpHistory(
          targetExisting.ip_history,
          targetExisting.ip_address,
          targetExisting.last_ip,
          clientIp
        );
      }

      const upd = await supabaseRest(`customer_leads?id=eq.${encodeURIComponent(targetExisting.id)}`, {
        method: 'PATCH',
        body: patchPayload,
        prefer: 'return=representation',
        useServiceRole: true,
      });

      if (!upd.ok) {
        console.error('Update customer_leads failed:', upd.status, upd.data);
        return res.status(500).json({ ok: false, error: 'Database save failed. Please try again.' });
      }
      savedLead = Array.isArray(upd.data) && upd.data[0] ? upd.data[0] : { ...targetExisting, ...patchPayload };
    } else {
      isNewLead = true;
      const insertPayload = {
        name: nameCheck.value,
        email: emailCheck.value,
        phone: phoneCheck.value,
        contact: contactSummary,
        product_interest: interests,
        message: message || null,
        status: 'pending_verification',
        email_verified: false,
        source: 'shop',
        country: geo.country,
        region: geo.region,
        city: geo.city,
        client_meta: clientMeta,
        risk_flags: risk.risk_flags,
        risk_level: risk.risk_level,
        last_seen_at: nowIso,
      };
      if (clientIp) {
        insertPayload.ip_address = clientIp;
        insertPayload.last_ip = clientIp;
        insertPayload.ip_history = [clientIp];
      }

      const ins = await supabaseRest('customer_leads', {
        method: 'POST',
        body: insertPayload,
        prefer: 'return=representation',
        useServiceRole: true,
      });

      if (!ins.ok || !Array.isArray(ins.data) || !ins.data[0]) {
        console.error('Insert customer_leads failed:', ins.status, ins.data);
        return res.status(500).json({ ok: false, error: 'Database save failed. Please try again.' });
      }
      savedLead = ins.data[0];
    }

    // 4. 发送 6 位验证码 + 一键验证链接邮件（未验证前绝不签发目录 Cookie，也不推送 AI Webhook）
    const sendResult = await createAndSendVerification({
      req,
      lead: savedLead,
      email: emailCheck.value,
      clientIp,
    });

    if (!sendResult.ok) {
      return res.status(sendResult.status || 500).json({
        ok: false,
        field: 'email',
        retry_after: sendResult.retry_after || null,
        error: sendResult.error,
      });
    }

    return res.status(200).json({
      ok: true,
      is_new: isNewLead,
      requires_verification: true,
      verification_sent: true,
      cooldown_seconds: sendResult.cooldown_seconds,
      expires_in_minutes: sendResult.expires_in_minutes,
      lead: {
        id: savedLead.id,
        name: nameCheck.value,
        email: emailCheck.value,
        phone: phoneCheck.value,
        contact: contactSummary,
      },
    });
  } catch (err) {
    console.error('register-lead error:', err);
    return res.status(500).json({ ok: false, error: 'Server error, please try again shortly.' });
  }
};
