const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

let ATLAS_CACHE = null;
function loadAtlas() {
  if (ATLAS_CACHE) return ATLAS_CACHE;
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'cardGlyphs.json'), 'utf8'));
  const decodeSet = (set) => {
    const out = { size: set.size, glyphs: {} };
    for (const [ch, g] of Object.entries(set.glyphs || {})) {
      out.glyphs[ch] = {
        w: g.w,
        h: g.h,
        adv: g.adv,
        xOff: g.xOff,
        yOff: g.yOff,
        alpha: g.b64 ? zlib.inflateRawSync(Buffer.from(g.b64, 'base64')) : null,
      };
    }
    return out;
  };
  ATLAS_CACHE = { num: decodeSet(raw.num), text: decodeSet(raw.text) };
  return ATLAS_CACHE;
}

/* ---------- CRC32 & PNG encode/decode ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24 || !buf.slice(0, 8).equals(PNG_SIG)) return null;
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let plte = null;
  let trns = null;
  const idats = [];

  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) break;
    const chunk = buf.slice(dataStart, dataEnd);
    pos = dataEnd + 4;

    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8];
      colorType = chunk[9];
      interlace = chunk[12];
    } else if (type === 'PLTE') {
      plte = chunk;
    } else if (type === 'tRNS') {
      trns = chunk;
    } else if (type === 'IDAT') {
      idats.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (!width || !height || bitDepth !== 8 || interlace !== 0) return null;
  const bppMap = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = bppMap[colorType];
  if (!bpp) return null;

  const raw = zlib.inflateSync(Buffer.concat(idats));
  const stride = width * bpp;
  if (raw.length < (stride + 1) * height) return null;

  const recon = Buffer.alloc(width * height * bpp);
  for (let y = 0; y < height; y++) {
    const rowIn = y * (stride + 1);
    const filter = raw[rowIn];
    const rowOut = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[rowIn + 1 + i];
      const a = i >= bpp ? recon[rowOut + i - bpp] : 0;
      const b = y > 0 ? recon[rowOut - stride + i] : 0;
      const c = (y > 0 && i >= bpp) ? recon[rowOut - stride + i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paeth(a, b, c)) & 0xff;
      recon[rowOut + i] = val;
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  if (colorType === 6) {
    recon.copy(rgba);
  } else if (colorType === 2) {
    for (let i = 0, j = 0; i < width * height; i++, j += 3) {
      rgba[i * 4] = recon[j];
      rgba[i * 4 + 1] = recon[j + 1];
      rgba[i * 4 + 2] = recon[j + 2];
      rgba[i * 4 + 3] = 255;
    }
  } else if (colorType === 0) {
    for (let i = 0; i < width * height; i++) {
      const g = recon[i];
      rgba[i * 4] = g;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = g;
      rgba[i * 4 + 3] = 255;
    }
  } else if (colorType === 4) {
    for (let i = 0; i < width * height; i++) {
      const g = recon[i * 2];
      rgba[i * 4] = g;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = g;
      rgba[i * 4 + 3] = recon[i * 2 + 1];
    }
  } else if (colorType === 3 && plte) {
    for (let i = 0; i < width * height; i++) {
      const idx = recon[i];
      rgba[i * 4] = plte[idx * 3] ?? 0;
      rgba[i * 4 + 1] = plte[idx * 3 + 1] ?? 0;
      rgba[i * 4 + 2] = plte[idx * 3 + 2] ?? 0;
      rgba[i * 4 + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }

  return { width, height, rgba };
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bitDepth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowIn = y * stride;
    const rowOut = y * (stride + 1);
    raw[rowOut] = 1; // Sub filter (tez va yaxshi siqiladi)
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? rgba[rowIn + i - 4] : 0;
      raw[rowOut + 1 + i] = (rgba[rowIn + i] - left) & 0xff;
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- Matn o'lchash va anti-aliased rasmga chizish ---------- */
function foldChar(ch, set) {
  if (set.glyphs[ch]) return ch;
  const norm = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (set.glyphs[norm]) return norm;
  return set.glyphs['?'] ? '?' : ' ';
}

function measureText(str, set, scale) {
  let w = 0;
  for (const rawCh of String(str || '')) {
    const ch = foldChar(rawCh, set);
    const g = set.glyphs[ch];
    if (g) w += g.adv * scale;
  }
  return w;
}

function blendPixel(rgba, imgW, imgH, x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= imgW || y >= imgH || alpha <= 0) return;
  const idx = (y * imgW + x) * 4;
  const sa = alpha / 255;
  const da = rgba[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  rgba[idx] = Math.round((r * sa + rgba[idx] * da * (1 - sa)) / outA);
  rgba[idx + 1] = Math.round((g * sa + rgba[idx + 1] * da * (1 - sa)) / outA);
  rgba[idx + 2] = Math.round((b * sa + rgba[idx + 2] * da * (1 - sa)) / outA);
  rgba[idx + 3] = Math.round(outA * 255);
}

function sampleAlphaBilinear(g, sx, sy) {
  if (!g.alpha || g.w <= 0 || g.h <= 0) return 0;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const fx = sx - x0;
  const fy = sy - y0;
  const at = (x, y) => (x >= 0 && y >= 0 && x < g.w && y < g.h ? g.alpha[y * g.w + x] : 0);
  const v00 = at(x0, y0);
  const v10 = at(x1, y0);
  const v01 = at(x0, y1);
  const v11 = at(x1, y1);
  return v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy;
}

function drawGlyphPass(rgba, imgW, imgH, str, set, scale, startX, startY, color, opacity = 1) {
  let penX = startX;
  for (const rawCh of String(str || '')) {
    const ch = foldChar(rawCh, set);
    const g = set.glyphs[ch];
    if (!g) continue;
    if (g.alpha && g.w > 0 && g.h > 0) {
      const dx0 = Math.floor(penX + g.xOff * scale) - 1;
      const dy0 = Math.floor(startY + g.yOff * scale) - 1;
      const dw = Math.ceil(g.w * scale) + 2;
      const dh = Math.ceil(g.h * scale) + 2;
      for (let py = 0; py < dh; py++) {
        const sy = (dy0 + py - (startY + g.yOff * scale)) / scale;
        if (sy < -0.5 || sy > g.h - 0.5) continue;
        for (let px = 0; px < dw; px++) {
          const sx = (dx0 + px - (penX + g.xOff * scale)) / scale;
          if (sx < -0.5 || sx > g.w - 0.5) continue;
          const a = sampleAlphaBilinear(g, sx, sy) * opacity;
          if (a > 1) blendPixel(rgba, imgW, imgH, dx0 + px, dy0 + py, color[0], color[1], color[2], a);
        }
      }
    }
    penX += g.adv * scale;
  }
}

function drawTextWithShadow(rgba, imgW, imgH, str, set, scale, x, y, shadowRadius = 1.6) {
  const shadows = [
    [-shadowRadius, shadowRadius * 0.5, 0.36],
    [shadowRadius, shadowRadius * 0.5, 0.36],
    [0, shadowRadius * 1.1, 0.55],
    [shadowRadius * 0.7, shadowRadius * 1.1, 0.45],
    [-shadowRadius * 0.7, -shadowRadius * 0.4, 0.25],
    [shadowRadius * 0.7, -shadowRadius * 0.4, 0.25],
  ];
  for (const [ox, oy, op] of shadows) {
    drawGlyphPass(rgba, imgW, imgH, str, set, scale, x + ox, y + oy, [0, 0, 0], op);
  }
  drawGlyphPass(rgba, imgW, imgH, str, set, scale, x, y, [255, 255, 255], 1);
}

/**
 * Rasmda faqat 3 ta elementni chizadi:
 *  1) Reyting (chap yuqorida)
 *  2) Pozitsiya (reyting ostida)
 *  3) Ism (pastki qism o'rtasida)
 */
function applyCardOverlay(pngBuffer, { rating, position, name }) {
  const decoded = decodePng(pngBuffer);
  if (!decoded) return pngBuffer;

  const atlas = loadAtlas();
  const { width: W, height: H, rgba } = decoded;

  const ratingStr = String(Math.round(Number(rating) || 80));
  const posStr = String(position || '').trim().toUpperCase();
  const nameStr = String(name || '').trim();

  // 1. Reyting (chap yuqorida: ~7.5% chapdan, ~4.5% yuqoridan)
  const ratingScale = (H * 0.145) / atlas.num.size;
  const ratingW = measureText(ratingStr, atlas.num, ratingScale);
  const ratingX = Math.round(W * 0.082);
  const ratingY = Math.round(H * 0.042);
  drawTextWithShadow(rgba, W, H, ratingStr, atlas.num, ratingScale, ratingX, ratingY, Math.max(1.2, W * 0.007));

  // 2. Pozitsiya (reyting tagida, reyting markaziga tekislangan)
  if (posStr) {
    let posScale = (H * 0.068) / atlas.text.size;
    let posW = measureText(posStr, atlas.text, posScale);
    const maxPosW = Math.max(ratingW * 1.15, W * 0.22);
    if (posW > maxPosW) {
      posScale *= maxPosW / posW;
      posW = maxPosW;
    }
    const posX = Math.round(ratingX + (ratingW - posW) / 2);
    const posY = Math.round(H * 0.188);
    drawTextWithShadow(rgba, W, H, posStr, atlas.text, posScale, posX, posY, Math.max(1.0, W * 0.0055));
  }

  // 3. Ism (pastda o'rtada, ~76.5% balandlikda)
  if (nameStr) {
    let nameScale = (H * 0.064) / atlas.text.size;
    let nameW = measureText(nameStr, atlas.text, nameScale);
    const maxNameW = W * 0.84;
    if (nameW > maxNameW) {
      nameScale *= maxNameW / nameW;
      nameW = maxNameW;
    }
    const nameX = Math.round((W - nameW) / 2);
    const nameY = Math.round(H * 0.765);
    drawTextWithShadow(rgba, W, H, nameStr, atlas.text, nameScale, nameX, nameY, Math.max(1.2, W * 0.006));
  }

  return encodePng(W, H, rgba);
}

module.exports = {
  applyCardOverlay,
  decodePng,
  encodePng,
};
