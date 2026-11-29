# EUROWINDOW QA/QC Document Management System

Ứng dụng web quản lý hồ sơ QA/QC thi công nhôm kính tại công trường.

| Thành phần | Công nghệ |
|---|---|
| Frontend | React 18 + TypeScript + Vite + Tailwind CSS + TanStack Query (`web/`) |
| Backend | Node.js + Express 5 + TypeScript + Prisma (`server/`) |
| Database | PostgreSQL 16 (Docker, cổng 5433) |
| File | Lưu đĩa cục bộ qua lớp `FileStorage` (`server/src/lib/storage.ts`), thay được bằng kho tương thích S3 |

## Chạy môi trường phát triển

```bash
npm run db:up                         # PostgreSQL trong Docker
npm run install:all
cd server && npx prisma migrate deploy && npm run db:seed && cd ..
# Khi nâng cấp từ bản cũ đã có hồ sơ: cd server && npx tsx prisma/backfill-documents.ts
npm run dev:server                    # API: http://localhost:4000
npm run dev:web                       # Web: http://localhost:5173
```

Tài khoản seed (đổi mật khẩu sau khi đăng nhập):

| Email | Vai trò ở dự án mẫu A, B, C | Mật khẩu |
|---|---|---|
| admin@eurowindow.local | Admin hệ thống | Admin@123 |
| gdda@eurowindow.local | Giám đốc dự án | Demo@1234 |
| cht@eurowindow.local | Chỉ huy trưởng | Demo@1234 |
| qaqc@eurowindow.local | Bộ phận hồ sơ (trưởng bộ phận) | Demo@1234 |
| gs@eurowindow.local | Giám sát hiện trường | Demo@1234 |

## Kiểm thử

```bash
npm test     # chạy trên schema "test" riêng; chỉ migrate + seed, không xoá dữ liệu
```

## Tiến độ theo kế hoạch triển khai

> **Không lưu file trong hệ thống (quyết định 29/11/2026):** hồ sơ, ảnh hiện trường, biên bản đã ký, CO/CQ, văn bản tư vấn do người dùng tự lưu bên ngoài — web chỉ quản lý trạng thái và số liệu. Đã gỡ API/giao diện file đính kèm và mọi điều kiện "bắt buộc đính file"; server từ chối file gửi kèm (400). Vẫn giữ: xuất Excel (định dạng sẵn: tiêu đề, bộ lọc ghi bằng tên, ô trạng thái tô màu, dòng tổng cộng, khổ in A4 ngang), trang in biên bản HTML. **Thêm vị trí hàng loạt nhập trực tiếp trên web** (gõ hoặc dán từ Excel, tầng "1-10", khu vực "B1,B2") thay cho tải file Excel lên — vẫn có kiểm tra, xác nhận, hoàn tác.

- [x] **Giai đoạn 1** — Khung giao diện, đăng nhập JWT, năm vai trò và phân quyền theo dự án (ma trận mặc định + điều chỉnh theo thành viên), nhật ký thao tác chỉ ghi thêm, lịch sử chuyển trạng thái, dự án/Block/tầng/khu vực/mã sản phẩm/vị trí, nhập Excel (mẫu → xem trước → xác nhận → hoàn tác), danh mục (đã dùng thì chỉ ngừng sử dụng), lưu file có kiểm tra quyền, chụp ảnh trên điện thoại kèm GPS và nén ảnh.
- [x] **Giai đoạn 2** — Hồ sơ và revision; bảy trạng thái (Chưa ký, Đã ký, Trình duyệt, Đã ký duyệt, Bị trả về, Đã thay thế, Đã huỷ) với bảng chuyển trạng thái kiểm tra ở backend (`server/src/lib/documentWorkflow.ts`); bảng mã duyệt theo dự án ánh xạ về nhóm A/B/C; tự chuyển revision cũ sang Đã thay thế khi bản mới được ký duyệt; bản ghi chữ ký; file kèm từng bước và xem trước PDF; sửa nhầm (Admin) khôi phục đúng revision bị thay thế; cảnh báo chờ ký/chờ duyệt theo ngưỡng dự án; thông báo; hàm `assertReferenceableVersion` để phiếu nghiệm thu chỉ tham chiếu revision Đã ký duyệt (dùng ở giai đoạn 3–4).
- [x] **Giai đoạn 3** — Nghiệm thu vật liệu đầu vào: phiếu nhiều dòng vật tư (số lượng giao/đạt/không đạt, mã lô); ba trạng thái tách biệt (kiểm tra, ký biên bản, tư vấn); người kiểm tra xác nhận từng kết quả, hệ thống chỉ gợi ý kết luận (`server/src/lib/materialWorkflow.ts`); hướng xử lý phần không đạt (trả, đổi, cách ly, chấp nhận có điều kiện) do đúng vai trò xác nhận; chỉ tham chiếu hồ sơ Đã ký duyệt, ghim revision; lập và in biên bản, ghi nhận chữ ký theo vai trò bắt buộc của dự án; điều kiện lô được phép sử dụng; tra cứu theo mã lô; CO/CQ gắn theo dòng vật tư.
- [x] **Giai đoạn 4** — Nghiệm thu lắp đặt: checklist mẫu theo hạng mục × công đoạn có phiên bản, mỗi tiêu chí bắt buộc nguồn (hồ sơ đã duyệt + điều mục), không có dung sai mặc định, chỉ gợi ý theo dung sai đã nhập (`server/src/lib/installationWorkflow.ts`); phiếu theo công đoạn cho một hoặc nhiều vị trí; mỗi lần kiểm tra là một bản ghi riêng; giá trị đo, ảnh theo tiêu chí (chụp từ điện thoại); khắc phục có ảnh sau khắc phục → kiểm tra lại; bảng chuyển trạng thái chất lượng mục 6.8; trình tư vấn, kết quả tư vấn kèm biên bản, trình lại; biên bản nội bộ / tư vấn và trạng thái ký của vị trí; tỷ lệ đạt lần đầu; checklist mẫu cho dự án A (`prisma/sample-checklists.ts`).
- [x] **Giai đoạn 5** — Quản lý lỗi và khắc phục: lỗi gắn vị trí và lần kiểm tra, mức độ, loại, nguồn (nội bộ / tư vấn / chủ đầu tư / lô nghi vấn), hạn khắc phục mặc định theo mức độ của dự án, bảng chuyển trạng thái mục 7.3 (`server/src/lib/defectWorkflow.ts`), lịch sử kiểm tra lại, quá hạn + thông báo, tạo hàng loạt, chặn trình tư vấn khi còn lỗi chặn chưa đóng; nối vào nghiệm thu lắp đặt (Không đạt cần lỗi; báo khắc phục cần lỗi ở Chờ kiểm tra lại; lần kiểm tra lại Đạt cần lỗi lần trước đã khắc phục; tư vấn yêu cầu sửa ghi thành lỗi nguồn tư vấn); in danh sách lỗi theo đội / tầng; thống kê lỗi.
- [x] **Giai đoạn 6** — Dashboard có bộ lọc Block / tầng / hạng mục / khoảng ngày (đồng bộ trên URL); bảy nhóm tiến độ vị trí, mỗi nhóm là đúng một điều kiện truy vấn dùng chung cho Dashboard và danh sách (`server/src/lib/progress.ts`) nên số luôn khớp khi bấm vào; biểu đồ SVG/CSS nhẹ (không thư viện); ma trận Block × tầng và lưới vị trí từng tầng; tỷ lệ đạt lần đầu / sau khắc phục / vật liệu; xuất Excel mọi danh sách theo bộ lọc, báo cáo tổng hợp theo Block–tầng, truy xuất lô (tạo khi tải, không lưu trên server); in biên bản nghiệm thu lắp đặt dạng HTML A4 (cần PDF thì dùng "Lưu thành PDF" của trình duyệt — không sinh PDF ở server); bộ lọc đã lưu theo người dùng.
- [ ] Giai đoạn 7 — Kiểm thử toàn luồng, hiệu năng, backup

## Quy ước

- Mọi bảng nghiệp vụ có `projectId`, `createdAt/createdById`, `updatedAt/updatedById`, cờ huỷ `voidedAt/voidReason`.
- Quy tắc chuyển trạng thái và phân quyền được kiểm tra ở backend; giao diện chỉ ẩn/hiện nút.
- Hệ thống không chứa dung sai hay tiêu chuẩn kỹ thuật mặc định.
- Bảng thêm vị trí hàng loạt (tab Dự án → Thêm hàng loạt): cột `SL` tạo nhiều vị trí đánh số tiếp; cột nâng cao `STT bắt đầu` đặt số thứ tự cụ thể; `Mã vị trí riêng` ghi đè quy tắc đặt mã; tầng `1-10` / `1,3,5` và khu vực `B1,B2` tự trải ra từng vị trí.

## Dữ liệu mẫu

`npm run db:seed` tạo ba dự án mẫu **A** (Tòa văn phòng: 2 Block × 5 tầng), **B** (Chung cư: 1 Block × 4 tầng), **C** (Khách sạn: 1 Block × 3 tầng).

- Block và tầng đánh số; mỗi tầng có 9 phòng: B1, B2, B3, A1, C1, B4, B5, B6, A2.
- Mã sản phẩm: `D1` cửa đi, `S1` cửa sổ, `VK1` vách kính, `LC1` lan can kính. Mỗi phòng có 1 cửa đi và 2 cửa sổ; phòng A có thêm vách kính, phòng C có thêm lan can.
- **Dữ liệu theo luồng nghiệp vụ** cho dự án A (`prisma/sample-workflow.ts`, chạy qua chính API): hồ sơ đủ trạng thái, 3 phiếu vật liệu, phiếu lắp đặt và lỗi ở mọi trạng thái (Hoàn thành, chờ TVGS, TVGS yêu cầu sửa, không đạt, chờ kiểm tra lại, lỗi quá hạn, lỗi nghiêm trọng chặn trình tư vấn, lỗi hàng loạt). Chỉ chạy khi dự án A chưa có lỗi. Đặt `SKIP_SAMPLE_WORKFLOW=1` để bỏ qua.
- Mặt bằng / thi công có tiến độ mẫu (`prisma/sample-progress.ts`); trạng thái chất lượng và biên bản chỉ sinh ra từ phiếu nghiệm thu thật.
- Mã vị trí theo quy tắc `BL{block}-{floor}-{area}-{product}-{seq:2}`, ví dụ `BL1-T05-B1-D1-01` = Block 1 · Tầng 5 · Phòng B1 · cửa đi D1 · số 01.
