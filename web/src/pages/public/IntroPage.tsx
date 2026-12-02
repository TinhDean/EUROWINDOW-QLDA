import { Link } from 'react-router-dom';
import {
  AlertOctagon,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  FolderOpen,
  HardHat,
  History,
  LogIn,
  PackageCheck,
  PlayCircle,
  Ruler,
  ShieldCheck,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { GUIDE_PATHS } from './paths';

const QUESTIONS = [
  'Vị trí này đang ở bước nào? Ai làm bước cuối, vào ngày nào?',
  'Tầng này, Block này còn bao nhiêu vị trí chưa nghiệm thu, bao nhiêu đang khắc phục?',
  'Bản vẽ nào đã được duyệt và còn hiệu lực? Phiếu nghiệm thu đang dùng revision nào?',
  'Lô vật tư này đã được phép đưa vào thi công chưa?',
  'Lỗi nào đang mở, ai đang xử lý, lỗi nào đã quá hạn?',
];

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: FileText, title: 'Hồ sơ và revision', text: 'Bản vẽ, biện pháp, hồ sơ vật liệu: ký → trình → duyệt theo mã A/B/C. Revision cũ tự chuyển "Đã thay thế"; chỉ bản đã ký duyệt mới được dùng làm căn cứ nghiệm thu.' },
  { icon: PackageCheck, title: 'Nghiệm thu vật liệu đầu vào', text: 'Phiếu nhiều dòng vật tư theo mã lô, hướng xử lý phần không đạt (trả, đổi, cách ly, chấp nhận có điều kiện), biên bản và chữ ký. Biết ngay lô nào được dùng.' },
  { icon: ClipboardCheck, title: 'Nghiệm thu lắp đặt', text: 'Checklist theo hạng mục × công đoạn, mỗi tiêu chí có nguồn. Mỗi lần kiểm tra là một bản ghi riêng; nghiệm thu nội bộ rồi trình tư vấn giám sát.' },
  { icon: AlertOctagon, title: 'Quản lý lỗi và khắc phục', text: 'Lỗi gắn vị trí, mức độ, hạn theo cấu hình dự án. Giao việc → khắc phục → QA/QC kiểm tra lại → đóng. Cảnh báo quá hạn; lỗi nghiêm trọng chặn trình tư vấn.' },
  { icon: BarChart3, title: 'Dashboard và báo cáo', text: 'Tiến độ 7 nhóm, ma trận Block × tầng, tỷ lệ đạt lần đầu. Bấm số nào cũng ra đúng danh sách đó; xuất Excel đã định dạng sẵn, in danh sách lỗi cho đội thi công.' },
  { icon: Users, title: 'Phân quyền theo dự án', text: 'Năm vai trò, mỗi người một vai trò ở từng dự án. Quy tắc và quyền được kiểm tra ở máy chủ; mọi thao tác ghi vào nhật ký.' },
];

const FLOW = [
  { title: 'Chuẩn bị', text: 'Cấu trúc, vị trí, hồ sơ duyệt, vật liệu, checklist' },
  { title: 'Hiện trường', text: 'Mặt bằng → thi công → đã lắp' },
  { title: 'Nghiệm thu nội bộ', text: 'Điền checklist, kết luận từng vị trí' },
  { title: 'Khắc phục', text: 'Lỗi → sửa → kiểm tra lại' },
  { title: 'Tư vấn giám sát', text: 'Trình, kết quả, trình lại nếu cần' },
  { title: 'Hoàn thành', text: 'Đạt TVGS và ký đủ các bên' },
];

const ROLES: { icon: LucideIcon; name: string; text: string }[] = [
  { icon: UserCog, name: 'Admin dự án', text: 'Thông tin dự án, quy tắc mã, ngưỡng cảnh báo, thành viên và phân quyền, sửa khi ghi nhầm.' },
  { icon: BarChart3, name: 'Giám đốc dự án', text: 'Theo dõi Dashboard, báo cáo; quyết định chấp nhận vật tư có điều kiện.' },
  { icon: HardHat, name: 'Chỉ huy trưởng', text: 'Điều hành hiện trường, giao và theo dõi khắc phục lỗi của đội thi công.' },
  { icon: FolderOpen, name: 'Bộ phận hồ sơ (QA/QC)', text: 'Hồ sơ, phiếu nghiệm thu, kết luận Đạt / Không đạt, kiểm tra lại và đóng lỗi.' },
  { icon: ClipboardCheck, name: 'Giám sát hiện trường', text: 'Cập nhật mặt bằng, thi công; điền checklist; ghi lỗi; báo đã khắc phục.' },
];

const PRINCIPLES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: FolderOpen, title: 'Không lưu file', text: 'Biên bản đã ký, ảnh, CO/CQ lưu ở thư mục của công ty. Web ghi số liệu, trạng thái, người ký, ngày ký.' },
  { icon: Ruler, title: 'Không tự đặt tiêu chuẩn', text: 'Dung sai, tiêu chí, hạn khắc phục do dự án nhập — không có giá trị kỹ thuật mặc định.' },
  { icon: History, title: 'Lịch sử không xoá được', text: 'Mọi lần chuyển trạng thái lưu người làm, vai trò, thời điểm. Sửa nhầm cũng phải ghi lý do.' },
  { icon: ShieldCheck, title: 'Chặn đúng chỗ', text: 'Thiếu điều kiện thì không bấm qua được, và màn hình chỉ rõ còn thiếu gì, ở đâu.' },
];

export function IntroPage() {
  return (
    <div>
      {/* ── Mở đầu */}
      <section className="bg-gradient-to-br from-brand-900 via-brand-800 to-brand-700 text-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-brand-100">
            Hệ thống quản lý hồ sơ QA/QC thi công nhôm kính
          </div>
          <h1 className="mt-5 max-w-3xl text-3xl font-bold leading-tight sm:text-5xl">Theo dõi chất lượng thi công đến từng vị trí sản phẩm</h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-brand-100 sm:text-lg">
            Từng cửa, từng ô vách, từng đoạn lan can — từ lúc có mặt bằng đến khi tư vấn giám sát nghiệm thu và ký đủ biên bản. Một nơi duy nhất cho hồ sơ, nghiệm thu, lỗi và báo cáo.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/" className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-brand-800 shadow hover:bg-brand-50">
              <LogIn className="h-4 w-4" /> Đăng nhập
            </Link>
            <Link to={GUIDE_PATHS.user} className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10">
              <BookOpen className="h-4 w-4" /> Hướng dẫn sử dụng
            </Link>
          </div>
        </div>
      </section>

      {/* ── Câu hỏi hệ thống trả lời */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-8 lg:grid-cols-[1fr_1.4fr] lg:items-center">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Trả lời ngay những câu hỏi hằng ngày ở công trường</h2>
            <p className="mt-3 text-slate-600">Thay cho sổ tay, file Excel rời rạc và hỏi qua điện thoại — mỗi con số trên màn hình đều bấm vào để xem chi tiết.</p>
          </div>
          <ul className="space-y-3">
            {QUESTIONS.map((q) => (
              <li key={q} className="flex gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
                {q}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── Chức năng */}
      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-bold text-slate-900">Chức năng chính</h2>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-xl border border-slate-200 p-5">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 font-semibold text-slate-900">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Luồng nghiệp vụ */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-2xl font-bold text-slate-900">Luồng nghiệp vụ</h2>
        <p className="mt-2 text-slate-600">Mỗi vị trí đi qua các bước sau; trạng thái chất lượng và biên bản tự cập nhật theo kết quả nghiệm thu.</p>
        <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {FLOW.map((s, i) => (
            <li key={s.title} className="relative rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${i === FLOW.length - 1 ? 'bg-emerald-500 text-white' : 'bg-brand-600 text-white'}`}>{i + 1}</span>
              <div className="mt-3 font-semibold text-slate-900">{s.title}</div>
              <div className="mt-1 text-xs leading-relaxed text-slate-500">{s.text}</div>
              {i < FLOW.length - 1 && <ArrowRight className="absolute -right-3 top-1/2 z-10 hidden h-5 w-5 -translate-y-1/2 rounded-full bg-slate-50 text-slate-400 lg:block" />}
            </li>
          ))}
        </ol>
      </section>

      {/* ── Vai trò */}
      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 className="text-2xl font-bold text-slate-900">Ai làm gì</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {ROLES.map(({ icon: Icon, name, text }) => (
              <div key={name} className="rounded-xl bg-slate-50 p-4">
                <Icon className="h-5 w-5 text-brand-600" />
                <div className="mt-3 text-sm font-semibold text-slate-900">{name}</div>
                <div className="mt-1 text-xs leading-relaxed text-slate-600">{text}</div>
              </div>
            ))}
          </div>
          <Link to={`${GUIDE_PATHS.user}#6-huong-dan-theo-vai-tro`} className="mt-6 inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline">
            Xem hướng dẫn chi tiết từng vai trò <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* ── Nguyên tắc */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <h2 className="text-2xl font-bold text-slate-900">Nguyên tắc</h2>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PRINCIPLES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <Icon className="h-5 w-5 text-brand-600" />
              <div className="mt-3 font-semibold text-slate-900">{title}</div>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Bắt đầu */}
      <section className="bg-brand-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-12 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-bold">Bắt đầu</h2>
            <p className="mt-1 text-sm text-brand-200">Lần đầu dùng? Đọc hướng dẫn, rồi chạy thử một Block từ đầu đến cuối.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to={GUIDE_PATHS.trial} className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-4 py-2 text-sm font-semibold hover:bg-white/10">
              <PlayCircle className="h-4 w-4" /> Hướng dẫn chạy thử
            </Link>
            <Link to="/" className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-brand-800 hover:bg-brand-50">
              <LogIn className="h-4 w-4" /> Đăng nhập
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
