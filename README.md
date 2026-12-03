# Shopping Hoàn Tiền

Webapp ưu tiên điện thoại, dùng GitHub Pages cho giao diện và Google Apps Script kết nối Google Sheets cho dữ liệu.

## Xem thử

Tại thư mục dự án, chạy `npm run dev` rồi mở `http://127.0.0.1:4173/`. Chọn **Dùng thử với dữ liệu mẫu**. Bạn có thể dán link, sao chép hoặc mở link sản phẩm, xem các trạng thái đơn, mở ví và gửi yêu cầu rút mẫu. Bản thử mô phỏng đăng nhập Google, thư đặt lại mật khẩu, đơn hàng và chuyển khoản.

## GitHub Pages

1. Đưa mã nguồn lên repository của bạn. Trong **Settings → Pages**, chọn **Deploy from a branch**, nhánh `main`, thư mục `/docs`.
2. Mở URL Pages, dùng đường dẫn đầy đủ có dấu `/` cuối. Đây là giá trị `SITE_URL` của Apps Script.
3. Khi Apps Script đã triển khai, điền URL kết thúc bằng `/exec` vào `apiUrl` trong `docs/config.js`, rồi đẩy bản cập nhật lên GitHub. Để trường này trống nếu muốn chạy bản dùng thử. Có thể điền `supportEmail` nếu có địa chỉ hỗ trợ.

[Hướng dẫn GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Google Apps Script và Sheets

1. Tạo dự án Apps Script độc lập. Thêm các tệp `Code.gs`, `Affiliate.gs`, `OAuth.gs` và `Attendance.gs` từ thư mục `apps-script`. Trong **Project Settings**, bật hiển thị tệp kê khai rồi cập nhật `appsscript.json`.
2. Trong **Script properties**, đặt `SITE_URL` bằng URL Pages có dấu `/` cuối. Nếu dùng Google Sheets có sẵn, đặt thêm `SPREADSHEET_ID` bằng ID sheet. Chạy hàm `setup` và cấp quyền. Nếu thiếu ID, script tạo một workbook mới và in URL vào nhật ký thực thi.
3. Chọn **Deploy → New deployment → Web app**, chạy dưới tài khoản sở hữu script và cấp truy cập **Anyone** cho web app. Giữ quyền của workbook ở chế độ riêng tư. Nếu quản trị viên Google Workspace chặn truy cập công khai, cần một tài khoản được cấp quyền triển khai kiểu này.
4. Sau khi điền URL `/exec` vào frontend, mở đúng URL Pages và thử đăng ký bằng tên người dùng, đăng nhập và xem đơn. Nếu nhập email khôi phục khi đăng ký, người dùng cần xác minh email trước khi đăng nhập. Trình duyệt cần đọc được phản hồi JSON sau chuyển hướng của Apps Script.

Khi cập nhật một Apps Script đang chạy từ trước, chạy `setupUsernames` trong trình soạn thảo trước khi tạo phiên bản triển khai mới. Hàm bổ sung cột `username` vào cuối tab `Users`. Tài khoản cũ dùng liên kết **Đăng nhập tài khoản cũ bằng email hoặc số điện thoại**, rồi chọn tên người dùng trong **Cài đặt tài khoản**. Tài khoản tạo bằng Google tiếp tục đăng nhập bằng Google.

Các khóa và mã bí mật chỉ nhập trong **Script properties**. `setup` tự tạo `APP_PEPPER`; giữ giá trị này ổn định để mật khẩu đã đăng ký tiếp tục hoạt động.

| Thuộc tính | Mục đích |
| --- | --- |
| `SHOPEE_APP_ID`, `SHOPEE_SECRET` | Tạo link Shopee thật, cho tài khoản được duyệt API và chiến dịch cashback |
| `CASHBACK_PERCENT` | Phần trăm hoa hồng chia cho người mua. Bản đầu mặc định 60% |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth Web Application. Đăng ký đúng `SITE_URL` ở phần Authorized redirect URIs |
| `TIKTOK_PROVIDER_URL`, `TIKTOK_PROVIDER_TOKEN` | URL và token của adapter từ mạng affiliate được cấp quyền chạy cashback TikTok Shop |
| `TIKTOK_LINK_HOSTS` | Danh sách host HTTPS riêng của mạng affiliate, phân cách bằng dấu phẩy nếu adapter trả link qua tên miền riêng |

Adapter TikTok nhận POST JSON `{ "url": "...", "tracking": "sht..." }` qua Bearer token và trả `{ "url": "https://...", "estimatedCommissionVnd": 12000 }`; trường ước tính tùy chọn. Adapter cần gắn nguyên mã `tracking` vào đơn và báo cáo đối soát. Cổng creator/seller thông thường cần được xác nhận quyền cashback trước khi sử dụng.

[Apps Script Web Apps](https://developers.google.com/apps-script/guides/web) · [Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server) · [Shopee Open API](https://open-api.affiliate.shopee.vn/explorer/v2)

## Đối soát và rút tiền

- Chạy `syncShopeePending` để đọc đơn Shopee trong 7 ngày gần nhất. Có thể chạy `installShopeeSync` một lần để bật đồng bộ mỗi 6 tiếng. Dữ liệu đồng bộ tự động là ước tính; tiền chỉ vào số dư sau bước đối soát.
- Trong tab **Reconciliation**, nhập dữ liệu đã kiểm tra từ báo cáo của sàn hoặc mạng affiliate. Dùng đúng mã theo dõi `tracking` do web tạo, mã đơn của sàn, ngày đặt và `commissionVnd` là hoa hồng VND thực nhận. Các trạng thái là `ordered`, `pending`, `approved` và `rejected`. Chạy `processReconciliation` và xem cột `imported`. Đánh dấu `approved` sau khi xác nhận đủ điều kiện chi. Khi nhập đợt điều chỉnh, thêm dòng mới.
- Tab **Cashouts** chứa các yêu cầu chờ chuyển khoản. Sau khi chuyển khoản thực tế hoặc quyết định từ chối, nhập mã yêu cầu và trạng thái `paid` hoặc `rejected` trong **Transfers**, kèm mã giao dịch ngân hàng nếu đã chi, rồi chạy `processTransfers`. Bản đầu dùng chuyển khoản do người vận hành thực hiện. Số dư được giữ ngay khi có yêu cầu và hoàn về số dư nếu yêu cầu được từ chối.
- Tab **Support** nhận yêu cầu từ ứng dụng. Nội dung điều khoản và bảo mật trong giao diện cần được cập nhật theo thông tin bên vận hành trước khi nhận người dùng thật.

## Điểm danh và vòng quay

- App tính ngày theo giờ Việt Nam. Mỗi ngày điểm danh được một lượt quay. Lượt chưa dùng được giữ lại. Mỗi mốc 10 ngày liên tiếp nhận một quà chuỗi. Bỏ qua một ngày thì chuỗi bắt đầu lại.
- Chỉnh ở tab **Phần thưởng** trong workbook đang dùng. Mỗi dòng cần một **Mã** khác nhau. Dùng `quay` cho phần thưởng quay và `chuoi_10` cho quà chuỗi. Mỗi vòng quay dùng các dòng đã bật cùng trọng số dương. Xác suất bằng trọng số chia cho tổng trọng số. Quà chuỗi dùng dòng `chuoi_10` đang bật đầu tiên.
- **Điểm** thuộc chương trình điểm danh và tách khỏi số dư hoàn tiền. Đối với voucher hoặc hiện vật, đặt tên quà, có thể để 0 điểm và cấp quà theo tab nhật ký **Attendance**. Đổi phần thưởng áp dụng cho lượt sau. Kết quả trước đó được lưu theo tên và điểm tại thời điểm nhận.
- Để nâng cấp workbook đã chạy, lưu mã mới rồi chạy `setupAttendance` trong Apps Script trước khi cập nhật phiên bản Web App. Hàm chỉ thêm và định dạng hai tab mới, giữ dữ liệu hiện có.

Phiên mới có hiệu lực 30 ngày. Trình duyệt lưu mã phiên và tên hiển thị để khôi phục đăng nhập và hiện lời chào khi mở lại. Đăng xuất hoặc đặt lại mật khẩu thu hồi phiên trên máy chủ khi kết nối khả dụng.

Chạy `npm test` để kiểm tra việc tạo link, mã theo dõi, phân quyền theo người dùng, đối soát và các giao dịch rút tiền.
