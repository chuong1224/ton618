/* ui.js — dải 4 nút + bảng điều khiển: chip/lọc, section gập/mở + persist, demo hiệu ứng,
   refreshData khi vault đổi. (Card thông tin cũ đã thay bằng reader.js — giai đoạn 1.) */
import { S, byId, adjacency, tagOn, tagOff, extOn, $, esc, GROUP_ORDER, groupName,
         vaultStoreGet, vaultStoreSet, vaultStoreRemove } from './state.js';
import { tr } from './i18n.js';
import { applyFilters, dropOldLabels, refreshAllNodes, refreshLinkStyles, updateStats, applyNodeState, physics, pauseRotate, setNeon, linkAux, applyFolder, fitAll } from './graph.js';
import { folderCounts, ROOT_FOLDER } from './folder-filter.js';
import { pulses, agentFlow, endAgentFlow } from './effects.js';
import { pollChains, addFeedEvent } from './activity.js';
import { pollHeat, setHeatScope } from './heat.js';
import { pollInsight } from './insight.js';
import { pollIntegrity } from './integrity.js';
import { pollWorkCount } from './work.js';
import { buildTree } from './finder.js';

const EXT_ON_STORAGE_KEY = 'kbgraph3d.extOn.v1';
const TAG_OFF_STORAGE_KEY = 'kbgraph3d.tagOff.v1';      // 🏷 tag ĐÃ TẮT (lưu phía tắt — xem ghi chú dưới)
const GROUP_STORAGE_KEY = 'kbgraph3d.group.v1';         // nhóm màu đang spotlight (legend)
const FOLDER_STORAGE_KEY = 'kbgraph3d.folder.v1';       // W03: thư mục đang lọc

export function saveExtOnToStorage() {
  try { vaultStoreSet(EXT_ON_STORAGE_KEY, JSON.stringify([...extOn])); } catch (e) {}
}

export function restoreExtOnFromStorage() {
  try {
    const raw = vaultStoreGet(EXT_ON_STORAGE_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return;
    const known = new Set(S.all.nodes.filter(n => n.kind === 'file').map(n => n.ext));
    extOn.clear();
    arr.forEach(ext => { if (typeof ext === 'string' && known.has(ext)) extOn.add(ext); });
  } catch (e) {}
}

/* ---------- 🏷 tag hiển thị: nhớ lựa chọn qua phiên ----------
   Mặc định tag là HIỆN HẾT (ngược với đuôi file), nên KHÔNG lưu tagOn mà lưu phía
   TẮT (`tagOff`): tag mới sinh trong vault vẫn hiện như cũ, tag user đã tắt thì ở yên
   trạng thái tắt. Không prune theo node hiện có — tag biến mất tạm (đang sửa note)
   quay lại vẫn giữ đúng trạng thái. Từ W180, key thật có suffix vault id qua
   `vaultStore*()` để hai vault cùng có tag trùng tên không dùng chung filter. */
export function saveTagOffToStorage() {
  try { vaultStoreSet(TAG_OFF_STORAGE_KEY, JSON.stringify([...tagOff])); } catch (e) {}
}
export function restoreTagOffFromStorage() {
  try {
    const raw = vaultStoreGet(TAG_OFF_STORAGE_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return;
    tagOff.clear();
    arr.forEach(id => { if (typeof id === 'string') { tagOff.add(id); tagOn.delete(id); } });
  } catch (e) {}
}
function setTagOn(id, on) {
  if (on) { tagOn.add(id); tagOff.delete(id); } else { tagOn.delete(id); tagOff.add(id); }
}

/* Lọc nhóm màu (legend) cũng nhớ — validate ngay lúc restore để không dim cả graph
   vì một nhóm đã biến mất khỏi vault (buildUI chỉ dọn cờ, không vẽ lại node). */
function saveGroupToStorage() {
  try {
    if (S.selectedGroup) vaultStoreSet(GROUP_STORAGE_KEY, S.selectedGroup);
    else vaultStoreRemove(GROUP_STORAGE_KEY);
  } catch (e) {}
}
export function restoreGroupFromStorage() {
  try {
    const g = vaultStoreGet(GROUP_STORAGE_KEY);
    if (g && S.all.nodes.some(n => n.kind === 'note' && n.group === g)) S.selectedGroup = g;
  } catch (e) {}
}

/* W03: thư mục đang lọc cũng nhớ, cùng luật với nhóm màu (thư mục đã mất thì bỏ lọc). */
function saveFolderToStorage() {
  try {
    if (S.selectedFolder) vaultStoreSet(FOLDER_STORAGE_KEY, S.selectedFolder);
    else vaultStoreRemove(FOLDER_STORAGE_KEY);
  } catch (e) {}
}
export function restoreFolderFromStorage() {
  try {
    const f = vaultStoreGet(FOLDER_STORAGE_KEY);
    if (f && folderCounts(S.all.nodes).some(([name]) => name === f)) S.selectedFolder = f;
  } catch (e) {}
}

/* Công tắc đổi hẳn bộ mặt bản đồ thì nhớ qua phiên, chỉ lưu khi khác mặc định (khai ở state.js). Máy đặt "giảm chuyển
   động" thì note đứng yên, nhưng không ghi vào bộ nhớ: bỏ cài đặt đó là note bay lại. */
const SWITCHES = { 'sw-orbit': 'orbitOn', 'sw-hole': 'holeOn', 'sw-pull': 'pullOn', 'sw-particles': 'particlesOn' };
const usual = { ...S };
const switchKey = id => `kbgraph3d.${id}.v1`;
function keepSwitch(id, on) {
  const key = SWITCHES[id]; S[key] = on;
  try { if (on === usual[key]) localStorage.removeItem(switchKey(id)); else localStorage.setItem(switchKey(id), on ? 'on' : 'off'); } catch (e) {}
}
export function restoreSwitches() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) S.orbitOn = false;
  for (const [id, key] of Object.entries(SWITCHES)) {
    try { const kept = localStorage.getItem(switchKey(id)); if (kept) S[key] = kept === 'on'; } catch (e) {}
    $(id).classList.toggle('on', S[key]);
  }
}

/* ---------- W701: dải 4 nút + bảng ----------
   Cột phải cố định đã bỏ: 4 nút (#rail) mỗi nút mở một nhóm section trong CÙNG một
   #panel (`data-tab` trên nút và trên .sect phải khớp nhau). Bảng luôn ĐÓNG khi mở app —
   cố ý không nhớ, để màn hình đầu tiên là bản đồ. Handler gắn 1 LẦN trong boot, không
   đi qua buildUI() nên không dính gotcha chồng listener P0.3.
   Trạng thái gập lưu phía ĐÓNG: section thêm sau này tự mở, không bị gập oan. */
const SECT_CLOSED_STORAGE_KEY = 'kbgraph3d.sectClosed.v1';
let sectClosedSet = new Set(['heat', 'filteradv']);
const sectEl = id => document.querySelector(`#panel .sect[data-sect="${id}"]`);
/* Section đang THẬT SỰ nhìn thấy — các vòng poll dựa vào đây để nghỉ khi không ai xem. */
export function sectVisible(id) {
  const el = sectEl(id);
  return !!el && !$('panel').classList.contains('hidden') && !el.hidden && !el.classList.contains('closed');
}
const SECT_REFRESH = {
  chains: pollChains,
  heat: pollHeat,
  work: pollWorkCount,
  insight: () => { pollInsight(); pollIntegrity(); },   // 🩺 không poll nền: mở ra là đo
};
function refreshSect(id) { if (SECT_REFRESH[id] && sectVisible(id)) SECT_REFRESH[id](); }
const railButtons = () => [...document.querySelectorAll('#rail .rail-b')];
/* tab = null → đóng bảng. */
export function openPanelTab(tab) {
  const panel = $('panel'), sects = [...panel.querySelectorAll('.sect')];
  if (!tab && panel.contains(document.activeElement)) {
    const cur = railButtons().find(b => b.getAttribute('aria-expanded') === 'true');
    if (cur) cur.focus();                       // bảng ẩn thì focus không được rơi mất
  }
  panel.classList.toggle('hidden', !tab);
  railButtons().forEach(b => {
    const on = b.dataset.tab === tab;
    b.setAttribute('aria-expanded', String(on));
    if (on) $('panel-title').textContent = b.title;
  });
  if (!tab) return;                             // giữ nguyên nội dung trong lúc bảng mờ đi
  sects.forEach(el => { el.hidden = el.dataset.tab !== tab; });
  $('panel-body').scrollTop = 0;
  sects.forEach(el => refreshSect(el.dataset.sect));
}
export function initPanel() {
  try {
    const arr = JSON.parse(localStorage.getItem(SECT_CLOSED_STORAGE_KEY));
    if (Array.isArray(arr)) sectClosedSet = new Set(arr.filter(x => typeof x === 'string'));
  } catch (e) {}
  document.querySelectorAll('#panel .sect[data-sect]').forEach(el => {
    const id = el.dataset.sect;
    el.classList.toggle('closed', sectClosedSet.has(id));
    const h = el.querySelector('h2');
    h.onclick = ev => {
      if (ev.target.closest('.mini')) return;        // nút trong header (↻) không toggle
      const open = !el.classList.toggle('closed');
      h.setAttribute('aria-expanded', String(open));
      if (open) sectClosedSet.delete(id); else sectClosedSet.add(id);
      try { localStorage.setItem(SECT_CLOSED_STORAGE_KEY, JSON.stringify([...sectClosedSet])); } catch (e) {}
      if (open) refreshSect(id);
    };
    // Ư5.2: header gập/mở dùng được bằng phím như click
    h.setAttribute('role', 'button');
    h.setAttribute('tabindex', '0');
    h.setAttribute('aria-expanded', String(!el.classList.contains('closed')));
    h.onkeydown = ev => { if (ev.target === h && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); h.click(); } };
  });
  railButtons().forEach(b => {
    b.onclick = () => openPanelTab(b.getAttribute('aria-expanded') === 'true' ? null : b.dataset.tab);
  });
  $('panel-x').onclick = () => openPanelTab(null);
  // Esc chỉ đóng bảng khi focus đang ở bảng/dải nút. Overlay bắt Esc ở capture nên vẫn
  // được ưu tiên; stopPropagation để Reader không đóng theo cùng một lần bấm.
  [$('panel'), $('rail')].forEach(box => box.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape' || $('panel').classList.contains('hidden')) return;
    ev.stopPropagation();
    openPanelTab(null);
  }));
}

/* Nhãn "đang lọc" nổi trên bản đồ: bảng lọc đóng rồi vẫn thấy đang lọc gì và có lối ra.
   Bấm nhãn = bấm đúng chip tương ứng, để chỉ có một đường đổi trạng thái lọc. */
function syncMapbar() {
  const bar = $('mapbar'); bar.innerHTML = '';
  const add = (text, clear) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mapbar-b';
    b.title = tr('mapbar.clear');
    b.setAttribute('aria-label', `${text} — ${tr('mapbar.clear')}`);
    b.textContent = `${text}  ✕`;
    b.onclick = clear;
    bar.appendChild(b);
  };
  const byData = (box, key, val) => [...$(box).children].find(c => c.dataset[key] === val);
  if (S.selectedFolder) add(tr('mapbar.folder', { name: S.selectedFolder === ROOT_FOLDER ? tr('filter.folders.root') : S.selectedFolder }),
    () => byData('folderchips', 'folder', '').click());
  if (S.selectedGroup) add(tr('mapbar.group', { name: groupName(S.selectedGroup) }),
    () => byData('legend', 'group', S.selectedGroup).click());
}

/* ---------- demo ---------- */
export function initDemo() {
  $('btn-demo').onclick = () => {
    // Demo flow: đi một ĐƯỜNG 5 node nối tiếp (ưu tiên node kề cho giống phiên thật,
    // hết node kề thì nhảy xa — vệt vẫn nối, đúng bản chất chuỗi truy xuất)
    const btn = $('btn-demo');
    if (btn.disabled) return;   // demo đang chạy — bấm chồng làm 2 lượt chèn lẫn cùng queue 'Demo'
    const pool = S.data.nodes.filter(n => n.kind === 'note').sort((a, b) => b.degree - a.degree).slice(0, 20);
    if (!pool.length) return;
    btn.disabled = true;
    const types = ['search', 'read', 'read', 'edit', 'read'];
    const path = [pool[Math.floor(Math.random() * Math.min(8, pool.length))]];
    for (let i = 1; i < types.length; i++) {
      const prev = path[i - 1];
      const nbs = (adjacency.get(prev) || []).filter(l => !linkAux(l))
        .map(l => l.source === prev ? l.target : l.source)
        .filter(n => n.kind === 'note' && !path.includes(n));
      path.push(nbs.length ? nbs[Math.floor(Math.random() * nbs.length)]
                           : pool[Math.floor(Math.random() * pool.length)]);
    }
    path.forEach((n, i) => setTimeout(() => {
      agentFlow('Demo', n, types[i], false, { ts: Date.now() / 1000, type: types[i], file: n.id });
      addFeedEvent({ type: types[i], ts: Date.now() / 1000, file: n.id }, n);
    }, i * 1150));
    setTimeout(() => { endAgentFlow('Demo'); btn.disabled = false; }, types.length * 1150 + 2000);
  };
}

/* ---------- UI ---------- */
export function chip(label, color, on, onClick) {
  const el = document.createElement('span');
  el.className = 'chip' + (on ? ' on' : ' off');
  el.style.setProperty('--c', color);          // màu nằm ở chấm và viền; chữ giữ màu trung tính cho dễ đọc
  el.innerHTML = `<span class="dot"></span>${esc(label)}`;
  el.onclick = onClick;
  // Ư5.2: chip focus + bấm được bằng phím (Enter/Space)
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onClick(); } };
  return el;
}
function buildTagChips() {
  const wrap = $('tagchips'); wrap.innerHTML = '';
  S.all.nodes.filter(n => n.kind === 'tag')
    .sort((a, b) => b.degree - a.degree)
    .forEach(t => {
      const el = chip(`${t.name} · ${t.degree}`, t.color, tagOn.has(t.id), () => {
        setTagOn(t.id, !tagOn.has(t.id));
        el.classList.toggle('on'); el.classList.toggle('off');
        saveTagOffToStorage();
        applyFilters();
      });
      wrap.appendChild(el);
    });
}
function buildExtChips() {
  const wrap = $('extchips'); wrap.innerHTML = '';
  const counts = new Map();
  S.all.nodes.filter(n => n.kind === 'file').forEach(n => counts.set(n.ext, (counts.get(n.ext) || 0) + 1));
  [...counts.entries()].sort((a, b) => b[1] - a[1]).forEach(([ext, c]) => {
    const color = S.all.nodes.find(n => n.kind === 'file' && n.ext === ext).color;
    const el = chip(`.${ext} · ${c}`, color, extOn.has(ext), () => {
      extOn.has(ext) ? extOn.delete(ext) : extOn.add(ext);
      el.classList.toggle('on'); el.classList.toggle('off');
      saveExtOnToStorage();
      applyFilters();
    });
    wrap.appendChild(el);
  });
}
function buildFolderChips() {
  const wrap = $('folderchips'); wrap.innerHTML = '';
  const counts = folderCounts(S.all.nodes);
  if (S.selectedFolder && !counts.some(([f]) => f === S.selectedFolder)) { S.selectedFolder = null; saveFolderToStorage(); }
  // Chip đầu hàng = "Hiện tất cả" (data-folder rỗng): lối ra nhìn thấy được khi đang lọc,
  // nên lúc lọc nó KHÔNG mờ như thư mục bị loại — chỉ thôi sáng viền.
  const sync = () => [...wrap.children].forEach(c => {
    const f = c.dataset.folder || null;
    const on = !S.selectedFolder || f === S.selectedFolder;
    c.classList.toggle('on', on);
    c.classList.toggle('off', !on && f !== null);
    c.setAttribute('aria-pressed', String(f === S.selectedFolder));
  });
  const pick = f => {
    if (f === S.selectedFolder) return;
    S.selectedFolder = f;
    saveFolderToStorage();
    sync();
    syncMapbar();
    applyFolder();
  };
  if (counts.length) {
    const total = counts.reduce((sum, [, c]) => sum + c, 0);
    const all = chip(`${tr('filter.folders.all')} · ${total}`, 'var(--text)', true, () => pick(null));
    all.dataset.folder = '';
    wrap.appendChild(all);
  }
  counts.forEach(([f, c]) => {
    const el = chip(`${f === ROOT_FOLDER ? tr('filter.folders.root') : f} · ${c}`, 'var(--accent)', true, () => pick(S.selectedFolder === f ? null : f));
    el.dataset.folder = f;
    wrap.appendChild(el);
  });
  sync();
}
export function buildUI() {
  const groups = new Map();
  S.all.nodes.filter(n => n.kind === 'note').forEach(n => groups.set(n.group, (groups.get(n.group) || 0) + 1));
  const legend = $('legend'); legend.innerHTML = '';
  if (S.selectedGroup && !groups.has(S.selectedGroup)) { S.selectedGroup = null; saveGroupToStorage(); }   // nhóm đang lọc biến mất khỏi vault → bỏ lọc
  // Ư4.2 + Ư4.3: MỘT nguồn sự thật cho trạng thái chip — on/off theo selectedGroup,
  // chạy cả lúc BUILD (refreshData 45s hết desync "UI nói một đằng graph làm một nẻo")
  // lẫn lúc click; chip bị loại mang cặp on/off mờ 45% y hệt chip tag/đuôi.
  const syncLegend = () => [...legend.children].forEach(c => {
    const on = !S.selectedGroup || c.dataset.group === S.selectedGroup;
    c.classList.toggle('on', on);
    c.classList.toggle('off', !on);
  });
  GROUP_ORDER.filter(g => groups.has(g)).forEach(g => {
    const color = S.all.nodes.find(n => n.group === g).color;
    const el = chip(`${groupName(g)} · ${groups.get(g)}`, color, true, () => {
      S.selectedGroup = S.selectedGroup === g ? null : g;
      saveGroupToStorage();
      syncLegend();
      syncMapbar();
      refreshAllNodes();
      updateStats();       // lọc nhóm màu cũng phải nhảy số "hiện/tổng" như lọc tag/đuôi
    });
    el.dataset.group = g;
    legend.appendChild(el);
  });
  syncLegend();

  buildFolderChips();
  syncMapbar();
  buildTagChips();
  buildExtChips();
  buildTree();     // cây vault (Finder) — rebuild cùng nhịp refreshData khi vault đổi
  $('tag-all').onclick = () => {
    S.all.nodes.filter(n => n.kind === 'tag').forEach(n => setTagOn(n.id, true));
    tagOff.clear();                    // "Tất cả" = xoá sạch ký ức tắt, kể cả tag không còn trong vault
    saveTagOffToStorage(); buildTagChips(); applyFilters();
  };
  $('tag-none').onclick = () => {
    S.all.nodes.filter(n => n.kind === 'tag').forEach(n => setTagOn(n.id, false));
    saveTagOffToStorage(); buildTagChips(); applyFilters();
  };
  $('ext-all').onclick = () => { S.all.nodes.filter(n => n.kind === 'file').forEach(n => extOn.add(n.ext)); saveExtOnToStorage(); buildExtChips(); applyFilters(); };
  $('ext-none').onclick = () => { extOn.clear(); saveExtOnToStorage(); buildExtChips(); applyFilters(); };

  const sw = (id, fn) => {
    const el = $(id);
    el.onclick = () => { el.classList.toggle('on'); el.setAttribute('aria-checked', el.classList.contains('on')); fn(el.classList.contains('on')); };
    // Ư5.2: switch là div tự chế — cấp role/aria + Enter/Space để dùng được bằng phím
    el.setAttribute('role', 'switch');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-checked', el.classList.contains('on'));
    el.setAttribute('aria-label', (el.parentElement.textContent || '').trim());
    el.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); el.click(); } };
  };
  sw('sw-rotate', on => { S.Graph.controls().autoRotate = on; });
  sw('sw-orbit', on => keepSwitch('sw-orbit', on));
  sw('sw-hole', on => { keepSwitch('sw-hole', on); if (S.islands) { physics(S.mode); fitAll(1200); } });
  sw('sw-follow', () => {});
  sw('sw-labels', on => { S.labelsOn = on; S.data.nodes.forEach(applyNodeState); });
  sw('sw-pull', on => keepSwitch('sw-pull', on));
  sw('sw-particles', on => { keepSwitch('sw-particles', on); refreshLinkStyles(); });
  sw('sw-trails', on => { S.trailsOn = on; if (S.trailGroup) S.trailGroup.visible = on; });
  sw('sw-ambient', on => { S.ambientOn = on; });
  sw('sw-heat', on => { S.heatMode = on; if (on) pollHeat(); refreshAllNodes(); });
  $('heat-window').onclick = () => setHeatScope('window');
  $('heat-all').onclick = () => setHeatScope('all');
  $('sl-neon').oninput = e => setNeon(e.target.value / 100);

  // physics() tự toggle class .on cho CẢ 3 nút (một nguồn sự thật)
  const preset = mode => { physics(mode); if (S.islands) fitAll(1200); };
  $('ph-bung').onclick = () => preset('bung');
  $('ph-calm').onclick = () => preset('calm');
  $('ph-uni').onclick = () => preset('uni');
  $('ph-fit').onclick = () => {
    fitAll(1000); pauseRotate();
  };
  $('ph-unpin').onclick = () => {
    // Ư3.1: gỡ mọi ghim tay trên TOÀN vault (all — node đang bị lọc ẩn cũng gỡ), reheat 1 lần
    let k = 0;
    S.all.nodes.forEach(n => { if (n.fx != null || n.fy != null || n.fz != null) { n.fx = n.fy = n.fz = null; k++; } });
    if (k) S.Graph.d3ReheatSimulation();
  };
}

/* ---------- auto refresh khi vault đổi ---------- */
export async function refreshData() {
  try {
    const fresh = await (await fetch('/graph-data')).json();
    const key = m => JSON.stringify({ ...m, generated: 0 });
    if (key(fresh.meta) === key(S.all.meta)) {
      S.all.meta = fresh.meta;
      $('st-gen').textContent = fresh.meta.generated || '—';
      return;
    }
    const pos = new Map(S.all.nodes.map(n => [n.id, n]));
    // Tag MỚI mặc định hiện — TRỪ khi user đã tắt riêng nó trước đây (tagOff) hoặc đang
    // "Ẩn hết" (không tag nào bật): bung tag mới lúc đó là phá đúng lựa chọn vừa lưu.
    const hideNewTag = tagOn.size === 0 && tagOff.size > 0;
    fresh.nodes.forEach(n => {
      const old = pos.get(n.id);
      if (old) Object.assign(n, { x: old.x, y: old.y, z: old.z, vx: old.vx, vy: old.vy, vz: old.vz, fx: old.fx, fy: old.fy, fz: old.fz });
      if (n.kind === 'tag' && !pos.has(n.id)) setTagOn(n.id, !(hideNewTag || tagOff.has(n.id)));
    });
    saveTagOffToStorage();
    // V5: node MỚI (chưa có trong S.all cũ) không có x/y/z → thư viện khởi tạo gần gốc
    // toạ độ rồi bay xuyên không gian tìm chỗ (giật mắt khi agent đang tạo nhiều note).
    // Có ≥1 hàng xóm CŨ đã có vị trí → sinh ngay tại trọng tâm hàng xóm + jitter ±8
    // (phá đối xứng kẻo nhiều node mới chồng đúng một điểm); link ở đây là id chuỗi thô
    // từ server (chưa qua graphData nên chưa thành object). Không hàng xóm cũ → để
    // thư viện tự lo như trước. Đường êm V4a tự áp vì applyFilters() bên dưới.
    // 🪐 bật thì note và tag mới đã có chỗ riêng (retarget trong applyFilters), chỉ file mới cần bước này.
    const fid = new Map(fresh.nodes.map(n => [n.id, n]));
    const spawn = new Map();             // node mới → tổng toạ độ hàng xóm cũ có vị trí
    const acc = (novo, o) => {
      if (o.x === undefined) return;     // hàng xóm cũ nhưng chưa từng hiện (file đang ẩn)
      if (S.mode === 'uni' && novo.kind !== 'file') return;
      let c = spawn.get(novo);
      if (!c) spawn.set(novo, c = { x: 0, y: 0, z: 0, k: 0 });
      c.x += o.x; c.y += o.y; c.z += o.z; c.k++;
    };
    for (const l of fresh.links) {
      const s = fid.get(l.source), t = fid.get(l.target);
      if (!s || !t) continue;
      if (!pos.has(s.id) && pos.has(t.id)) acc(s, t);
      if (!pos.has(t.id) && pos.has(s.id)) acc(t, s);
    }
    for (const [n, c] of spawn) {
      n.x = c.x / c.k + (Math.random() * 16 - 8);
      n.y = c.y / c.k + (Math.random() * 16 - 8);
      n.z = c.z / c.k + (Math.random() * 16 - 8);
    }
    S.all = fresh;
    buildUI();
    applyFilters();
    dropOldLabels();
  } catch (e) {}
}

/* ---------- nút ⟳ nạp lại giao diện (W64) ----------
   Cửa sổ app (`--app=`, W58) không có thanh địa chỉ ⇒ không có nút reload của trình
   duyệt. Phím tắt vẫn chạy, nhưng lối bấm được thì phải có.

   Đây KHÔNG chỉ là tiện nghi: khi source đổi, server tự restart và activity.js gọi
   `refreshData()` — thứ đó chỉ nạp lại DỮ LIỆU. Mã UI (`index.html` + `src/*`) vẫn là
   bản đang chạy trong tab cho tới khi tải lại trang, nên người dùng có thể ngồi trên
   bản cũ mà không biết. `activity.js` bật class `hot` đúng lúc đó để nút tự mời.

   `location.reload()` là đủ, KHÔNG cần chiêu phá cache: serve.py trả `no-store` cho cả
   `/` lẫn `/src/*`, nên lần tải lại nào cũng đọc thẳng từ đĩa. */
export function initReload() {
  const b = $('reload-b');
  if (!b) return;
  b.onclick = () => location.reload();
}
