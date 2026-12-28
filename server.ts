import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createAdminAccessStore,
  extractBearerToken,
} from './server/adminAccess.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const adminAccess = createAdminAccessStore();
const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(express.json({ limit: '4kb' }));

// Handle malformed JSON safely without leaking stack traces.
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.parse.failed'
  ) {
    res.status(400).json({ error: 'Requête JSON invalide.' });
    return;
  }
  next(err);
});

app.use('/api/admin', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

app.get('/api/admin/status', (req: Request, res: Response) => {
  const token = extractBearerToken(req.headers.authorization);
  res.json(adminAccess.getStatus(token));
});

app.post('/api/admin/setup', (req: Request, res: Response) => {
  const body = req.body as { code?: unknown } | undefined;
  const result = adminAccess.setup(body?.code);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.status(201).json({ token: result.token, expiresAt: result.expiresAt });
});

app.post('/api/admin/verify', (req: Request, res: Response) => {
  const body = req.body as { code?: unknown } | undefined;
  const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
  const result = adminAccess.verify(body?.code, clientKey);
  if (!result.ok) {
    res.status(result.status).json({
      error: result.error,
      ...(result.code ? { code: result.code } : {}),
    });
    return;
  }
  res.json({ token: result.token, expiresAt: result.expiresAt });
});

app.post('/api/admin/logout', (req: Request, res: Response) => {
  const token = extractBearerToken(req.headers.authorization);
  adminAccess.logout(token);
  res.status(204).end();
});

async function start(): Promise<void> {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
        return;
      }
      next();
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LA PAUSE server listening on http://0.0.0.0:${PORT}`);
  });
}

void start();
