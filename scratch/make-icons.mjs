import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Minimal pure-Node PNG generator producing sharp monochrome SHIELD rounded-square icons
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function renderShieldPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const s = size / 32;
  const bg = [9, 9, 9];
  const accent = [255, 255, 255]; // #ffffff
  const ink = [9, 9, 9]; // #090909

  const shieldPts = [
    [16, 6.8],
    [23.5, 9.6],
    [23.5, 15.4],
    [21.6, 20.6],
    [16, 25.2],
    [10.4, 20.6],
    [8.5, 15.4],
    [8.5, 9.6],
    [16, 6.8],
  ];

  const checkPts = [
    [12.7, 15.8],
    [15.0, 18.1],
    [19.6, 13.4],
  ];

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const gx = x / s;
      const gy = y / s;

      // Rounded rect mask (r=8.5 in 32-space)
      const cx = Math.max(8.5, Math.min(23.5, gx));
      const cy = Math.max(8.5, Math.min(23.5, gy));
      const inTile = Math.hypot(gx - cx, gy - cy) <= 8.5 + (gx >= 1 && gx <= 31 && gy >= 1 && gy <= 31 ? 0 : -99);
      const insideSquare = gx >= 1 && gx <= 31 && gy >= 1 && gy <= 31 && (
        (gx >= 9 && gx <= 23) || (gy >= 9 && gy <= 23) ||
        Math.hypot(gx - 9, gy - 9) <= 8 ||
        Math.hypot(gx - 23, gy - 9) <= 8 ||
        Math.hypot(gx - 9, gy - 23) <= 8 ||
        Math.hypot(gx - 23, gy - 23) <= 8
      );

      let color = bg;
      if (insideSquare || inTile && false) {
        color = accent;
        let minDist = 99;
        for (let i = 0; i < shieldPts.length - 1; i++) {
          minDist = Math.min(minDist, distToSegment(gx, gy, shieldPts[i][0], shieldPts[i][1], shieldPts[i + 1][0], shieldPts[i + 1][1]));
        }
        for (let i = 0; i < checkPts.length - 1; i++) {
          minDist = Math.min(minDist, distToSegment(gx, gy, checkPts[i][0], checkPts[i][1], checkPts[i + 1][0], checkPts[i + 1][1]));
        }
        if (minDist <= 1.15) color = ink;
      }

      const idx = rowStart + 1 + x * 4;
      raw[idx] = color[0];
      raw[idx + 1] = color[1];
      raw[idx + 2] = color[2];
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = 'C:/Users/Tharun Balaji/Downloads/agent/public';
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon-192.png'), renderShieldPng(192));
fs.writeFileSync(path.join(outDir, 'icon-512.png'), renderShieldPng(512));
console.log('Generated icon-192.png and icon-512.png');
