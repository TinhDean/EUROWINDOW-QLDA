import { createApp } from './app.js';
import { config } from './config.js';
import { notifyOverdueDefects } from './routes/defects.js';

createApp().listen(config.port, () => {
  console.log(`EUROWINDOW QA/QC API listening on http://localhost:${config.port}`);
});

// Thông báo lỗi quá hạn cho người xử lý và QA/QC phụ trách (mục 7.4) — chạy khi khởi động và mỗi giờ
const runOverdue = () => notifyOverdueDefects().catch((e) => console.error('notifyOverdueDefects', e));
runOverdue();
setInterval(runOverdue, 60 * 60 * 1000);
