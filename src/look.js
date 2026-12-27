/* look.js — màu cho cảnh 3D. Mọi màu của giao diện và bầu trời khai MỘT chỗ: khối :root ở đầu style.css. File này
   chỉ đọc ra cho Three.js. Màu từng nhóm note là dữ liệu, nằm ở TAG_COLORS trong build_graph_data.py. */
const root = getComputedStyle(document.documentElement);
export const hue = name => root.getPropertyValue('--' + name).trim();
export const COLORS = { read: hue('accent'), search: hue('yellow'), edit: hue('hot') };   // theo thao tác của agent
