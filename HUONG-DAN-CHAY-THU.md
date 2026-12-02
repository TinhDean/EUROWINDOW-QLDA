# Hướng dẫn chạy thử một Block

Dành cho **Bộ phận hồ sơ (QA/QC)** và **Giám sát hiện trường**. Làm lần lượt từ bước 1 đến bước 9 là đi hết một Block, từ lúc nhập vị trí đến lúc Hoàn thành.

- Mỗi bước ghi rõ **ai làm** và **ở màn hình nào**.
- Hệ thống **không lưu file**. Biên bản đã ký, ảnh, CO/CQ, bản vẽ PDF bạn tự lưu ở thư mục riêng; trên web chỉ ghi số, ngày, người ký và trạng thái.

> **Khi bị chặn:** nếu một nút báo "Chưa đủ điều kiện", hệ thống sẽ liệt kê từng việc còn thiếu, kèm đường dẫn tới đúng chỗ cần làm. Làm xong việc đó rồi bấm lại.

Đăng nhập bằng tài khoản được Admin cấp, với vai trò Bộ phận hồ sơ hoặc Giám sát hiện trường. Chọn dự án ở góc trên trước khi làm.

---

## 1. Nhập vị trí — QA/QC

Vào **Dự án → Thêm hàng loạt**.

- Mỗi dòng gồm: Block, Tầng, Khu vực, Hạng mục, Mã sản phẩm, Số lượng.
  - Cột **Tầng** nhập được nhiều tầng một lúc: `1-10` (từ tầng 1 đến 10) hoặc `1,3,5`.
  - Cột **Khu vực** cũng vậy, ví dụ `B1,B2`.
- Có sẵn bảng trong Excel thì chép các ô rồi dán (Ctrl+V) vào ô bắt đầu của bảng.
- Bấm **Kiểm tra** để xem trước các mã vị trí sẽ tạo. Dòng lỗi được tô đỏ kèm lý do. Sau đó bấm **Xác nhận tạo … vị trí**.
- Nhập nhầm cả đợt thì vào mục **Lịch sử thêm vị trí** ở cùng trang và bấm **Hoàn tác**. Chỉ hoàn tác được khi các vị trí chưa có dữ liệu nghiệm thu.

## 2. Hồ sơ bản vẽ và vật liệu — QA/QC

Vào **Hồ sơ → Thêm hồ sơ**. Với mỗi hồ sơ (bản vẽ thi công, chỉ dẫn kỹ thuật, hồ sơ vật liệu):

1. **Ghi nhận đã ký**: ghi người ký và ngày ký.
2. **Trình duyệt**: ghi ngày trình, nơi nhận, số phiếu chuyển.
3. Khi có kết quả của tư vấn:
   - Mã A, B: bấm **Ghi nhận Đã ký duyệt**.
   - Mã C: bấm **Ghi nhận Bị trả về** và ghi ý kiến. Sau đó bấm **Lập revision mới** để làm lại.

Phiếu nghiệm thu chỉ chọn được bản vẽ **đã ký duyệt**.

## 3. Nghiệm thu vật liệu đầu vào — QA/QC

Vào **Hồ sơ nghiệm thu → Nghiệm thu vật liệu đầu vào → Tạo phiếu**.

1. Ghi nhà cung cấp, số phiếu giao hàng, các dòng vật tư (tên, mã, số lượng, số lô).
2. Ghi kết quả từng dòng: **Đạt** / **Không đạt**, kèm số lượng.
   - Không đạt thì chọn hướng xử lý: trả hàng, đổi hàng, cách ly.
3. Thêm hồ sơ vật liệu đã duyệt ở mục **Hồ sơ đối chiếu**, rồi **Kết luận phiếu**.
4. **Lập biên bản** → **In biên bản** → ký giấy → **Ghi nhận chữ ký** từng bên.

Ký đủ thì lô vật tư chuyển **Được dùng**. Danh sách mọi lô và tình trạng sử dụng xuất được ở **Báo cáo → Truy xuất lô vật tư**.

## 4. Checklist mẫu — QA/QC (trưởng bộ phận)

Vào **Danh mục → Checklist mẫu (theo dự án)**. Tạo checklist cho từng cặp *hạng mục × công đoạn*, ví dụ Cửa nhôm kính × Nghiệm thu nội bộ.

- Mỗi tiêu chí phải ghi **nguồn**: hồ sơ đã ký duyệt và điều mục.
- Hệ thống **không tự đặt dung sai**. Ô dung sai để trống thì người kiểm tra tự đánh giá Đạt / Không đạt.

## 5. Cập nhật hiện trường — Giám sát

Vào **Dự án → Vị trí sản phẩm**, lọc theo Block / tầng, bấm vào từng vị trí:

1. **Mặt bằng**: Đã có mặt bằng → Đạt điều kiện thi công. Nếu vướng thì chọn *Bị vướng/cấn* và ghi lý do.
2. **Thi công**: Đang thi công → Đã lắp đặt.
3. Bấm **Yêu cầu nghiệm thu nội bộ**.

## 6. Nghiệm thu nội bộ — QA/QC lập phiếu, Giám sát điền

1. **QA/QC**: vào **Nghiệm thu lắp đặt → Tạo phiếu**, chọn công đoạn *Nghiệm thu nội bộ*, chọn bản vẽ, rồi chọn các vị trí đang chờ.
2. **Giám sát**: mở phiếu, điền checklist cho từng vị trí (giá trị đo, Đạt / Không đạt, ghi chú). Tiêu chí nào không đạt thì bấm **Ghi lỗi**.
3. **QA/QC**: bấm **Kết luận Đạt** hoặc **Kết luận Không đạt**. Muốn kết luận Không đạt thì vị trí phải có ít nhất một lỗi đã ghi.

## 7. Khắc phục lỗi — QA/QC giao, Giám sát sửa

Vào **Quản lý lỗi**, mở từng lỗi:

1. **QA/QC**: ghi đơn vị chịu trách nhiệm, người xử lý, hạn, rồi bấm **Báo cáo & giao việc**.
2. **Giám sát**: bấm **Bắt đầu khắc phục**. Sửa xong thì bấm **Báo đã khắc phục** và ghi biện pháp.
3. **Giám sát**: mở lại phiếu nghiệm thu, bấm **Báo đã khắc phục vị trí**.
4. **QA/QC**:
   - Bấm **Kiểm tra lại** trên phiếu. Hệ thống tạo lần kiểm tra mới, lần cũ vẫn giữ nguyên.
   - Mở từng lỗi, bấm **Kiểm tra lại** (chọn Đạt) rồi **Đóng lỗi**.
   - Kết luận lần kiểm tra mới.

Lỗi **Nghiêm trọng** tự bật **Chặn trình tư vấn**. Lỗi đó chưa đóng thì vị trí không trình tư vấn được.

## 8. Biên bản và nghiệm thu tư vấn — QA/QC

1. Trên phiếu nội bộ: **Lập biên bản** → in → ký giấy → **Ghi nhận chữ ký** (người lập, người kiểm tra).
2. Tạo phiếu công đoạn *Nghiệm thu tư vấn giám sát* cho các vị trí đã đạt nội bộ, rồi bấm **Trình tư vấn**.
3. Ghi **Kết quả tư vấn** cho từng vị trí:
   - **Đạt**: vị trí chuyển *Đạt nghiệm thu TVGS*.
   - **Yêu cầu khắc phục**: trước hết ghi yêu cầu của tư vấn thành lỗi, chọn nguồn *Tư vấn giám sát*. Sửa như bước 7, kiểm tra lại, rồi bấm **Trình lại tư vấn**.
4. Lập biên bản tư vấn → ký đủ các bên. Vị trí chuyển **Hoàn thành**.

## 9. Xem kết quả — mọi người

- **Dashboard**:
  - Bấm vào bất kỳ con số nào để mở đúng danh sách tương ứng. Số trên Dashboard luôn khớp với danh sách.
  - Lọc được theo Block, tầng, hạng mục, khoảng ngày.
- **Báo cáo**: ma trận Block × tầng. Bấm vào một tầng để xem từng vị trí.
- **Xuất Excel**: mỗi danh sách đều có nút xuất. File xuất ra đúng danh sách đang lọc, có tiêu đề, dòng ghi bộ lọc và màu theo trạng thái.
- **In danh sách lỗi** để đưa đội thi công.

---

## Sửa khi ghi nhầm

| Trường hợp | Ai làm | Cách làm |
|---|---|---|
| Chọn nhầm trạng thái chất lượng | Admin dự án | Mở vị trí → **Sửa nhầm**, bắt buộc ghi lý do. Lịch sử giữ cả lần sai và lần sửa. |
| Ghi nhầm trạng thái hồ sơ | Admin dự án | Mở hồ sơ → **Sửa nhầm trạng thái**, ghi lý do |
| Ghi nhầm một lỗi | QA/QC trưởng bộ phận, Chỉ huy trưởng | Mở lỗi → **Huỷ lỗi ghi nhầm**, ghi lý do |
| Nhập nhầm cả đợt vị trí | QA/QC | **Thêm hàng loạt → Lịch sử thêm vị trí → Hoàn tác** |
| Hồ sơ đã ký nhưng sai | Người có quyền huỷ | **Huỷ revision** kèm lý do, rồi **Lập revision mới** |
