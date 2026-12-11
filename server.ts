import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './server/apiApp.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD =
  process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';
const PORT = IS_PROD && process.env.PORT ? Number(process.env.PORT) : 3000;

async function startServer() {
  const app = createApiApp({ enableTickRelay: true });

  // Vite dev middleware or static dist serving
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NeoTrades server running on http://localhost:${PORT}`);
  });
}

startServer();
