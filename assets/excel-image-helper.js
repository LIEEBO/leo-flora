(function (global) {
  'use strict';

  function detectImageFormat(bytes) {
    if (!bytes || bytes.length < 12) return 'unknown';
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'jpeg';
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
    ) {
      return 'png';
    }
    // WebP: RIFF....WEBP
    if (
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
      return 'webp';
    }
    return 'unknown';
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => reject(new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });
  }

  async function transcodeBlobToJpeg(blob, maxSide, quality) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    let src = null;
    let width = 0;
    let height = 0;
    let cleanup = () => {};

    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(blob);
        src = bmp;
        width = bmp.width;
        height = bmp.height;
        cleanup = () => {
          try { bmp.close(); } catch {}
        };
      } catch {
        src = null;
      }
    }

    if (!src) {
      const objUrl = URL.createObjectURL(blob);
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image decode failed'));
          el.src = objUrl;
        });
        src = img;
        width = img.naturalWidth || img.width;
        height = img.naturalHeight || img.height;
        cleanup = () => URL.revokeObjectURL(objUrl);
      } catch (err) {
        URL.revokeObjectURL(objUrl);
        throw err;
      }
    }

    try {
      if (!width || !height) throw new Error('Empty image dimensions');
      const scale = maxSide && Math.max(width, height) > maxSide
        ? maxSide / Math.max(width, height)
        : 1;
      const outW = Math.max(1, Math.round(width * scale));
      const outH = Math.max(1, Math.round(height * scale));
      canvas.width = outW;
      canvas.height = outH;
      // Fill solid white so transparent WebP/PNG renders cleanly when encoded to JPEG
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(src, 0, 0, outW, outH);

      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (!dataUrl || !dataUrl.startsWith('data:image/jpeg;base64,/9j/')) {
        throw new Error('Canvas JPEG encoding failed');
      }
      return {
        dataUrl,
        base64: dataUrl.split(',')[1],
        extension: 'jpeg',
        width: outW,
        height: outH,
      };
    } finally {
      cleanup();
    }
  }

  /**
   * Fetch an image URL and guarantee a real Excel/WPS-compatible JPEG or PNG payload.
   * WebP (and any other non-JPEG/PNG format) is transcoded client-side via Canvas to genuine JPEG.
   * Returns { base64, extension: 'jpeg' | 'png', dataUrl } or null on failure.
   */
  async function fetchImageForExcel(url, options) {
    if (!url) return null;
    const opts = options || {};
    const maxSide = Number.isFinite(opts.maxSide) ? opts.maxSide : 480;
    const quality = Number.isFinite(opts.quality) ? opts.quality : 0.88;

    try {
      // cache: 'no-store' avoids reusing non-CORS <img> disk cache while still hitting R2 edge CDN
      const res = await fetch(url, { mode: 'cors', cache: 'no-store' });
      if (!res.ok) return null;

      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const detected = detectImageFormat(bytes);
      const headerMime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const safeMime =
        detected === 'webp' ? 'image/webp'
        : detected === 'png' ? 'image/png'
        : detected === 'jpeg' ? 'image/jpeg'
        : (headerMime || 'application/octet-stream');
      const blob = new Blob([bytes], { type: safeMime });

      // WebP / AVIF / unknown MUST be transcoded to real JPEG for Excel & WPS compatibility
      if (detected !== 'jpeg' && detected !== 'png') {
        return await transcodeBlobToJpeg(blob, maxSide, quality);
      }

      // Normalize oversized (>180KB) native JPEG/PNG too so multi-SKU workbooks stay fast & compact
      if (bytes.length > 180 * 1024) {
        try {
          return await transcodeBlobToJpeg(blob, maxSide, quality);
        } catch {
          // Fall through to verified native JPEG/PNG bytes below
        }
      }

      const dataUrl = await blobToDataUrl(blob);
      if (!dataUrl || !dataUrl.includes(',')) return null;
      const base64 = dataUrl.split(',')[1];
      if (detected === 'png' && base64.startsWith('iVBORw0KGgo')) {
        return { dataUrl, base64, extension: 'png' };
      }
      if (detected === 'jpeg' && base64.startsWith('/9j/')) {
        return { dataUrl, base64, extension: 'jpeg' };
      }
      return await transcodeBlobToJpeg(blob, maxSide, quality);
    } catch (err) {
      console.warn('Excel image load/transcode failed:', url, err);
      return null;
    }
  }

  global.LeoFauxExcelImage = {
    detectImageFormat,
    fetchImageForExcel,
  };
})(typeof window !== 'undefined' ? window : globalThis);
