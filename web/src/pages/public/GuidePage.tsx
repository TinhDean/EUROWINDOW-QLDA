import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { List } from 'lucide-react';
import { Markdown, parseMarkdown, type LinkMap } from '../../components/Markdown';
// Nội dung lấy thẳng từ file .md ở thư mục gốc repo — sửa file là trang web cập nhật theo
import userGuide from '../../../../HUONG-DAN-SU-DUNG.md?raw';
import trialGuide from '../../../../HUONG-DAN-CHAY-THU.md?raw';
import { GUIDE_PATHS } from './paths';

const SOURCES = { user: userGuide, trial: trialGuide };
/** Liên kết giữa hai file hướng dẫn → hai trang tương ứng; README không có trang nên hiện chữ thường. */
const LINKS: LinkMap = { 'HUONG-DAN-SU-DUNG.md': GUIDE_PATHS.user, 'HUONG-DAN-CHAY-THU.md': GUIDE_PATHS.trial };

export function GuidePage({ doc }: { doc: keyof typeof SOURCES }) {
  const blocks = useMemo(() => parseMarkdown(SOURCES[doc]), [doc]);
  const toc = useMemo(() => blocks.filter((b): b is Extract<typeof b, { type: 'h' }> => b.type === 'h' && b.level === 2), [blocks]);
  const { hash } = useLocation();
  const [active, setActive] = useState('');

  // Mở trang có #mục (từ liên kết) thì cuộn tới đúng mục; đổi tài liệu thì về đầu trang
  useEffect(() => {
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [doc, hash]);

  // Tô mục lục theo phần đang đọc
  useEffect(() => {
    const els = toc.map((t) => document.getElementById(t.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: '-80px 0px -70% 0px' },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [toc]);

  const go = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    history.replaceState(null, '', `#${id}`);
  };
  const tocList = (
    <nav className="space-y-0.5 text-sm">
      {toc.map((t) => (
        <button
          key={t.id}
          onClick={() => go(t.id)}
          className={`block w-full rounded-md px-2.5 py-1.5 text-left transition-colors ${active === t.id ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          {t.text.replace(/\*\*/g, '')}
        </button>
      ))}
    </nav>
  );

  return (
    <div className="mx-auto flex max-w-6xl gap-8 px-4 py-8 sm:px-6">
      <aside className="hidden w-60 shrink-0 lg:block">
        <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto">
          <div className="mb-2 flex items-center gap-1.5 px-2.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
            <List className="h-3.5 w-3.5" /> Mục lục
          </div>
          {tocList}
        </div>
      </aside>
      <article className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <details className="mb-6 rounded-lg border border-slate-200 bg-slate-50 p-3 lg:hidden">
          <summary className="cursor-pointer text-sm font-medium text-slate-700">Mục lục</summary>
          <div className="mt-2">{tocList}</div>
        </details>
        <Markdown blocks={blocks} links={LINKS} />
      </article>
    </div>
  );
}
