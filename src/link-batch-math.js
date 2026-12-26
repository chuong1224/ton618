/* link-batch-math.js — W05: phép tính thuần cho lớp vẽ gộp đường nối + hạt.
   Không chạm DOM/Three để test được bằng Node. link-batch.js đổ kết quả vào GPU. */

export const PARTICLES_PER_LINK = 2;
/* Số vòng một hạt đi hết đường nối trong 1 giây. Thư viện cũ cộng 0.0038 mỗi KHUNG HÌNH nên máy
   càng giật hạt càng chậm; đổi sang theo giây, lấy đúng tốc độ ở 60 khung/giây. */
export const PARTICLE_SPEED = 0.0038 * 60;

/* 'rgba(r,g,b,a)' | '#rrggbb' -> { rgb: 'rgb(r,g,b)' | '#rrggbb', a } */
export function splitAlpha(css) {
  const m = /^rgba\(\s*([^,]+),([^,]+),([^,]+),([^)]+)\)$/.exec(css);
  return m ? { rgb: `rgb(${m[1].trim()},${m[2].trim()},${m[3].trim()})`, a: +m[4] } : { rgb: css, a: 1 };
}

/* Link chỉ vẽ được khi thư viện đã thay id chuỗi bằng object node và node đã có toạ độ. */
const placed = n => typeof n === 'object' && n !== null && n.x !== undefined;
export const linkReady = l => placed(l.source) && placed(l.target);

/* Danh sách cần vẽ. `st` = các hàm hỏi trạng thái của graph.js. Trả null khi dữ liệu vừa đổi mà
   thư viện chưa nối xong — bên gọi giữ hình cũ rồi hỏi lại ở khung sau. */
export function plan(links, st) {
  if (!links.every(linkReady)) return null;
  const lines = links.filter(st.shown).map(l => ({ link: l, width: st.width(l), ...splitAlpha(st.color(l)) }));
  const dots = [];
  lines.forEach(({ link }) => {
    if (!st.flowing(link)) return;
    const look = st.particle(link);
    for (let k = 0; k < PARTICLES_PER_LINK; k++) dots.push({ link, offset: k / PARTICLES_PER_LINK, ...look });
  });
  return { lines, dots };
}

/* Hạt bắn một lượt khi agent chạm node: đi từ nguồn tới đích rồi mất. */
export const hopProgress = (hop, nowMs) => (nowMs - hop.t0) / 1000 * PARTICLE_SPEED;
export const liveHops = (hops, nowMs) => hops.filter(h => hopProgress(h, nowMs) < 1);

/* Ghi [đầu, cuối] của từng đường nối; true = có đường đổi chỗ (cần gửi lại GPU). */
export function writeEnds(lines, from, to) {
  let moved = false;
  lines.forEach(({ link: { source: s, target: t } }, i) => {
    const k = i * 3;
    // Math.fround: mảng GPU là số 32-bit, so thẳng với số 64-bit thì lúc nào cũng "khác"
    if (from[k] !== Math.fround(s.x) || from[k + 1] !== Math.fround(s.y) || from[k + 2] !== Math.fround(s.z) ||
        to[k] !== Math.fround(t.x) || to[k + 1] !== Math.fround(t.y) || to[k + 2] !== Math.fround(t.z)) {
      from[k] = s.x; from[k + 1] = s.y; from[k + 2] = s.z;
      to[k] = t.x; to[k + 1] = t.y; to[k + 2] = t.z;
      moved = true;
    }
  });
  return moved;
}

export function writeDot(out, i, link, u) {
  const { source: s, target: t } = link, k = i * 3;
  out[k] = s.x + (t.x - s.x) * u;
  out[k + 1] = s.y + (t.y - s.y) * u;
  out[k + 2] = s.z + (t.z - s.z) * u;
}
