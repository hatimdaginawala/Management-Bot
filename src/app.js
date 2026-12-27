import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';

import routes from './routes/index.js';
import { requestLogger } from './middleware/requestLogger.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  }));
  app.use(
    cors( {
      origin: true,
      credentials: true,
    })
  );

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  app.use('/dashboard', express.static(path.resolve(__dirname, '../public/dashboard'), { index: 'index.html' }));

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  app.use(
    rateLimit( {
      windowMs: 60 * 1000,
      max: 120,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => req.path === '/health',
    })
  );

  app.use(requestLogger);

  // Dashboard and API responses contain session-specific/dynamic data. Never let
  // conditional requests turn these JSON responses into body-less 304 responses.
  app.use((req, res, next) => {
    if (req.path === '/auth/me' || req.path.startsWith('/api/')) {
      res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        Pragma: 'no-cache',
        Expires: '0',
      });
      delete req.headers['if-none-match'];
      delete req.headers['if-modified-since'];
    }
    next();
  });

  app.use('/', routes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
