/* label-cache.js — W727: giữ lại ảnh chữ đã nạp lên card. Không chạm DOM/Three để test được bằng Node.
   Bỏ lọc thư mục là thư viện huỷ rồi dựng lại object của mọi note vừa hiện lại, và nạp lại từng ảnh chữ
   (canvas sRGB, đường nạp chậm của trình duyệt): hình đứng ~1 giây. Nên ảnh chữ không cho thư viện huỷ;
   đổi lại phải tự gọi sweep() khi tên note không còn, không thì bộ nhớ card phình dần. */
export function labelCache() {
  const kept = new Map();                        // chữ → Map(kiểu chữ → texture)
  return {
    take(text, style, make) {
      if (!kept.has(text)) kept.set(text, new Map());
      const styles = kept.get(text);
      if (!styles.has(style)) {
        const tex = make();
        tex.dispose = () => {};                  // chặn trên chính object này; hàm thật còn ở prototype
        styles.set(style, tex);
      }
      return styles.get(style);
    },
    sweep(live) {                                // live = Set chữ còn dùng
      for (const [text, styles] of kept) {
        if (live.has(text)) continue;
        kept.delete(text);
        // Trả hàm huỷ thật: nhãn cũ có thể còn vẽ thêm một khung, lúc thư viện gỡ nó thì card được dọn lần cuối
        for (const tex of styles.values()) { delete tex.dispose; tex.dispose(); }
      }
    },
  };
}
