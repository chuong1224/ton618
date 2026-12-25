/* folder-filter.js — W03: phép tính thuần cho bộ lọc thư mục cấp một của vault.
   Không chạm DOM/Three để test được bằng Node. Quy ước field `folder` của /graph-data:
   note/file ở gốc vault = "/", tag = "" (tag không thuộc thư mục nào). */

export const ROOT_FOLDER = '/';

const idOf = x => (typeof x === 'object' && x !== null) ? x.id : x;

export function topFolder(node) {
  const f = node.folder || '';
  return f === ROOT_FOLDER ? ROOT_FOLDER : f.split('/')[0];
}

/* [[thư mục, số note]] — nhiều note trước, gốc vault luôn đứng cuối. */
export function folderCounts(nodes) {
  const m = new Map();
  nodes.forEach(n => {
    if (n.kind !== 'note') return;
    const f = topFolder(n);
    m.set(f, (m.get(f) || 0) + 1);
  });
  return [...m.entries()].sort((a, b) =>
    (a[0] === ROOT_FOLDER) - (b[0] === ROOT_FOLDER) || b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

/* Tập id được hiện khi chọn `folder`; null = không lọc. Tag đi theo note: chỉ hiện tag
   mà ít nhất một note trong thư mục đang mang, không để tag lơ lửng một mình. */
export function shownIds(data, folder) {
  if (!folder) return null;
  const kind = new Map(data.nodes.map(n => [n.id, n.kind]));
  const ids = new Set();
  data.nodes.forEach(n => { if (n.kind !== 'tag' && topFolder(n) === folder) ids.add(n.id); });
  const tags = [];
  data.links.forEach(l => {
    const s = idOf(l.source), t = idOf(l.target);
    if (kind.get(t) === 'tag' && ids.has(s)) tags.push(t);
    if (kind.get(s) === 'tag' && ids.has(t)) tags.push(s);
  });
  tags.forEach(id => ids.add(id));
  return ids;
}
