/* orbits.js — 🪐: note bay quanh mục lục của nó như hành tinh quanh mặt trời. Quỹ đạo do cluster-layout.js chia sẵn (note
   không bao giờ chạm nhau), ở đây lo thời gian: đưa chỗ đứng của note đi trên quỹ đạo và giữ note đang xem ở giữa màn hình. Quỹ đạo
   hiện ra bằng vành bụi ở dust.js, không vẽ đường tròn: 50 đường tròn làm cả bản đồ rối. Mỗi hệ có đồng hồ
   riêng: rê chuột vào note hay mở note ra đọc thì hệ của note đó dừng lại, các hệ khác vẫn bay. Note đã ghim tay thì đứng yên. */
import { S, $, byId, idOf } from './state.js';
import { bend } from './cluster-layout.js';
import { dustRefresh, paintDust, dustOff } from './dust.js';
import { pull, stepPull, fallRefresh, paintFall, fallOff } from './pull.js';

const HOLD_MS = 3000;                   // chuột nằm im lâu hơn thế này thì hệ bay tiếp: không để cả hệ đứng hình vì con trỏ bỏ quên
const LOOK_MS = 8000;                   // camera vừa bay tới một note mà không mở khung đọc: hệ của nó dừng chừng này rồi bay tiếp
const TAU = 2 * Math.PI;
const clocks = new Map();               // khoá của hệ → { t, rate }: vault đổi, bố cục tính lại thì note vẫn ở đúng chỗ đang bay
let last = 0, moved = -1e9;
let rider = null, rodeAt = 0;           // id note mà camera đang đi cùng

const angle = (f, ring) => ring.phase + ring.speed * f.clock.t;

/* Gọi ngay sau khi tính bố cục, trước khi giao chỗ đứng cho vật lý. */
export function orbitsRefresh() {
  fallRefresh();                        // trước hết: nó đọc công tắc lực hút
  for (const f of S.islands.flowers) {
    if (!clocks.has(f.key)) clocks.set(f.key, { t: 0, rate: 1 });
    f.clock = clocks.get(f.key);
    eachSeat(f, (n, t, x, z) => { t.x = x; t.z = z; });
  }
  moons = null;
  dustRefresh();
}
export const orbitsOff = () => { dustOff(); fallOff(); };
function eachSeat(f, see) {              // gọi see(note, chỗ đứng đang ghi, x, z của chỗ đứng lúc này)
  for (const ring of f.rings) {
    const a0 = angle(f, ring), step = TAU / ring.notes.length;
    ring.notes.forEach((n, i) => { const [x, z] = bend(f, ring, a0 + i * step, pull.force); see(n, S.islands.targets.get(n), x, z); });
  }
}

/* File đính kèm đang bật là mặt trăng của note: đi theo note và quay quanh nó. */
let moons = null, owner = null;         // note → [file] và file → note
function findMoons() {
  moons = new Map(); owner = new Map();
  for (const l of S.data.links) {       // link vừa nạp có thể còn là id chuỗi
    const s = byId.get(idOf(l.source)), t = byId.get(idOf(l.target)), [n, file] = t.kind === 'file' ? [s, t] : [t, s];
    if (file.kind !== 'file' || n.kind !== 'note' || owner.has(file)) continue;
    owner.set(file, n);
    if (!moons.has(n)) moons.set(n, []);
    moons.get(n).push(file);
  }
}
const systemOf = n => S.islands.flowerOf.get(n && n.kind === 'file' ? owner.get(n) : n);

const move = (n, x, z) => {
  n.x = x; n.z = z;
  if (n.__threeObj) { n.__threeObj.position.x = x; n.__threeObj.position.z = z; }   // vật lý đã nguội thì thư viện không dời hình hộ nữa
};
export function updateOrbits(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;                        // tab vừa ẩn xong mở lại thì không nhảy cóc
  if (!S.islands) return;
  if (!moons) findMoons();
  const over = now - moved < HOLD_MS ? systemOf(S.hoverNode) : null, read = reading(now), changing = stepPull(dt), home = dt * 0.8;
  for (const f of S.islands.flowers) {
    const c = f.clock;
    c.rate += ((S.orbitOn && f !== over && f !== read ? 1 : 0) - c.rate) * Math.min(1, dt * 5);
    f.near = (f.near || 0) + ((f === over || f === read ? 1 : 0) - (f.near || 0)) * Math.min(1, dt * 5);           // hệ đang được chú ý: vành bụi sáng hơn
    if (c.rate < 0.001 && !changing) continue;
    c.t += dt * c.rate;
    const m = dt * c.rate * 0.35, cm = Math.cos(m), sm = Math.sin(m);
    // Note đi cùng chỗ đứng của nó; vật lý có đẩy lệch thì trôi dần về, vì chỗ hẹp nhất giữa hai note chỉ vài đơn vị
    eachSeat(f, (n, t, x, z) => {
      const dx = x - t.x, dz = z - t.z; t.x = x; t.z = z;
      if (n.x === undefined || n.fx != null) return;
      const ox = n.x, oz = n.z;
      move(n, ox + dx + (x - ox - dx) * home, oz + dz + (z - oz - dz) * home);
      if (n.__core) n.__core.rotation.y += m * 0.7;                                 // note tự quay quanh trục
      for (const k of moons.get(n) || []) {
        if (k.x === undefined || k.fx != null) continue;
        const kx = k.x - ox, kz = k.z - oz;
        move(k, n.x + kx * cm - kz * sm, n.z + kx * sm + kz * cm);
      }
    });
  }
  follow(dt);
  paintDust(); paintFall(now);
}

/* ---------- camera đi cùng note đang xem ----------
   Bay tới một note rồi thì note vẫn đang bay: dời camera và điểm ngắm theo nó, không thì vài chục giây sau note trôi khỏi màn. */
export const ride = n => { rider = n && n.id; rodeAt = performance.now(); };
function reading(now) {                 // hệ của note đang xem; xem chính mục lục thì các note quanh nó cứ bay
  const n = rider && byId.get(rider), f = n && systemOf(n);
  return f && f.sun !== n && (now - rodeAt < LOOK_MS || $('reader').classList.contains('show')) ? f : null;
}
/* Tính theo thời gian, không theo khung: máy vẽ chậm thì mỗi khung kéo nhiều hơn, camera không tụt lại (60 khung/giây: 16% mỗi khung). */
function follow(dt) {
  const n = rider && byId.get(rider);
  if (!n || n.x === undefined) return;
  const t = S.Graph.controls().target, p = S.Graph.camera().position, part = 1 - Math.pow(0.84, dt * 60);
  for (const k of ['x', 'y', 'z']) { const d = (n[k] - t[k]) * part; t[k] += d; p[k] += d; }
}
export function initOrbits() {
  const g = $('graph'), quiet = { passive: true };
  g.addEventListener('pointermove', () => { moved = performance.now(); }, quiet);
  // Tự kéo khung hình đi chỗ khác (chuột phải, phím phụ + chuột trái, hai ngón tay) thì thôi bám
  g.addEventListener('pointerdown', e => { if (e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey || !e.isPrimary) ride(null); }, quiet);
}
