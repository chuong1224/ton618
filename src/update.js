/* update.js — báo có bản mới trên repo + changelog ngắn + cập nhật tại chỗ (W69).

   Vì sao tồn tại: người clone repo về rồi chạy KHÔNG có đường nào biết đã có bản mới.

   Luật của module này — đừng nới ra khi sửa:
   - Không gọi `/update?refresh=1` khi người dùng CHƯA đồng ý. Server cũng chặn lần
     nữa, nhưng client không được là bên phá lời hứa "chạy hoàn toàn local".
   - Mọi lỗi mạng đều IM LẶNG: badge không hiện, không toast đỏ, không log ầm ĩ.
     Mất mạng không phải là app hỏng. */
import { $, esc, focusInto, restoreFocus } from './state.js';
import { tr } from './i18n.js';

let ST = null;
let revision = 0;
let pollSequence = 0, appliedPoll = 0, appliedRefresh = 0;
let answering = false;
let pulling = false, pullResult = null;

async function get(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error('update status unavailable');
  return r.json();
}

function paintBadge() {
  const b = $('update-badge');
  if (!b) return;
  const n = (ST && ST.consent && !ST.error && ST.checked_at && ST.behind) || 0;
  b.hidden = !n;
  if (n) b.textContent = tr('upd.behind', { n });
}

// Một lần kéo chỉ được chạy một lần; kết quả phải sống qua các lần render.
function paintPullState() {
  const pull = $('upd-pull'), note = $('upd-note');
  if (pulling) {
    pull.disabled = true;
    note.textContent = tr('upd.pulling');
    return;
  }
  if (pullResult) {
    pull.disabled = (pullResult.ok && !pullResult.retryAllowed) || !ST || ST.error === 'status_unavailable' || !ST.can_pull;
    note.textContent = pullResult.text;
    if (ST && ST.error !== 'status_unavailable' && !ST.can_pull) {
      const why = `upd.cant.${ST.pull_reason || 'not_a_repo'}`;
      const reason = tr(why, { repo: esc(ST.repo || '') });
      if (reason !== pullResult.text) note.innerHTML = `${esc(pullResult.text)}<br>${reason}`;
    }
  }
}

function render() {
  const body = $('upd-body'), sum = $('upd-sum'), note = $('upd-note'), pull = $('upd-pull');
  const consent = $('upd-consent');
  if (!ST || ST.error === 'status_unavailable') {
    sum.textContent = '';
    body.innerHTML = `<div class="dash-empty">${tr('upd.unverified')}</div>`;
    note.textContent = '';
    consent.textContent = tr('upd.consent.unavailable');
    consent.disabled = true;
    pull.disabled = true;
    paintPullState();
    return;
  }
  consent.disabled = answering;
  const verified = ST.consent && !ST.error && ST.checked_at;
  sum.innerHTML = verified
    ? tr('upd.sum', { local: esc(ST.local || '?'), latest: esc(ST.latest || '?') })
    : tr('upd.local', { local: esc(ST.local || '?') });

  /* Nút đổi ý — nhãn là HÀNH ĐỘNG sắp làm, không phải trạng thái hiện tại. Đây là lối
     duy nhất luôn có mặt để bật/tắt: badge chỉ hiện khi đang thiếu bản, còn dải hỏi thì
     hỏi đúng một lần. Thiếu nó thì trả lời xong là khoá cứng lựa chọn — lỗ của v1.50.x. */
  // Hai nhánh tường minh chứ không nhét ba ngôi VÀO TRONG lời gọi dịch: bộ gác i18n
  // chỉ nhận ra khoá khi nó là chuỗi đứng ngay sau dấu mở ngoặc, nên kiểu kia làm cả
  // hai khoá bị coi là "khoá chết" dù đang dùng thật.
  $('upd-consent').textContent = ST.consent ? tr('upd.consent.off') : tr('upd.consent.on');

  body.innerHTML = !ST.consent
    ? `<div class="dash-empty">${tr('upd.disabled')}</div>`
    : ST.error
      ? `<div class="dash-empty">${tr('upd.unverified')}</div>`
      : !ST.checked_at
        ? `<div class="dash-empty">${tr('upd.notchecked')}</div>`
        : ((ST.versions || []).map(v =>
        `<div class="upd-row"><span class="v">${esc(v.tag)}</span>` +
        `<span class="s">${esc(v.summary || tr('upd.nosummary'))}</span></div>`).join('')
       || `<div class="dash-empty">${tr('upd.uptodate')}</div>`);

  /* Nút cập nhật chỉ sáng khi server nói CHẮC CHẮN an toàn (là clone, có origin,
     không detached, tree sạch). Không đủ điều kiện thì nói rõ VÌ SAO và đưa lệnh tay
     — im lặng vô hiệu hoá một cái nút là kiểu tệ nhất. */
  pull.disabled = !ST.can_pull;
  /* Khoá ghép động PHẢI dùng template literal. Bộ gác test_i18n dò lời gọi hàm dịch
     có đối số là chuỗi nháy đơn, nên kiểu nối chuỗi sẽ bị nó đọc thành một khoá cụt
     (phần trước dấu +) rồi báo "khoá không có trong từ điển". Cùng cách mà
     integrity.js và onboarding.js đang làm cho khoá động của chúng.
     Lưu ý cho người sửa sau: đừng viết ví dụ cú pháp đó ra trong comment — bộ dò đọc
     cả comment, và chính dòng này đã làm test đỏ một lần vì lý do đó. */
  const why = `upd.cant.${ST.pull_reason || 'not_a_repo'}`;
  note.innerHTML = ST.can_pull
    ? tr('upd.repo', { repo: esc(ST.repo || '') })
    : tr(why, { repo: esc(ST.repo || '') });
  paintPullState();
}

export async function pollUpdate(refresh) {
  const generation = revision, request = ++pollSequence;
  try {
    let next = await get('/update' + (refresh ? '?refresh=1' : ''));
    if (generation !== revision || answering) return;
    // Các lượt đọc chồng có thể nhận snapshot trước khi lựa chọn đổi ở cửa sổ khác.
    if (refresh ? request < appliedRefresh : request <= appliedPoll) return;
    if (refresh) {
      appliedRefresh = request;
      const overlap = pollSequence > request;
      appliedPoll = pollSequence;
      if (overlap) {
        // Chỉ hỏi lại server local, không tự kiểm GitHub thêm một lần.
        const reread = ++pollSequence;
        const latest = await get('/update');
        if (generation !== revision || answering || request < appliedRefresh || reread <= appliedPoll) return;
        appliedPoll = reread;
        // Lỗi của lượt kiểm không nhất thiết đã ghi được vào cache. Chỉ bỏ nó
        // khi có kết quả thành công mới hơn hoặc lựa chọn đã thực sự thay đổi.
        if (next.error && !latest.error && next.consent === latest.consent && next.asked === latest.asked &&
            Number(latest.checked_at || 0) <= Number(next.checked_at || 0)) latest.error = next.error;
        next = latest;
      }
    } else appliedPoll = request;
    ST = next;
  } catch (e) {
    if (generation !== revision || answering || (refresh ? request < appliedRefresh : request <= appliedPoll)) return;
    if (refresh) { appliedRefresh = request; appliedPoll = pollSequence; }
    else appliedPoll = request;
    // Không coi kết quả cũ là kết quả vừa xác minh khi không đọc được trạng thái.
    if (ST) {
      ST = { ...ST, error: 'status_unavailable' };
      $('upd-ask').classList.remove('show');
      paintBadge();
      if ($('update').classList.contains('show')) render();
    }
    return;
  }
  if (ST.error === 'status_unavailable' || ST.asked) $('upd-ask').classList.remove('show');
  else $('upd-ask').classList.add('show');
  paintBadge();
  if ($('update').classList.contains('show')) render();
}

export async function openUpdate() {
  // Mở lại sau khi kéo xong được phép thử lần mới, nhưng giữ thông báo cũ.
  if (!$('update').classList.contains('show') && pullResult && pullResult.ok) pullResult.retryAllowed = true;
  $('update').classList.add('show');
  focusInto($('upd-box'), '#upd-x');
  if (!ST || ST.error === 'status_unavailable') await pollUpdate(false); // đọc lại trạng thái local
  render();
}

export function closeUpdate() { $('update').classList.remove('show'); restoreFocus(); }

export async function toggleConsent() {
  if (!ST || ST.error === 'status_unavailable') return;
  await answer(!(ST && ST.consent));
  render();                                    // panel đang mở -> phản hồi ngay tại chỗ
}

async function answer(yes) {
  if (answering || !ST || ST.error === 'status_unavailable') return;
  answering = true;
  ++revision;                     // mọi lượt đọc trước lựa chọn này không còn hợp lệ
  $('upd-ask').classList.remove('show');
  if ($('update').classList.contains('show')) render();
  try {
    /* PHẢI là POST: route nằm ở do_POST và có hàng rào Origin. Bản đầu gọi bằng GET —
       dải hỏi ẩn đi, người dùng tưởng đã trả lời xong, mà server không ghi nhận gì cả
       (lần sau mở lại vẫn hỏi). Không test tĩnh nào bắt được, chỉ bấm thật mới lộ. */
    const r = await fetch('/update-consent?value=' + (yes ? 'on' : 'off'), { method: 'POST' });
    if (!r.ok) throw new Error('consent status unavailable');
    ST = await r.json();
  } catch (e) {
    ST = null;                    // không biết server có nhận lựa chọn hay chưa
  } finally {
    ++revision;                   // cả lượt đọc bắt đầu trong lúc POST cũng bị loại
    answering = false;
    paintBadge();
    if ($('update').classList.contains('show')) render();
  }
}

async function doPull() {
  if (pulling || (pullResult && pullResult.ok && !pullResult.retryAllowed)) return;
  pulling = true;
  pullResult = null;
  paintPullState();
  try {
    const res = await (await fetch('/update-pull', { method: 'POST' })).json();
    if (res.ok) {
      /* Server tự khởi động lại nếu mã đổi; không tự reload, để người dùng giữ
         tab và vị trí camera. Nếu chưa ghi được state thì phải báo rõ. */
      pullResult = { ok: true, text: res.warning === 'state_unavailable'
        ? tr('upd.pulled.warning') : tr('upd.pulled') };
    } else {
      pullResult = { ok: false, text: tr(`upd.cant.${res.reason || 'pull_failed'}`, { repo: '' }) };
    }
  } catch (e) {
    pullResult = { ok: false, text: tr(`upd.cant.git_failed`, { repo: '' }) };
  } finally {
    pulling = false;
    paintPullState();
  }
}

export function initUpdate() {
  /* Cả badge lẫn SỐ VERSION đều mở panel. Số version là lối vào luôn có mặt — badge
     chỉ xuất hiện khi đang thiếu bản, nên nếu chỉ có badge thì người đã tắt kiểm tra
     (hoặc đang ở bản mới nhất) không còn cửa nào để đổi ý. */
  for (const id of ['update-badge', 'app-ver']) {
    const b = $(id);
    if (!b) continue;
    b.onclick = openUpdate;
    b.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openUpdate(); } };
  }
  $('upd-consent').onclick = toggleConsent;
  $('upd-ask-y').onclick = () => answer(true);
  $('upd-ask-n').onclick = () => answer(false);
  $('upd-x').onclick = closeUpdate;
  $('upd-pull').onclick = doPull;
  $('update').onclick = ev => { if (ev.target === $('update')) closeUpdate(); };
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && $('update').classList.contains('show')) {
      ev.stopPropagation();
      closeUpdate();
    }
  }, true);
}
