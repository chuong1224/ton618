/* sprites.js — texture + sprite helpers (thuần, không đụng state ngoài cache riêng) */
import * as THREE from 'three';
import { hue } from './look.js';
import { labelCache } from './label-cache.js';

export function memoCanvasTexture(cache, key, w, h, draw) {
  // Boilerplate chung của glow/ring/streak: cache theo màu → canvas → CanvasTexture
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), c);
  const tex = new THREE.CanvasTexture(c);
  cache.set(key, tex); return tex;
}
/* Vật phát sáng phải vượt 1 thì mới toả quầng (ngưỡng bloom 0.85). Quầng của note tự đặt lại màu ở applyNodeState. */
export const HOT = 2.1;
export function glowSprite(tex, opts) {
  // Sprite additive dùng chung cho mọi hiệu ứng (glow node/comet/spark/warp/burst/swirl)
  const m = new THREE.SpriteMaterial(Object.assign(
    { map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }, opts || {}));
  m.color.setScalar(HOT);
  return new THREE.Sprite(m);
}
const glowTexCache = new Map();
export function glowTexture(color) {
  return memoCanvasTexture(glowTexCache, color, 256, 256, ctx => {
    const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
    g.addColorStop(0, color + 'cc'); g.addColorStop(0.3, color + '55');
    g.addColorStop(0.65, color + '11'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  });
}
/* Chữ trong không gian. Không toả sáng: chữ sáng mà gặp bloom là nhoè. Viền tối mỏng để chữ nằm trên đường nối
   vẫn đọc được. `caps` = tên đảo: chữ HOA giãn, phông kỹ thuật --caps. Chỉ dùng cho chữ hoa: Bahnschrift của
   Windows thiếu đúng một chữ thường tiếng Việt là "ỷ". */
const FONT = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
const FONT_CAPS = hue('caps');
function drawText(text, color, big, caps) {
  const fs = 56, pad = 18, c = document.createElement('canvas'), ctx = c.getContext('2d');
  const style = () => {
    ctx.font = `${caps ? 600 : big ? 600 : 500} ${fs}px ${caps ? FONT_CAPS : FONT}`;
    if (caps) ctx.letterSpacing = '7px';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  };
  if (caps) text = text.toLocaleUpperCase('vi');
  style();
  c.width = Math.ceil(ctx.measureText(text).width) + pad * 2; c.height = fs + pad * 1.9;
  style();
  ctx.lineWidth = 9; ctx.strokeStyle = `rgba(${hue('ink')},.78)`;
  ctx.strokeText(text, c.width / 2, c.height / 2 + 2);
  ctx.fillStyle = color; ctx.fillText(text, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}
const labels = labelCache();
export const sweepLabels = live => labels.sweep(live);
export function textSprite(text, color, big, caps) {
  // Tên đảo thì islands.js tự huỷ; tên note và tag giữ lại để dựng lại node không phải nạp lại ảnh (W727)
  const tex = caps ? drawText(text, color, big, caps) : labels.take(text, color + (big ? '|big' : ''), () => drawText(text, color, big));
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>',
    'diffuseColor *= texture2D(map, vMapUv, -0.8);'); };          // nghiêng về mức ảnh nét hơn khi thu nhỏ
  mat.customProgramCacheKey = () => 'ton618-text';
  const sp = new THREE.Sprite(mat), h = big ? 5.6 : 4.2;
  sp.scale.set(h * tex.image.width / tex.image.height, h, 1);
  sp.renderOrder = 15;                                            // chữ nằm trên đường nối
  return sp;
}
/* Quầng của ngôi sao: sáng gắt ở lõi, tắt chậm ra ngoài, thêm hai tia mảnh. Màu trắng để nhuộm bằng material.color. */
export function coronaTexture() {
  return memoCanvasTexture(glowTexCache, 'corona', 256, 256, ctx => {
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [t, a] of [[0, 1], [0.16, 0.62], [0.3, 0.27], [0.5, 0.1], [0.75, 0.028], [1, 0]]) g.addColorStop(t, `rgba(255,255,255,${a})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
    ctx.globalCompositeOperation = 'lighter';
    for (const r of [0, Math.PI / 2]) {
      ctx.save(); ctx.translate(128, 128); ctx.rotate(r); ctx.scale(1, 0.018);
      const s = ctx.createRadialGradient(0, 0, 0, 0, 0, 126);
      s.addColorStop(0, 'rgba(255,255,255,.5)'); s.addColorStop(0.5, 'rgba(255,255,255,.14)'); s.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = s; ctx.beginPath(); ctx.arc(0, 0, 126, 0, 7); ctx.fill(); ctx.restore();
    }
  });
}
const ringTexCache = new Map();
export function ringTexture(color) {
  return memoCanvasTexture(ringTexCache, color, 256, 256, ctx => {
    ctx.strokeStyle = color; ctx.lineWidth = 14;
    ctx.shadowColor = color; ctx.shadowBlur = 30;
    ctx.beginPath(); ctx.arc(128, 128, 94, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 4; ctx.strokeStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(128, 128, 94, 0, Math.PI * 2); ctx.stroke();
  });
}
/* ---------- tia sao xuyên không (star streak) ----------
   Star Wars lightspeed: tia sáng bị kéo dài thành vệt theo hướng bay, loé lên rồi tắt nhanh. */
const streakTexCache = new Map();
export function streakTexture(color) {
  return memoCanvasTexture(streakTexCache, color, 256, 32, ctx => {
    const g = ctx.createLinearGradient(0, 0, 256, 0);       // sáng ở giữa, tắt dần 2 đầu — vệt sáng
    g.addColorStop(0.0, 'rgba(0,0,0,0)'); g.addColorStop(0.42, color + '88');
    g.addColorStop(0.5, '#ffffff');       g.addColorStop(0.58, color + '88');
    g.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 32);
    const vg = ctx.createLinearGradient(0, 0, 0, 32);       // bóp dọc cho thành vệt mảnh
    vg.addColorStop(0, 'rgba(0,0,0,1)'); vg.addColorStop(0.5, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = vg; ctx.fillRect(0, 0, 256, 32);
  });
}
