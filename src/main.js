/* main.js — điểm vào: error handler toàn cục + boot() + vòng poll.
   index.html chỉ còn markup + importmap + <script type="module" src="/src/main.js">. */
import { S, $, tagOn } from './state.js';
import { applyI18n, initLangSwitch } from './i18n.js';
import { initGraph, physics, addBloom, visibleData, indexData, updateStats,
         nodeOnScreen, followFlyTo } from './graph.js';
import { buildSky } from './sky.js';
import { buildBlackHole } from './black-hole.js';
import { fxLoop, startIntro, scheduleAmbient, agentTrails, agentFlow, replayFlow,
         updateTrails, updateWarps, spawnWarp, warps } from './effects.js';
import { pollActivity, pollChains } from './activity.js';
import { pollHeat } from './heat.js';
import { buildUI, initPanel, openPanelTab, initDemo, restoreExtOnFromStorage, restoreTagOffFromStorage,
         restoreGroupFromStorage, restoreFolderFromStorage, restoreSwitches, sectVisible, refreshData,
         initReload } from './ui.js';
import { initReader, openReader, closeReader } from './reader.js';
import { initFinder, openSwitcher, closeSwitcher, buildTree } from './finder.js';
import { initFileActions, openFileActions, closeFileActions } from './file-actions.js';
import { initCockpit, openTimeline, closeTimeline, openDashboard, closeDashboard } from './cockpit.js';
import { initWorkMap, openWorkMap, closeWorkMap, pollWorkCount } from './work.js';
import { initInsight, openInsight, closeInsight, pollInsight } from './insight.js';
import { initIntegrity, openIntegrity, closeIntegrity, pollIntegrity } from './integrity.js';
import { initOnboarding, openOnboarding, closeOnboarding, syncOnbFab } from './onboarding.js';
import { initUpdate, pollUpdate, openUpdate, closeUpdate, toggleConsent } from './update.js';
import { loadVaultState, initVaultSwitcher, pickVault } from './vault-switcher.js';
import { initWorkspace, WS, wsOpen, wsSwitch, wsCloseTab, wsSplit, wsBack,
         togglePin, pushRecent, renderSbSections } from './workspace.js';

// Mọi uncaught error phải hiện ra console — lỗi trong rAF/setTimeout chết câm rất khó lần
window.addEventListener('error', e => console.error('page error:', e.message, '@', (e.filename || '').split('/').pop() + ':' + e.lineno));
window.addEventListener('unhandledrejection', e => console.error('promise reject:', e.reason));

/* ---------- boot ---------- */
async function boot() {
  await loadVaultState();                // W180: namespace localStorage TRƯỚC mọi restore
  const res = await fetch('/graph-data');
  S.all = await res.json();
  S.vaultName = S.all.meta.vaultName || S.vaultName;
  S.all.nodes.filter(n => n.kind === 'tag').forEach(n => tagOn.add(n.id)); // tag: mặc định hiện
  restoreTagOffFromStorage();            // …rồi tắt lại đúng tag user đã tắt phiên trước
  restoreGroupFromStorage();             // lọc nhóm màu (legend) — trước visibleData/initGraph
  restoreFolderFromStorage();            // W03: lọc thư mục — trước indexData (nơi tính tập được hiện)
  restoreExtOnFromStorage();             // đuôi file: nhớ lần bật cuối (localStorage)
  restoreSwitches();                     // hố đen và quỹ đạo — trước initGraph (nơi tính bố cục)
  S.data = visibleData();
  indexData();

  startIntro();                          // node dựng xong là từng đảo bật sáng
  initGraph();                           // ForceGraph3D + orphanPull + controls + trailGroup
  window.__G = S.Graph; // debug hook: truy cập Graph từ DevTools console
  window.__fx = { nodeOnScreen, followFlyTo, agentTrails, agentFlow, replayFlow, buildUI, updateTrails, updateWarps, spawnWarp, warps, openReader, closeReader, openSwitcher, closeSwitcher, buildTree, openFileActions, closeFileActions, openTimeline, closeTimeline, openDashboard, closeDashboard, openWorkMap, closeWorkMap, openInsight, closeInsight, pollInsight, openIntegrity, closeIntegrity, pollIntegrity, openOnboarding, closeOnboarding, WS, wsOpen, wsSwitch, wsCloseTab, wsSplit, wsBack, togglePin, pushRecent, renderSbSections, pollActivity, openUpdate, closeUpdate, pollUpdate, toggleConsent, pickVault, openPanelTab }; // debug hook nghiệm thu (Ư1/Ư4/Ư6/Reader/Finder/Cockpit/Workspace/Insight — tab ẩn không có rAF, phải gọi tay; pollActivity thêm ở W64 để nghiệm thu nhánh boot_id đổi mà không cần tab hiện)

  // W43: dich markup tinh TRUOC khi cac module doc/dung UI — chay mot lan, khong ton kem
  applyI18n();
  initLangSwitch();
  initVaultSwitcher();              // W180: nút vault trên brand, native picker + restart
  initReload();                   // W64: nút ⟳ — cửa sổ app không có nút reload của trình duyệt
  initUpdate();                   // W69: báo có bản mới trên repo (chỉ hỏi mạng khi đã được đồng ý)
  pollUpdate(true);               // 1 lượt lúc boot; server tự chặn theo consent + TTL 1 ngày

  physics('uni', true);           // 🪐 là mặc định: note sinh thẳng ở đảo của nó
  buildSky();
  buildBlackHole();
  await addBloom();
  initWorkspace();                // giai đoạn 4 Vault Cockpit: tabs/pane + ghim + lịch sử đọc
  buildUI();                      // (buildTree bên trong render cả section Ghim/Gần đây)
  initDemo();
  initReader();                   // giai đoạn 1 Vault Cockpit: panel đọc note
  initFinder();                   // giai đoạn 2 Vault Cockpit: cây vault + quick switcher Ctrl+P
  initFileActions();              // W173: menu mở/reveal/xem attachment dùng chung
  initCockpit();                  // giai đoạn 3 Vault Cockpit: thanh tua ngày + dashboard hiệu quả
  initWorkMap(() => sectVisible('work'));   // Work Map: cây việc đang mở (/work); tự hỏi lại khi đang nhìn thấy (W711)
  pollWorkCount();                // số tóm tắt cho section panel (không mở overlay)
  initInsight();                  // 🩺 Sức khoẻ vault (/insight — W10)
  initIntegrity();                // 🧪 Toàn vẹn vault (/integrity — W11), cùng section 🩺
  initPanel();                    // W701: dải 4 nút mở bảng; section gập/mở + nhớ trạng thái
  initOnboarding();               // 🌱 Vault TRỐNG / cài sai chỗ (W13 + W42): mời 3 lối đi
  // Ư3.3: chú giải ký hiệu chuỗi — đóng 1 lần là nhớ vĩnh viễn
  try { if (localStorage.getItem('kbgraph3d.chainHelp.v1') === 'off') $('chain-help').style.display = 'none'; } catch (e) {}
  $('chain-help-x').onclick = () => {
    $('chain-help').style.display = 'none';
    try { localStorage.setItem('kbgraph3d.chainHelp.v1', 'off'); } catch (e) {}
  };
  // Ư5.3: hệ điều hành đặt "giảm chuyển động" → tắt mặc định 2 nguồn chuyển động liên tục
  // (tự xoay + vệt agent) bằng chính click switch — người dùng vẫn bật lại tay được.
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if ($('sw-rotate').classList.contains('on')) $('sw-rotate').click();
    if ($('sw-trails').classList.contains('on')) $('sw-trails').click();
    if ($('sw-ambient').classList.contains('on')) $('sw-ambient').click();   // sao băng nền cũng là chuyển động
  }
  scheduleAmbient();               // Ư6.2: sao băng nền 40–90s/lần khi nhàn rỗi
  updateStats();
  fxLoop(performance.now());       // đặt camera và hố đen trước, rồi mới cho vẽ khung đầu tiên
  S.Graph.resumeAnimation();
  // Poll có điều kiện: tab ẩn nghỉ hết; chains chỉ khi section chuỗi đang NHÌN THẤY (W701:
  // bảng mở + đúng nút + không gập); heat thêm trường hợp heatMode bật (node highlight cần
  // data kể cả lúc bảng đóng). 🩺 chỉ số ở thang ngày/tuần nên không poll nền: đo khi mở
  // nút Vault / mở overlay / bấm ↻.
  const heatWanted = () => S.heatMode || sectVisible('heat');
  pollActivity();
  setInterval(() => { if (!document.hidden) pollActivity(); }, 800);
  // Vault đổi từ ngoài app (user tự tạo note đầu tiên) → nút mời 🌱 tự biến mất
  setInterval(async () => { if (!document.hidden) { await refreshData(); syncOnbFab(); } }, 45000);
  pollChains();
  setInterval(() => { if (!document.hidden && sectVisible('chains')) pollChains(); }, 4000);
  $('ch-refresh').onclick = pollChains;
  pollHeat();
  setInterval(() => { if (!document.hidden && heatWanted()) pollHeat(); }, 4000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { pollActivity(); if (sectVisible('chains')) pollChains(); if (heatWanted()) pollHeat(); }
  });
  window.addEventListener('resize', () =>
    S.Graph.width(innerWidth).height(innerHeight));
}

boot().catch(e => {
  $('err').style.display = 'grid';
  $('err-msg').textContent = String(e);
});
