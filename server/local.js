// Runs the same Express API locally on http://localhost:8787 (Vite proxies /api to it).
import { createApp } from './app.js';

const port = Number(process.env.API_PORT || 8787);
createApp().listen(port, () => console.log(`Trip Kitty API on http://localhost:${port}/api/health`));
