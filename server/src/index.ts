import { createApp } from './app.js';
import { config } from './config.js';

createApp().listen(config.port, () => {
  console.log(`EUROWINDOW QA/QC API listening on http://localhost:${config.port}`);
});
