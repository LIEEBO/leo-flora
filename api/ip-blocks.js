const { supabaseRest, authenticateRequest, setCors, parseBody } = require('./_lib/supabase');
const {
  normalizeIp,
  mergeIpHistory,
  invalidateBlockCache,
  getCfConfig,
  cfBlockIp,
  cfUnblockIp,
} = require('./_lib/security');

async function upsertBlockedIp({ ip, reason, leadId, leadName, leadEmail, createdBy }) {
  const cleanIp = normalizeIp(ip);
  if (!cleanIp) {
    return { ok: false, ip, error: '无效的 IP 地址格式' };
  }

  const cfNote = `Leo Faux Block: ${leadName || leadEmail || cleanIp}${reason ? ` - ${reason}` : ''}`;
  const cfRes = await cfBlockIp(cleanIp, cfNote);
  const nowIso = new Date().toISOString();

  // 检查是否已存在该 IP 记录
  const existRes = await supabaseRest(
    `blocked_ips?select=id,cf_rule_id&ip=eq.${encodeURIComponent(cleanIp)}&limit=1`,
    { useServiceRole: true }
  );

  const recordPayload = {
    ip: cleanIp,
    reason: String(reason || '管理员手动封禁').slice(0, 300),
    lead_id: leadId || null,
    lead_name: leadName ? String(leadName).slice(0, 120) : null,
    lead_email: leadEmail ? String(leadEmail).slice(0, 180) : null,
    cf_rule_id: cfRes.ruleId || (existRes.ok && existRes.data && existRes.data[0] ? existRes.data[0].cf_rule_id : null),
    cf_sync_status: cfRes.status,
    cf_sync_error: cfRes.error || null,
    is_active: true,
    created_by: createdBy || 'admin',
    unblocked_at: null,
  };

  let dbRes;
  if (existRes.ok && Array.isArray(existRes.data) && existRes.data.length > 0) {
    const existingId = existRes.data[0].id;
    dbRes = await supabaseRest(`blocked_ips?id=eq.${encodeURIComponent(existingId)}`, {
      method: 'PATCH',
      body: { ...recordPayload, created_at: nowIso },
      prefer: 'return=representation',
      useServiceRole: true,
    });
  } else {
    dbRes = await supabaseRest('blocked_ips', {
      method: 'POST',
      body: recordPayload,
      prefer: 'return=representation',
      useServiceRole: true,
    });
  }

  invalidateBlockCache();

  if (!dbRes.ok) {
    return {
      ok: false,
      ip: cleanIp,
      cf: cfRes,
      error: typeof dbRes.data === 'object' ? JSON.stringify(dbRes.data) : String(dbRes.data || 'Database error'),
    };
  }

  return {
    ok: true,
    ip: cleanIp,
    record: Array.isArray(dbRes.data) ? dbRes.data[0] : dbRes.data,
    cf: cfRes,
  };
}

module.exports = async (req, res) => {
  setCors(res, 'GET,POST,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const auth = await authenticateRequest(req);
  if (!auth.authorized) {
    if (auth.forbidden) {
      return res.status(403).json({ ok: false, error: 'Forbidden: unauthorized user account.' });
    }
    return res.status(401).json({ ok: false, error: 'Unauthorized. Admin login required.' });
  }

  const cfCfg = getCfConfig();

  try {
    // 1. GET：获取黑名单列表 + Cloudflare 配置状态
    if (req.method === 'GET') {
      const includeInactive = req.query && req.query.all === '1';
      const filter = includeInactive ? '' : '&is_active=eq.true';
      const listRes = await supabaseRest(
        `blocked_ips?select=*&order=created_at.desc&limit=500${filter}`,
        { useServiceRole: true }
      );

      if (!listRes.ok) {
        return res.status(listRes.status).json({
          ok: false,
          cf_configured: cfCfg.configured,
          error: '请先在 Supabase SQL Editor 执行 supabase-ip-ban-upgrade.sql 建表',
          detail: listRes.data,
        });
      }

      return res.status(200).json({
        ok: true,
        cf_configured: cfCfg.configured,
        items: Array.isArray(listRes.data) ? listRes.data : [],
      });
    }

    // 2. POST：封禁客户账号 + 所有历史 IP / 手动封禁 IP / 重新同步 Cloudflare
    if (req.method === 'POST') {
      const body = parseBody(req);
      const action = String(body.action || (body.lead_id ? 'ban_lead' : 'block_ip')).trim();
      const reason = String(body.reason || '测试/垃圾账号封禁').trim().slice(0, 300);
      const actorLabel = auth.email || auth.actor || 'admin';

      // 2a. 按客户一键封禁（封账号 + 封所有关联 IP）
      if (action === 'ban_lead') {
        const leadId = String(body.lead_id || '').trim();
        if (!leadId) {
          return res.status(400).json({ ok: false, error: 'Missing lead_id' });
        }

        const leadRes = await supabaseRest(
          `customer_leads?select=*&id=eq.${encodeURIComponent(leadId)}&limit=1`,
          { useServiceRole: true }
        );
        if (!leadRes.ok || !Array.isArray(leadRes.data) || leadRes.data.length === 0) {
          return res.status(404).json({ ok: false, error: '找不到该客户记录' });
        }

        const lead = leadRes.data[0];
        const extraIp = normalizeIp(body.extra_ip || body.ip || '');
        const allIps = mergeIpHistory(lead.ip_history, lead.ip_address, lead.last_ip, extraIp);

        // 更新客户表为已封禁
        const leadPatch = {
          status: 'banned',
          is_banned: true,
          banned_at: new Date().toISOString(),
          ban_reason: reason,
        };
        if (extraIp) {
          leadPatch.ip_history = allIps;
          if (!lead.ip_address) leadPatch.ip_address = extraIp;
          if (!lead.last_ip) leadPatch.last_ip = extraIp;
        }

        const updRes = await supabaseRest(`customer_leads?id=eq.${encodeURIComponent(leadId)}`, {
          method: 'PATCH',
          body: leadPatch,
          prefer: 'return=representation',
          useServiceRole: true,
        });
        if (!updRes.ok) {
          return res.status(500).json({
            ok: false,
            error: '更新客户封禁状态失败，请确认已在 Supabase 执行 supabase-ip-ban-upgrade.sql',
            detail: updRes.data,
          });
        }

        // 逐个封禁关联 IP 并推送到 Cloudflare
        const ipResults = [];
        for (const ip of allIps) {
          const r = await upsertBlockedIp({
            ip,
            reason,
            leadId: lead.id,
            leadName: lead.name || '',
            leadEmail: lead.email || '',
            createdBy: actorLabel,
          });
          ipResults.push(r);
        }

        invalidateBlockCache();

        return res.status(200).json({
          ok: true,
          cf_configured: cfCfg.configured,
          lead: Array.isArray(updRes.data) ? updRes.data[0] : updRes.data,
          blocked_ips: ipResults,
          blocked_ip_count: ipResults.filter((x) => x.ok).length,
          cf_synced_count: ipResults.filter((x) => x.cf && x.cf.synced).length,
        });
      }

      // 2b. 手动封禁单个 IP 或重新同步 CF
      if (action === 'block_ip' || action === 'resync_cf') {
        const cleanIp = normalizeIp(body.ip || '');
        if (!cleanIp) {
          return res.status(400).json({ ok: false, error: '请输入合法的 IPv4 或 IPv6 地址（例如 142.250.190.46）' });
        }

        const r = await upsertBlockedIp({
          ip: cleanIp,
          reason: reason || '管理员手动封禁',
          leadId: body.lead_id || null,
          leadName: body.lead_name || '',
          leadEmail: body.lead_email || '',
          createdBy: actorLabel,
        });

        if (!r.ok) {
          return res.status(500).json({ ok: false, error: r.error, cf: r.cf });
        }

        return res.status(200).json({
          ok: true,
          cf_configured: cfCfg.configured,
          item: r.record,
          cf: r.cf,
        });
      }

      return res.status(400).json({ ok: false, error: `Unsupported action: ${action}` });
    }

    // 3. DELETE：解封 IP 或解封整个客户账号
    if (req.method === 'DELETE') {
      const body = parseBody(req);
      const leadId = String(body.lead_id || (req.query && req.query.lead_id) || '').trim();
      const targetIp = normalizeIp(body.ip || (req.query && req.query.ip) || '');
      const blockId = String(body.id || (req.query && req.query.id) || '').trim();
      const nowIso = new Date().toISOString();

      // 3a. 解封整个客户（同时解封该客户名下的所有已封 IP）
      if (leadId) {
        const restoreStatus = String(body.restore_status || 'invalid').trim();
        const updLead = await supabaseRest(`customer_leads?id=eq.${encodeURIComponent(leadId)}`, {
          method: 'PATCH',
          body: {
            is_banned: false,
            banned_at: null,
            ban_reason: null,
            status: ['new', 'invalid', 'replied', 'qualified', 'won', 'ai_following'].includes(restoreStatus)
              ? restoreStatus
              : 'invalid',
          },
          prefer: 'return=representation',
          useServiceRole: true,
        });

        const ipRowsRes = await supabaseRest(
          `blocked_ips?select=*&lead_id=eq.${encodeURIComponent(leadId)}&is_active=eq.true`,
          { useServiceRole: true }
        );
        const unblockedIps = [];
        if (ipRowsRes.ok && Array.isArray(ipRowsRes.data)) {
          for (const row of ipRowsRes.data) {
            const cfRes = await cfUnblockIp(row.ip, row.cf_rule_id);
            await supabaseRest(`blocked_ips?id=eq.${encodeURIComponent(row.id)}`, {
              method: 'PATCH',
              body: {
                is_active: false,
                unblocked_at: nowIso,
                cf_rule_id: cfRes.synced ? null : row.cf_rule_id,
              },
              useServiceRole: true,
            });
            unblockedIps.push({ ip: row.ip, cf: cfRes });
          }
        }

        invalidateBlockCache();
        return res.status(200).json({
          ok: updLead.ok,
          lead: Array.isArray(updLead.data) ? updLead.data[0] : updLead.data,
          unblocked_ips: unblockedIps,
        });
      }

      // 3b. 按 ID 或 IP 解封单条 IP 记录
      if (!targetIp && !blockId) {
        return res.status(400).json({ ok: false, error: 'Missing ip, id or lead_id' });
      }

      const query = blockId
        ? `blocked_ips?select=*&id=eq.${encodeURIComponent(blockId)}&limit=1`
        : `blocked_ips?select=*&ip=eq.${encodeURIComponent(targetIp)}&limit=1`;
      const findRes = await supabaseRest(query, { useServiceRole: true });
      const row = findRes.ok && Array.isArray(findRes.data) ? findRes.data[0] : null;

      if (!row) {
        return res.status(404).json({ ok: false, error: '黑名单中未找到该 IP 记录' });
      }

      const cfRes = await cfUnblockIp(row.ip, row.cf_rule_id);
      const patchRes = await supabaseRest(`blocked_ips?id=eq.${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        body: {
          is_active: false,
          unblocked_at: nowIso,
          cf_rule_id: cfRes.synced ? null : row.cf_rule_id,
          cf_sync_error: cfRes.error || null,
        },
        prefer: 'return=representation',
        useServiceRole: true,
      });

      invalidateBlockCache();

      return res.status(200).json({
        ok: patchRes.ok,
        ip: row.ip,
        cf: cfRes,
      });
    }

    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  } catch (err) {
    console.error('api/ip-blocks error:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
