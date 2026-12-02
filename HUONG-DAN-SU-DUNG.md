# Hệ thống quản lý hồ sơ QA/QC nhôm kính EUROWINDOW — Hướng dẫn sử dụng

Tài liệu này dành cho mọi người dùng hệ thống: Ban giám đốc dự án, Chỉ huy trưởng, Bộ phận hồ sơ (QA/QC), Giám sát hiện trường và người quản trị.

- Phần 1–4: hệ thống làm gì, các khái niệm và trạng thái (ai cũng nên đọc).
- Phần 5–6: mỗi vai trò làm việc gì, ở đâu.
- Phần 7: hướng dẫn từng màn hình.
- Phần 8–10: sửa khi ghi nhầm, câu hỏi thường gặp, sao lưu.

Muốn chạy thử nhanh một Block từ đầu đến cuối thì xem thêm [HUONG-DAN-CHAY-THU.md](HUONG-DAN-CHAY-THU.md).

---

## 1. Hệ thống dùng để làm gì

Theo dõi **chất lượng thi công nhôm kính đến từng vị trí sản phẩm** (từng cửa, từng ô vách, từng đoạn lan can) tại công trường, từ lúc có mặt bằng đến lúc tư vấn giám sát nghiệm thu và ký đủ biên bản.

Hệ thống trả lời được các câu hỏi:

- Vị trí này đang ở bước nào? Ai làm bước cuối, vào ngày nào?
- Tầng này, Block này còn bao nhiêu vị trí chưa nghiệm thu, bao nhiêu đang khắc phục?
- Bản vẽ nào đã được duyệt và còn hiệu lực? Phiếu nghiệm thu nào đang dùng revision nào?
- Lô vật tư này đã được phép đưa vào thi công chưa?
- Lỗi nào đang mở, ai đang xử lý, lỗi nào đã quá hạn?

**Hệ thống không lưu file.** Biên bản đã ký, ảnh hiện trường, CO/CQ, bản vẽ PDF, văn bản của tư vấn được lưu ở thư mục riêng của công ty. Trên web chỉ ghi **số liệu, trạng thái, ngày, người ký và số hiệu văn bản**. Biên bản được in từ web, ký giấy, rồi ghi nhận chữ ký trở lại trên web.

**Hệ thống không tự đặt tiêu chuẩn kỹ thuật.** Dung sai, tiêu chí nghiệm thu và hạn khắc phục đều do dự án nhập. Không nhập thì hệ thống để trống chứ không tự lấy giá trị mặc định.

---

## 2. Các khái niệm chính

| Khái niệm | Giải thích |
|---|---|
| **Dự án** | Một công trình. Mỗi người chỉ thấy những dự án mình được gán, với vai trò riêng ở từng dự án. |
| **Block → Tầng → Khu vực** | Cấu trúc công trình. Khu vực là phòng, căn hộ hoặc trục, ví dụ B1, B2. |
| **Hạng mục** | Cửa nhôm kính, vách kính, vách stick, lan can kính, hạng mục khác. |
| **Mã sản phẩm** | Loại sản phẩm theo bản vẽ, ví dụ D1, D2, S1. Mỗi mã thuộc một hạng mục. |
| **Vị trí sản phẩm** | Một sản phẩm cụ thể tại một chỗ, ví dụ `BL1-T05-B1-D1-01`. Đây là đơn vị nhỏ nhất được theo dõi. Mã được tạo tự động theo **quy tắc đặt mã** của dự án. |
| **Hồ sơ và revision** | Bản vẽ, biện pháp, hồ sơ vật liệu, chỉ dẫn kỹ thuật… Mỗi lần sửa là một revision mới (Rev.00, Rev.01…). |
| **Phiếu nghiệm thu vật liệu** | Kiểm tra một lần giao hàng gồm nhiều dòng vật tư, có số lô. |
| **Phiếu nghiệm thu lắp đặt** | Kiểm tra một công đoạn (mặt bằng, lắp khung, hoàn thiện, nội bộ, tư vấn) cho một hoặc nhiều vị trí. |
| **Lần kiểm tra** | Mỗi lần kiểm tra một vị trí là một bản ghi riêng. Kiểm tra lại sẽ tạo lần 2, lần 3; **lần cũ không bị ghi đè**. |
| **Checklist mẫu** | Danh sách tiêu chí cho cặp *hạng mục × công đoạn*. Mỗi tiêu chí phải ghi nguồn: hồ sơ đã duyệt và điều mục. |
| **Lỗi** | Một khiếm khuyết gắn với vị trí (và với lần kiểm tra, nếu có). Có mức độ, loại, nguồn phát hiện, người xử lý, hạn. |
| **Biên bản và chữ ký** | Lập biên bản trên web, in ra, ký giấy, rồi ghi nhận từng chữ ký (ai ký, vai trò gì, ngày nào). Ký đủ các vai trò bắt buộc thì biên bản thành *Đã ký đủ*. |
| **Lịch sử, nhật ký** | Mọi lần chuyển trạng thái đều được lưu kèm người làm, vai trò, thời điểm, ghi chú. Không ai xoá được lịch sử. |

---

## 3. Luồng nghiệp vụ tổng thể

```
 CHUẨN BỊ                         HIỆN TRƯỜNG                      NGHIỆM THU
 ────────                         ───────────                      ──────────
 Cấu trúc dự án, vị trí    ┐
 Hồ sơ → ký → trình → duyệt├──►  Mặt bằng: có / vướng / đạt ĐK
 Nghiệm thu vật liệu → lô  │     Thi công: đang thi công → đã lắp
   được dùng               │              │
 Checklist mẫu             ┘              ▼
                                  Yêu cầu nghiệm thu nội bộ
                                          │
                                          ▼
                       ┌──── Nghiệm thu nội bộ (checklist từng vị trí) ────┐
                       │                                                   │
                  Không đạt                                               Đạt
                       │                                                   │
                Ghi lỗi → giao việc → khắc phục                 Biên bản nội bộ → ký
                → báo đã khắc phục → kiểm tra lại ─────► Đạt               │
                                                                           ▼
                                                     Trình tư vấn giám sát (TVGS)
                                                     │                       │
                                         TVGS yêu cầu khắc phục            TVGS đạt
                                         → ghi lỗi nguồn TVGS                │
                                         → khắc phục → kiểm tra lại   Biên bản TVGS → ký đủ
                                         → trình lại                         │
                                                                             ▼
                                                                       HOÀN THÀNH
```

---

## 4. Các trạng thái

### 4.1. Hồ sơ (revision)

| Trạng thái | Ý nghĩa | Chuyển tiếp |
|---|---|---|
| Chưa ký | Mới lập | → Đã ký |
| Đã ký | Đã ký nội bộ | → Trình duyệt |
| Trình duyệt | Đã gửi tư vấn hoặc chủ đầu tư | → Đã ký duyệt (mã A, B) hoặc Bị trả về (mã C) |
| **Đã ký duyệt** | Có hiệu lực. **Chỉ revision ở trạng thái này mới được dùng làm căn cứ nghiệm thu.** | → Đã thay thế khi revision mới được duyệt |
| Bị trả về | Cần làm lại | Lập revision mới |
| Đã thay thế | Đã có revision mới thay thế | — |
| Đã huỷ | Huỷ kèm lý do | — |

Mã duyệt (A, B, C…) do từng dự án tự đặt trong thẻ mã duyệt, và mỗi mã ánh xạ về một trong ba nhóm: A Duyệt, B Duyệt kèm ý kiến, C Không duyệt.

Hồ sơ chờ ký hoặc chờ duyệt quá số ngày cấu hình của dự án sẽ được tô cảnh báo.

### 4.2. Nghiệm thu vật liệu

Mỗi phiếu có **ba trạng thái tách biệt**:

- **Kiểm tra**: Chưa kiểm tra / Đang kiểm tra / Đạt / Đạt một phần / Không đạt / Chờ bổ sung hồ sơ / Chờ xử lý.
- **Ký biên bản**: Chưa lập / Đã lập chưa ký / Đã ký một phần / Đã ký đủ.
- **Tư vấn**: Chưa trình / Đã trình / Tư vấn xác nhận đạt / Tư vấn không chấp nhận.

Phần vật tư không đạt có 4 **hướng xử lý**. Mỗi hướng phải được đúng vai trò xác nhận:

| Hướng xử lý | Ai xác nhận |
|---|---|
| Trả hàng, Đổi hàng | Chỉ huy trưởng, Giám đốc dự án |
| Cách ly | QA/QC, Giám đốc dự án |
| Chấp nhận có điều kiện | Chỉ Giám đốc dự án |

**Lô được phép sử dụng** khi phiếu được kết luận Đạt hoặc Đạt một phần và biên bản đã ký đủ. Nếu dự án bật tuỳ chọn *Lô vật tư cần tư vấn xác nhận* thì còn cần tư vấn xác nhận đạt.

### 4.3. Vị trí sản phẩm

Mỗi vị trí có **bốn nhóm trạng thái** riêng:

| Nhóm | Các giá trị | Ai cập nhật |
|---|---|---|
| Mặt bằng | Chưa có mặt bằng, Đã có mặt bằng, Bị vướng/cấn, Đạt điều kiện thi công, Chờ xử lý | Giám sát, CHT, QA/QC |
| Thi công | Chưa có mặt bằng, Đã có mặt bằng, Bị vướng/cấn, Đạt điều kiện thi công, Đang thi công, Đã lắp đặt | Giám sát, CHT, QA/QC |
| Chất lượng | Chưa kiểm tra → Chờ nghiệm thu nội bộ → Không đạt - cần khắc phục ↔ Đã khắc phục - chờ kiểm tra lại → Đạt nội bộ → Đã trình TVGS → (Tư vấn yêu cầu khắc phục) → Đạt nghiệm thu TVGS | **Tự động** theo kết quả phiếu nghiệm thu |
| Biên bản | Chưa lập, Đã lập chưa ký, Đã ký nội bộ, Đã ký đủ các bên | **Tự động** theo chữ ký trên biên bản |

Không ai được chọn tay trạng thái chất lượng hay biên bản. Hai nhóm này chỉ thay đổi khi làm đúng các bước nghiệm thu.

Dashboard gộp các nhóm trên thành **7 nhóm tiến độ**. Mỗi vị trí thuộc đúng một nhóm:

| Nhóm tiến độ | Khi nào |
|---|---|
| Chưa có mặt bằng | Chưa vào nghiệm thu, mặt bằng chưa có |
| Vướng / chờ xử lý mặt bằng | Chưa vào nghiệm thu, mặt bằng bị vướng hoặc chờ xử lý |
| Có mặt bằng / đang thi công | Chưa vào nghiệm thu, đã có mặt bằng hoặc đang thi công |
| Đã lắp – chờ nghiệm thu | Đã lắp xong, chưa kiểm tra hoặc đang chờ nghiệm thu nội bộ |
| Không đạt / đang khắc phục | Đang trong vòng khắc phục (nội bộ hoặc tư vấn yêu cầu) |
| Đạt nội bộ / đang nghiệm thu TVGS | Đã đạt nội bộ, đang trình hoặc đã đạt TVGS nhưng chưa ký đủ |
| **Hoàn thành** | Đã lắp + Đạt TVGS + Đã ký đủ các bên |

### 4.4. Lỗi

```
Mới phát hiện → Đã báo cáo → Đang khắc phục → Chờ kiểm tra lại → Đã khắc phục → Đóng lỗi
                                    ▲                │
                                    └── kiểm tra lại Không đạt
(Từ bất kỳ bước nào trước khi đóng: Huỷ — chỉ khi ghi nhầm, bắt buộc ghi lý do)
```

- **Mức độ**: Nghiêm trọng / Lớn / Nhỏ.
- **Nguồn phát hiện**: Nội bộ / Tư vấn giám sát / Chủ đầu tư / Lô vật tư nghi vấn.
- **Hạn khắc phục**: tự điền theo số ngày dự án cấu hình cho từng mức độ, và sửa được.
- **Quá hạn**: lỗi chưa khắc phục xong mà đã qua hạn. Hệ thống kiểm tra mỗi giờ và gửi thông báo.
- Chỉ đi tới *Đã khắc phục* được qua bước **QA/QC kiểm tra lại Đạt**. Đội thi công tự báo sửa xong là chưa đủ.

### 4.5. Các quy tắc chặn quan trọng

Hệ thống chặn các thao tác sau ở máy chủ. Khi bị chặn, màn hình liệt kê điều kiện còn thiếu, kèm đường dẫn tới chỗ cần làm.

- Phiếu nghiệm thu lắp đặt phải chọn **bản vẽ Đã ký duyệt**. Nếu bản vẽ bị thay thế trong lúc kiểm tra thì không kết luận Đạt được.
- Chưa có **checklist mẫu** cho công đoạn thì không lập được phiếu.
- Muốn **Yêu cầu nghiệm thu nội bộ**, vị trí phải ở trạng thái *Đã lắp đặt*. Muốn *Đang thi công* hay *Đã lắp đặt*, mặt bằng phải *Đạt điều kiện thi công*.
- Vị trí đã vào nghiệm thu thì không đổi được trạng thái mặt bằng hay thi công nữa.
- Kết luận **Đạt** cần: checklist điền đủ, các tiêu chí bắt buộc đạt, và các lỗi của lần trước đã được kiểm tra lại đạt.
- Kết luận **Không đạt** cần có ít nhất một lỗi được ghi cho lần kiểm tra đó.
- **Báo đã khắc phục vị trí** cần mọi lỗi của lần kiểm tra đó ở *Chờ kiểm tra lại*.
- Vị trí còn **lỗi Nghiêm trọng** (hoặc lỗi được bật *Chặn trình tư vấn*) chưa đóng thì không trình tư vấn được.
- Tư vấn yêu cầu khắc phục thì phải ghi yêu cầu đó thành lỗi nguồn *Tư vấn giám sát* trước khi ghi kết quả.
- Hai người cùng thao tác trên một bản ghi: người bấm sau nhận thông báo *"vừa được người khác cập nhật"* và phải tải lại trang. Hệ thống không bao giờ ghi trùng.

---

## 5. Vai trò và quyền

Mỗi người có **một vai trò ở mỗi dự án**. Admin dự án có thể điều chỉnh từng quyền cho từng thành viên trong tab **Dự án → Thành viên & phân quyền**.

| Việc | Admin dự án | Giám đốc DA | Chỉ huy trưởng | QA/QC | Giám sát |
|---|:-:|:-:|:-:|:-:|:-:|
| Xem dữ liệu, Dashboard, báo cáo, xuất Excel | ✓ | ✓ | ✓ | ✓ | ✓ |
| Tạo / sửa hồ sơ, ghi trình và duyệt | ✓ | | | ✓ | |
| Ghi nhận chữ ký | ✓ | ✓ | ✓ | ✓ | |
| Cấu trúc dự án, thêm vị trí | ✓ | | | ✓ | |
| Checklist mẫu, danh mục | ✓ | | | trưởng BP | |
| Cập nhật mặt bằng / thi công | ✓ | | ✓ | ✓ | ✓ |
| Lập phiếu nghiệm thu, biên bản, trình tư vấn | ✓ | | | ✓ | |
| Điền checklist, giá trị đo | ✓ | | | ✓ | ✓ |
| **Kết luận Đạt / Không đạt** | ✓ | | | ✓ | |
| Ghi lỗi | ✓ | | ✓ | ✓ | ✓ |
| Báo cáo và giao lỗi (người xử lý, hạn) | ✓ | | ✓ | ✓ | |
| Cập nhật khắc phục, báo đã khắc phục | ✓ | | ✓ | ✓ | ✓ |
| **Kiểm tra lại lỗi, đóng lỗi** | ✓ | | | ✓ | |
| Huỷ lỗi ghi nhầm | ✓ | | ✓ | trưởng BP | |
| Xác nhận trả hàng / đổi hàng | ✓ | ✓ | ✓ | | |
| Xác nhận cách ly | ✓ | ✓ | | ✓ | |
| Chấp nhận vật tư có điều kiện | ✓ | ✓ | | | |
| Huỷ bản ghi đã ký | ✓ | ✓ | ✓ | | |
| Xoá bản ghi chưa ký | ✓ | | | của mình | của mình |
| Sửa nhầm trạng thái | ✓ | | | | |
| Thông tin dự án, ngưỡng cảnh báo, thành viên | ✓ | | | | |

*Trưởng BP*: chỉ thành viên được đánh dấu là trưởng bộ phận. *Của mình*: chỉ bản ghi do chính người đó tạo.

Nút nào không có quyền thì bị ẩn. Máy chủ cũng kiểm tra lại quyền, nên gọi trực tiếp từ bên ngoài cũng không vượt quyền được.

---

## 6. Hướng dẫn theo vai trò

### 6.1. Quản trị hệ thống (Admin)

Phụ trách tài khoản và khởi tạo dự án. Thường là phòng IT hoặc trưởng bộ phận hồ sơ.

1. **Người dùng**: tạo tài khoản, đặt lại mật khẩu, khoá tài khoản người nghỉ việc. Lịch sử của tài khoản bị khoá vẫn được giữ.
2. **Cài đặt → Danh sách dự án → Tạo dự án**.
3. **Danh mục**: hạng mục, loại hồ sơ, loại vật tư, đơn vị tính, loại lỗi, mức độ lỗi, đơn vị (chủ đầu tư, tư vấn, nhà cung cấp, đội thi công).
   - Mục đã được dùng thì chỉ **ngừng sử dụng** được, không xoá được, để dữ liệu cũ không bị hỏng.
4. Gán người vào dự án (xem 6.2).
5. Phụ trách sao lưu dữ liệu (phần 10).

### 6.2. Admin dự án

Có toàn quyền trong dự án. Thường là trưởng bộ phận hồ sơ hoặc người được Giám đốc dự án giao.

**Khi bắt đầu dự án** (vào **Dự án**):

1. **Thông tin dự án**:
   - Thông tin chung: mã, tên, chủ đầu tư, tổng thầu, nhà thầu nhôm kính, tư vấn giám sát, ngày bắt đầu và kết thúc, tiêu chuẩn áp dụng.
   - **Quy tắc đặt mã vị trí**, ví dụ `BL{block}-{floor}-{area}-{product}-{seq:2}` cho ra `BL1-T05-B1-D1-01`. Nên chốt quy tắc trước khi thêm vị trí.
   - **Ngưỡng cảnh báo** chờ ký, chờ duyệt (số ngày).
   - **Hạn khắc phục lỗi mặc định** theo từng mức độ (số ngày).
   - **Vai trò ký bắt buộc**: cho biên bản vật liệu, và cho biên bản lắp đặt nội bộ / TVGS.
   - Tuỳ chọn *Lô vật tư cần tư vấn xác nhận*.
2. **Thành viên & phân quyền**:
   - Thêm người và chọn vai trò.
   - Đánh dấu trưởng bộ phận cho QA/QC.
   - Khi cần thì chỉnh từng quyền riêng cho từng người.
3. **Cấu trúc**: Block, tầng, khu vực. Phần này cũng tự tạo khi thêm vị trí hàng loạt.
4. **Mã sản phẩm**: D1, S1… kèm hạng mục.
5. Thẻ **Mã duyệt**: bảng mã duyệt của tư vấn dự án này, ánh xạ về A, B hoặc C.

**Trong quá trình làm**: xử lý các trường hợp ghi nhầm (phần 8) và xem **Nhật ký thao tác**.

### 6.3. Giám đốc dự án

Theo dõi tổng thể và ra quyết định. Ít nhập liệu.

- **Hằng ngày, xem Dashboard**:
  - Tiến độ theo 7 nhóm và theo Block.
  - Lỗi đang mở, quá hạn, nghiêm trọng.
  - Hồ sơ chờ ký hoặc chờ duyệt quá hạn.
  - Tỷ lệ đạt lần đầu.
  - Bấm vào bất kỳ con số nào để mở danh sách chi tiết. Số trên Dashboard luôn khớp với danh sách.
- **Báo cáo**: ma trận Block × tầng; xuất Excel báo cáo tổng hợp để họp giao ban.
- **Quyết định về vật tư không đạt**: là người duy nhất xác nhận được *Chấp nhận có điều kiện*; ngoài ra xác nhận được trả hàng, đổi hàng, cách ly. Vào **Nghiệm thu vật liệu → mở phiếu → Hướng xử lý → Xác nhận**.
- **Ghi nhận chữ ký** khi Giám đốc ký biên bản hoặc hồ sơ.
- **Huỷ bản ghi đã ký** khi cần, bắt buộc ghi lý do.

### 6.4. Chỉ huy trưởng

Điều hành hiện trường và đội thi công; chịu trách nhiệm khắc phục lỗi.

- **Hiện trường**: cập nhật mặt bằng và thi công cho vị trí, giống Giám sát.
- **Lỗi** (**Quản lý lỗi**):
  - Ghi lỗi phát hiện khi đi kiểm tra.
  - **Báo cáo & giao việc**: chọn đơn vị chịu trách nhiệm, người xử lý, hạn.
  - Theo dõi lỗi của đội mình: lọc theo đơn vị, theo trạng thái, hoặc chọn *Quá hạn*.
  - **Bắt đầu khắc phục** → **Báo đã khắc phục** kèm biện pháp.
  - **In danh sách lỗi theo đội thi công** hoặc **theo tầng** (trong **Báo cáo**) để phát cho đội.
- **Phiếu nghiệm thu**: bấm **Báo đã khắc phục vị trí** khi mọi lỗi của vị trí đó đã sửa xong.
- **Vật tư**: xác nhận trả hàng / đổi hàng.
- **Huỷ lỗi ghi nhầm**, có lý do.
- Ghi nhận chữ ký khi Chỉ huy trưởng ký biên bản, ví dụ vai trò *Kiểm tra* trên biên bản nội bộ.

### 6.5. Bộ phận hồ sơ (QA/QC)

Là vai trò chính của hệ thống: quản lý hồ sơ, lập phiếu nghiệm thu, **kết luận Đạt / Không đạt**, **kiểm tra lại và đóng lỗi**.

**Chuẩn bị**

1. **Thêm vị trí hàng loạt** (**Dự án → Thêm hàng loạt**):
   - Gõ hoặc dán từ Excel. Cột tầng nhận `1-10` hoặc `1,3,5`; cột khu vực nhận `B1,B2`; cột *SL* tạo nhiều vị trí đánh số tiếp.
   - Bấm **Kiểm tra** để xem trước mã sẽ tạo, rồi **Xác nhận**.
   - Nhầm thì **Hoàn tác** cả đợt.
2. **Hồ sơ** (**Hồ sơ → Thêm hồ sơ**):
   - Lần lượt: **Ghi nhận đã ký** → **Trình duyệt** (ngày, nơi nhận, số phiếu chuyển) → **Ghi nhận Đã ký duyệt** (mã A/B) hoặc **Ghi nhận Bị trả về** (mã C, kèm ý kiến).
   - Bị trả về hoặc cần sửa thì bấm **Lập revision mới**. Khi revision mới được duyệt, revision cũ tự chuyển *Đã thay thế*.
   - Dùng **So sánh revision** để xem khác biệt giữa các bản.
3. **Checklist mẫu** (trưởng bộ phận; **Danh mục → Checklist mẫu (theo dự án)**):
   - Mỗi tiêu chí ghi tên, kiểu kết quả (Đạt/Không đạt, đo, hoặc cả hai), đơn vị, giá trị yêu cầu và dung sai (nếu có), có bắt buộc đạt hay không, và **nguồn** (hồ sơ đã duyệt + điều mục).
   - Checklist đã dùng mà sửa thì hệ thống tạo **phiên bản mới**; phiếu cũ vẫn giữ phiên bản cũ.

**Nghiệm thu vật liệu đầu vào** (**Hồ sơ nghiệm thu → Nghiệm thu vật liệu đầu vào**)

1. **Tạo phiếu**: nhà cung cấp, số phiếu giao hàng, đại diện các bên, các dòng vật tư (loại, tên, mã, đơn vị, số lượng giao, **mã lô**).
2. Ghi kết quả từng dòng: Đạt / Không đạt, số lượng đạt và không đạt, ghi chú. Phải tích xác nhận người kiểm tra.
3. Phần không đạt: đề xuất hướng xử lý (trả, đổi, cách ly, chấp nhận có điều kiện); đúng vai trò sẽ xác nhận (mục 4.2).
4. Thêm hồ sơ vật liệu đã duyệt ở **Hồ sơ đối chiếu**.
5. **Kết luận phiếu**. Hệ thống chỉ gợi ý, người kiểm tra quyết định.
6. **Lập biên bản** → **In biên bản** → ký giấy → **Ghi nhận chữ ký** từng bên.
7. Có kết quả của tư vấn thì ghi ở mục **Tư vấn giám sát**.

**Nghiệm thu lắp đặt** (**Hồ sơ nghiệm thu → Nghiệm thu lắp đặt**)

1. **Tạo phiếu**: chọn công đoạn, hạng mục, bản vẽ đã duyệt, đội thi công, các vị trí. Hệ thống chỉ hiện những vị trí đủ điều kiện.
2. Giám sát (hoặc QA/QC) điền checklist cho từng vị trí.
3. **Kết luận Đạt** hoặc **Kết luận Không đạt** cho từng vị trí. Muốn kết luận Không đạt thì phải **Ghi lỗi** trước.
4. Khi đội đã sửa và báo khắc phục: bấm **Kiểm tra lại** để tạo lần kiểm tra mới, điền lại, rồi kết luận.
5. Tất cả vị trí đạt thì **Lập biên bản** → in → ký → **Ghi nhận chữ ký**.
6. **Nghiệm thu tư vấn**:
   - Tạo phiếu công đoạn *Nghiệm thu tư vấn giám sát* → **Trình tư vấn** (ngày trình).
   - Ghi **kết quả tư vấn** cho từng vị trí.
   - Tư vấn yêu cầu sửa: ghi lỗi nguồn *Tư vấn giám sát* → khắc phục → **Kiểm tra lại** → kết luận → **Trình lại tư vấn**.
   - Đạt thì lập biên bản TVGS và ghi nhận chữ ký đủ. Vị trí chuyển **Hoàn thành**.

**Lỗi**

- **Báo cáo & giao việc**: đơn vị chịu trách nhiệm, người xử lý, hạn.
- Khi lỗi ở *Chờ kiểm tra lại*: ra hiện trường xem, rồi bấm **Kiểm tra lại**, chọn Đạt hoặc Không đạt. Không đạt thì lỗi quay về *Đang khắc phục*.
- Lỗi *Đã khắc phục* thì **Đóng lỗi**.
- **Tạo lỗi hàng loạt** cho nhiều vị trí cùng lúc, ví dụ khi một lô vật tư bị nghi vấn.
- Bật **Chặn trình tư vấn** cho lỗi không nghiêm trọng nhưng cần chặn.

### 6.6. Giám sát hiện trường

Cập nhật hiện trường, điền checklist, ghi lỗi, báo khắc phục. **Không kết luận Đạt / Không đạt và không đóng lỗi.**

Dùng được trên điện thoại. Các việc hằng ngày:

1. **Cập nhật vị trí** (**Dự án → Vị trí sản phẩm**; lọc Block / tầng, hoặc tìm theo mã):
   - Mặt bằng: *Đã có mặt bằng* → *Đạt điều kiện thi công*. Nếu vướng thì chọn *Bị vướng/cấn* và ghi lý do.
   - Thi công: *Đang thi công* → *Đã lắp đặt*.
   - Lắp xong thì bấm **Yêu cầu nghiệm thu nội bộ**.
2. **Điền checklist**: mở phiếu nghiệm thu QA/QC đã lập; với từng vị trí ghi giá trị đo, Đạt / Không đạt, ghi chú.
   - Có ô dung sai thì hệ thống gợi ý Đạt hoặc Không đạt; nếu không có dung sai thì người kiểm tra tự đánh giá.
   - Tiêu chí không đạt thì bấm **Ghi lỗi** ngay tại đó.
3. **Ghi lỗi** phát hiện bất kỳ lúc nào: vào **Quản lý lỗi → Ghi nhận lỗi**, chọn vị trí, mô tả, mức độ, loại, điểm lỗi.
4. **Khắc phục**: lỗi được giao cho mình thì bấm **Bắt đầu khắc phục** → sửa xong bấm **Báo đã khắc phục** và ghi biện pháp. Khi mọi lỗi của vị trí đã xong, bấm **Báo đã khắc phục vị trí** trên phiếu.
5. Xem **thông báo** (chuông) để biết lỗi mới được giao, lỗi sắp hoặc đã quá hạn, lỗi kiểm tra lại không đạt.

Ảnh hiện trường lưu ở thư mục ảnh của dự án. Đặt tên ảnh theo **mã vị trí** và **mã lỗi** để dễ tra.

---

## 7. Hướng dẫn từng màn hình

| Menu | Có gì | Ghi chú |
|---|---|---|
| **Dashboard** | Tiến độ 7 nhóm, theo Block; hồ sơ; vật liệu; nghiệm thu (tỷ lệ đạt lần đầu, sau khắc phục); lỗi (mở, quá hạn, nghiêm trọng, xu hướng theo tuần, theo đội/loại/tầng) | Lọc theo Block, tầng, hạng mục, khoảng ngày. Bộ lọc nằm trên địa chỉ trang nên gửi link cho người khác được. Bấm số để mở danh sách. |
| **Hồ sơ** | Danh sách hồ sơ, revision, mã duyệt, ý kiến; chi tiết từng revision, chữ ký, lịch sử, các phiếu đang tham chiếu | Lọc theo loại, trạng thái, hạng mục; xuất Excel. |
| **Hồ sơ nghiệm thu → Nghiệm thu vật liệu đầu vào** | Phiếu, dòng vật tư, hướng xử lý, biên bản, chữ ký, tư vấn | In biên bản HTML (in ra giấy, hoặc *Lưu thành PDF* trên trình duyệt). |
| **Hồ sơ nghiệm thu → Nghiệm thu lắp đặt** | Phiếu theo công đoạn; từng vị trí với các lần kiểm tra; checklist; kết luận; biên bản; kết quả tư vấn | Lọc theo công đoạn, Block, kết quả, trạng thái ký. |
| **Quản lý lỗi** | Danh sách lỗi; chi tiết, lịch sử kiểm tra lại; thao tác theo trạng thái | Sắp theo hạn hoặc theo vị trí; lọc *Quá hạn*; tạo lỗi hàng loạt. |
| **Báo cáo** | Ma trận Block × tầng (bấm vào tầng để xem lưới từng vị trí, có số lỗi đang mở); 7 loại xuất Excel; bản in danh sách lỗi theo đội / theo tầng | Excel được tạo ngay khi tải: có tiêu đề, dòng ghi bộ lọc, ô trạng thái tô màu, dòng tổng cộng, khổ A4 ngang. |
| **Dự án** | Vị trí sản phẩm · Cấu trúc · Mã sản phẩm · Thêm hàng loạt · Thông tin dự án · Thành viên & phân quyền | Chi tiết vị trí có đủ 4 nhóm trạng thái, lịch sử, các lần kiểm tra, các lỗi. |
| **Danh mục** | Danh mục dùng chung + Checklist mẫu (theo dự án) | Mục đã dùng chỉ ngừng sử dụng, không xoá. |
| **Người dùng** | Chỉ Admin hệ thống | |
| **Cài đặt** | Đổi mật khẩu, danh sách dự án, nhật ký thao tác | |
| **Chuông thông báo** | Lỗi được giao, lỗi đã khắc phục chờ QA/QC kiểm tra, kiểm tra lại không đạt, lỗi quá hạn, hồ sơ được duyệt / bị trả về / bị thay thế, vật tư cách ly | |

**Tiện ích chung:**

- **Bộ lọc đã lưu**: lọc xong bấm lưu và đặt tên, lần sau chọn lại là xong. Mỗi người có bộ lọc riêng.
- **Xuất Excel**: mọi danh sách đều có nút xuất. File ra **đúng danh sách đang lọc**. Mỗi lần xuất đều được ghi vào nhật ký.
- **Lịch sử**: mọi màn hình chi tiết đều có lịch sử: ai làm gì, lúc nào, từ trạng thái nào sang trạng thái nào.

---

## 8. Sửa khi ghi nhầm

Hệ thống **không cho xoá lịch sử**. Mọi lần sửa đều được ghi lại cùng lý do.

| Trường hợp | Ai làm | Cách làm |
|---|---|---|
| Bản ghi chưa ký, tạo nhầm | Người tạo (QA/QC, Giám sát) hoặc Admin dự án | Xoá |
| Nhập nhầm cả đợt vị trí | QA/QC | **Thêm hàng loạt → Lịch sử thêm vị trí → Hoàn tác** (khi các vị trí chưa có dữ liệu nghiệm thu) |
| Chọn nhầm trạng thái chất lượng của vị trí | Admin dự án | Mở vị trí → **Sửa nhầm**, ghi lý do |
| Ghi nhầm trạng thái hồ sơ | Admin dự án | Mở hồ sơ → **Sửa nhầm trạng thái**. Nếu revision cũ đã bị thay thế thì nó được khôi phục đúng. |
| Ghi nhầm một lỗi | CHT, QA/QC trưởng bộ phận | Mở lỗi → **Huỷ lỗi ghi nhầm**, ghi lý do |
| Hồ sơ, phiếu đã ký nhưng sai | GĐDA, CHT, Admin dự án | **Huỷ** kèm lý do, rồi lập lại hoặc **Lập revision mới** |

---

## 9. Câu hỏi thường gặp

**Bấm nút báo "Chưa đủ điều kiện", làm sao biết thiếu gì?**
Hộp thông báo liệt kê từng điều kiện còn thiếu. Bấm vào dòng đó để tới đúng chỗ cần làm.

**Vì sao số trên Dashboard khác số mình đếm?**
Kiểm tra bộ lọc Block, tầng, hạng mục, ngày đang chọn ở đầu trang. Bấm vào con số để xem chính danh sách được đếm.

**Vị trí đã đạt nội bộ nhưng không trình tư vấn được?**
Thường do vị trí còn lỗi Nghiêm trọng hoặc lỗi *Chặn trình tư vấn* chưa đóng, hoặc biên bản nội bộ chưa ký đủ.

**Không thấy nút Kết luận / Đóng lỗi?**
Vai trò của bạn không có quyền này (xem bảng phần 5). Liên hệ Admin dự án nếu cần.

**Bản vẽ vừa có revision mới, phiếu đang làm có sao không?**
Phiếu vẫn ghim revision cũ. Nếu revision cũ chuyển *Đã thay thế* trước khi kết luận Đạt, hệ thống sẽ chặn và yêu cầu kiểm tra theo bản vẽ mới.

**Cần PDF biên bản?**
Mở trang in biên bản → **In** → chọn máy in *Lưu thành PDF* của trình duyệt.

**Hai người cùng sửa một phiếu?**
Người lưu sau nhận thông báo *"vừa được người khác cập nhật"*. Tải lại trang rồi làm tiếp.

---

## 10. Sao lưu dữ liệu (dành cho quản trị)

Vì hệ thống không lưu file, chỉ cần sao lưu database. Lệnh chi tiết có trong [README.md](README.md#sao-lưu-và-khôi-phục). Tóm tắt:

- `npm run backup`: tạo bản sao lưu. Nên đặt lịch chạy tự động hằng ngày, và chép thư mục `backups` sang ổ khác hoặc lên đám mây.
- `npm run backup:verify`: khôi phục thử bản sao lưu ra database nháp và so số dòng từng bảng. Nên chạy hằng tuần.
- `npm run backup:restore`: khôi phục.
  - Mặc định khôi phục ra một database riêng để xem lại.
  - Muốn ghi đè dữ liệu đang dùng phải gõ rõ tên database kèm `--yes`. Hệ thống tự sao lưu trạng thái hiện tại trước khi ghi đè.
