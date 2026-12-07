# DuoStreak Web
Hello
Ứng dụng web chạy local (Node.js thuần, không phụ thuộc thư viện npm bên ngoài) giúp quản lý tài khoản Duolingo Web nhanh chóng qua `jwt_token`:

- **🔥 Giữ Streak 1-Click**: Kiểm tra trạng thái streak hôm nay và hoàn thành nhanh 1–5 bài luyện tập (`GLOBAL_PRACTICE`), tự bỏ qua nếu hôm nay đã hoàn thành.
- **⚡ Tự Hồi Năng Lượng / Tim Free (0 Gems)**: Tự động chạy phiên hồi phục miễn phí để nạp đầy lại Tim / Năng lượng mà không tiêu tốn Gems.
- **🌐 Đổi Khóa Học Nhanh (1-Click)**: Hiển thị toàn bộ khóa học đã đăng ký trong tài khoản để chuyển đổi 1-click, kèm các phím tắt ngôn ngữ phổ biến (`vi → en`, `en → fr`, `en → es`, `en → ja`, `en → ko`, `en → zh`) và form nhập cặp ngôn ngữ tùy chọn.
- **🚀 Chạy Farm XP & Leo Top BXH**: Chạy cày XP liên tục ở chế độ nền (hỗ trợ cả **Luyện tập chuẩn** cho mọi khóa học và **Truyện nhanh Story** tốc độ cao với cơ chế tự động fallback), hiển thị trực tiếp tiến độ `%`, tốc độ `XP/phút`, tự hồi năng lượng khi cạn và tự nghỉ khi gặp Rate Limit (`429`).

## Yêu cầu

- Node.js 18 trở lên (đã kiểm tra với Node.js v26)

## Cách chạy

1. Mở terminal tại thư mục dự án và chạy:

```bash
npm start
```

2. Mở trình duyệt tại:

```text
http://127.0.0.1:3000
```

## Cách lấy `jwt_token` từ Duolingo Web

1. Đăng nhập tài khoản tại [https://www.duolingo.com](https://www.duolingo.com).
2. Nhấn `F12` để mở DevTools.
3. Chuyển sang tab **Application** (Chrome/Edge) hoặc **Storage** (Firefox).
4. Vào mục **Cookies** → `https://www.duolingo.com`.
5. Tìm cookie tên `jwt_token` và copy toàn bộ cột **Value**, sau đó dán vào giao diện web app.

> Nếu `jwt_token` không phải `HttpOnly`, bạn cũng có thể dùng đoạn lệnh Console tích hợp sẵn trong phần hướng dẫn trên giao diện web.

## Chạy kiểm thử (Tests)

```bash
npm test
```

## Lưu ý bảo mật & Điều khoản sử dụng

- Server chỉ lắng nghe tại `127.0.0.1` và lưu cấu hình cục bộ trong `data/store.json` (đã được ignore bởi `.gitignore`).
- Token của bạn chỉ được gửi trực tiếp từ máy bạn tới `https://www.duolingo.com` và `https://stories.duolingo.com`.
- Việc gọi API tự động hoàn thành bài học / cày XP có thể vi phạm Điều khoản sử dụng (Terms of Service) của Duolingo hoặc kích hoạt giới hạn tần suất nếu lạm dụng tốc độ quá cao; hãy ưu tiên mức tốc độ **An toàn** hoặc **Cân bằng**.