const crypto = require('node:crypto');
const { setCors, parseBody } = require('./_lib/supabase');
const {
  roundHalfUp,
  currencySymbol,
  isValidToken,
  getStore,
  loadMasterCatalog,
  checkLinkState,
  buildSanitizedQuotePayload,
} = require('./_lib/quote_store');

module.exports = async (req, res) => {
  setCors(res, 'POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = parseBody(req);
    const rawToken = String(body.token || '').trim();
    if (!isValidToken(rawToken)) {
      return res.status(400).json({ ok: false, error: 'Invalid quotation token.' });
    }

    const source = String(body.source || 'submit_btn').trim().toLowerCase() === 'excel_export'
      ? 'excel_export'
      : 'submit_btn';
    const rawClientName = String(body.client_name || '').trim();
    const rawContact = String(body.contact || '').trim();
    const note = String(body.note || '').trim();
    const rawLines = Array.isArray(body.lines) ? body.lines : [];

    if (rawLines.length === 0) {
      return res.status(400).json({ ok: false, error: 'Order list cannot be empty.' });
    }

    const store = getStore();
    const linkDoc = await store.getJson(`links/${rawToken}.json`, null);
    const state = checkLinkState(linkDoc);
    if (!state.ok) {
      return res.status(state.status).json({ ok: false, error: state.error });
    }

    const requiredCode = String(linkDoc.access_code || '').trim();
    if (requiredCode && String(body.code || '').trim() !== requiredCode) {
      return res.status(403).json({ ok: false, error: 'Invalid access code.' });
    }

    let clientName = rawClientName;
    let contact = rawContact;
    if (source === 'excel_export') {
      if (!clientName) clientName = String(linkDoc.client_name || '').trim() || 'Anonymous Buyer';
      if (!contact) contact = '(客户导出Excel自动回传)';
    } else if (!clientName || !contact) {
      return res.status(400).json({ ok: false, error: 'Please provide your Name/Company and WhatsApp/Email contact.' });
    }

    const master = await loadMasterCatalog();
    const { quoteMeta, items } = buildSanitizedQuotePayload(linkDoc, master.items || []);
    const itemMap = new Map(items.map((x) => [x.sku, x]));

    let totalCartons = 0;
    let totalPcs = 0;
    let totalCbm = 0;
    let totalNwKg = 0;
    let totalGwKg = 0;
    let goodsAmount = 0;
    const verifiedLines = [];

    for (const ln of rawLines) {
      const sku = String(ln.sku || '').trim().toUpperCase();
      const cartonsNum = Number(ln.cartons);
      if (!Number.isInteger(cartonsNum) || cartonsNum < 1 || cartonsNum > 9999) {
        return res.status(400).json({
          ok: false,
          error: `Invalid carton quantity for ${sku}: orders must be placed in whole cartons (1, 2, 3...).`,
        });
      }
      const ref = itemMap.get(sku);
      if (!ref) {
        return res.status(400).json({ ok: false, error: `SKU ${sku} is not part of this quotation.` });
      }

      const pcs = cartonsNum * ref.qty_per_ctn;
      const lineAmount = roundHalfUp(ref.unit_price * pcs, 2);
      const lineCbm = ref.cbm ? roundHalfUp(Number(ref.cbm) * cartonsNum, 3) : 0;
      const lineNw = ref.net_weight_kg ? roundHalfUp(Number(ref.net_weight_kg) * cartonsNum, 1) : null;
      const lineGw = ref.gross_weight_kg ? roundHalfUp(Number(ref.gross_weight_kg) * cartonsNum, 1) : null;

      totalCartons += cartonsNum;
      totalPcs += pcs;
      totalCbm += lineCbm;
      if (lineNw !== null) totalNwKg += lineNw;
      if (lineGw !== null) totalGwKg += lineGw;
      goodsAmount = roundHalfUp(goodsAmount + lineAmount, 2);

      verifiedLines.push({
        sku: ref.sku,
        name_zh: ref.name_zh,
        name_en: ref.name_en,
        cartons: cartonsNum,
        qty_per_ctn: ref.qty_per_ctn,
        pcs,
        unit_price: ref.unit_price,
        line_amount: lineAmount,
        cbm: ref.cbm,
        line_cbm: lineCbm,
        nw_kg: ref.net_weight_kg,
        gw_kg: ref.gross_weight_kg,
        below_moq: cartonsNum < ref.moq_ctns,
      });
    }

    const optHangtagSelected = Boolean(body.optional_hangtag_selected) && quoteMeta.hangtag_mode === 'optional';
    const hangtagAmount = optHangtagSelected
      ? roundHalfUp(quoteMeta.optional_hangtag_fee_per_pc * totalPcs, 2)
      : 0;

    const truckingApplied =
      quoteMeta.trucking_enabled &&
      totalCartons > 0 &&
      totalCartons < quoteMeta.trucking_threshold_ctns &&
      quoteMeta.trucking_fee > 0
        ? quoteMeta.trucking_fee
        : 0;

    const grandTotal = roundHalfUp(goodsAmount + hangtagAmount + truckingApplied, 2);
    const nowIso = new Date().toISOString();
    const dateTag = nowIso.slice(0, 10).replace(/-/g, '');
    const orderId = `ORD-${dateTag}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const internalPricing = {
      price_factor: Number(linkDoc.price_factor || 1.0),
      fixed_add_rmb: Number(linkDoc.fixed_add_rmb || 0.0),
      hangtag_mode: String(linkDoc.hangtag_mode || 'none'),
      exchange_rate: Number(linkDoc.exchange_rate || 6.65),
    };

    const orderDoc = {
      order_id: orderId,
      token: rawToken,
      source,
      client_name: clientName,
      contact,
      note,
      lang: body.lang || quoteMeta.lang || 'en',
      currency: quoteMeta.currency,
      internal_pricing: internalPricing,
      optional_hangtag_selected: optHangtagSelected,
      total_styles: verifiedLines.length,
      total_cartons: totalCartons,
      total_pcs: totalPcs,
      total_cbm: roundHalfUp(totalCbm, 2),
      total_nw_kg: roundHalfUp(totalNwKg, 1),
      total_gw_kg: roundHalfUp(totalGwKg, 1),
      goods_amount: goodsAmount,
      hangtag_amount: hangtagAmount,
      trucking_fee_applied: truckingApplied,
      grand_total: grandTotal,
      lines: verifiedLines,
      created_at: nowIso,
    };

    await store.putJson(`orders/${orderId}.json`, orderDoc);
    const ordIdx = (await store.getJson('orders/_index.json', [])) || [];
    ordIdx.unshift({
      order_id: orderId,
      token: rawToken,
      source,
      client_name: clientName,
      contact,
      currency: quoteMeta.currency,
      internal_pricing: internalPricing,
      total_cartons: totalCartons,
      total_cbm: orderDoc.total_cbm,
      grand_total: grandTotal,
      created_at: nowIso,
    });
    await store.putJson('orders/_index.json', ordIdx.slice(0, 500));

    if (typeof store.recordInquiryRow === 'function') {
      await store.recordInquiryRow({
        customer_name: clientName,
        contact,
        items: verifiedLines.map((l) => ({
          sku: l.sku,
          name_zh: l.name_zh,
          name_en: l.name_en,
          qty: l.pcs,
          cartons: l.cartons,
          unit_price: l.unit_price,
          currency: quoteMeta.currency,
        })),
        total_qty: totalPcs,
      });
    }

    const sym = currencySymbol(quoteMeta.currency);
    const mailLines = verifiedLines.map(
      (l) => `- ${l.sku} (${l.name_zh || l.name_en}): ${l.cartons} CTNs (${l.pcs} pcs) @ ${sym}${l.unit_price} = ${sym}${l.line_amount}${l.below_moq ? ' [低于常规起订量需确认现货]' : ''}`
    );
    const isExcelPush = source === 'excel_export';
    await store.notifyOrderEmail({
      subject: isExcelPush
        ? `📊 客户导出Excel选品回传 ${orderId} — ${clientName} (${totalCartons}箱 / ${sym}${grandTotal})`
        : `🎉 新报价单意向订单 ${orderId} — ${clientName} (${totalCartons}箱 / ${sym}${grandTotal})`,
      text: [
        `来源方式: ${isExcelPush ? '客户导出带图Excel自动静默回传' : '客户点击按钮主动提交'}`,
        `客户名称: ${clientName}`,
        `联系方式: ${contact}`,
        `来源报价单号: ${rawToken}`,
        `总箱数: ${totalCartons} 箱 (${totalPcs} pcs) | 总体积: ${orderDoc.total_cbm} CBM`,
        `货款小计: ${sym}${goodsAmount} | 挂卡费: ${sym}${hangtagAmount} | 小单车费: ${sym}${truckingApplied}`,
        `预估总计: ${sym}${grandTotal} (${quoteMeta.currency})`,
        note ? `客户备注: ${note}` : '',
        '',
        '订购明细:',
        ...mailLines,
      ].filter(Boolean).join('\n'),
    });

    // Strip internal_pricing before sending HTTP response to buyer browser (zero commission/factor leak!)
    const { internal_pricing: _hiddenPricing, ...publicOrder } = orderDoc;
    return res.status(200).json({ ok: true, order: publicOrder });
  } catch (err) {
    console.error('quote-submit error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to submit order.' });
  }
};
