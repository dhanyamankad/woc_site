import fs from 'node:fs';
import express, { Express, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { swaggerSpec } from './config/swagger';
import { errorHandler } from './middleware/errorHandler';
import { authModuleRouter, frontendAuthRouter } from './modules/auth/auth.routes';

import { registrationRouter } from './modules/registration/registration.routes';

export function createApp(): Express {
  const app = express();

  app.set('trust proxy', 1);

  // Configure Helmet while keeping inline scripts, CDN Three.js/GSI, and data: assets
  // in woc_2.4.html fully functional without altering the frontend file.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            "'unsafe-inline'",
            'https://cdn.jsdelivr.net',
            'https://accounts.google.com'
          ],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://accounts.google.com'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://*.googleusercontent.com'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: [
            "'self'",
            'https://cdn.jsdelivr.net',
            'https://accounts.google.com',
            env.supabaseUrl
          ],
          frameSrc: ['https://accounts.google.com'],
          workerSrc: ["'self'", 'blob:']
        }
      },
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' }
    })
  );

  app.use(
    cors({
      origin: env.appOrigin,
      credentials: true
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  app.use(
    '/api',
    rateLimit({
      windowMs: env.rateLimitWindowMs,
      max: env.rateLimitMaxRequests,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        error: 'Too many requests. Please try again later.',
        code: 'RATE_LIMIT_EXCEEDED'
      }
    })
  );

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'mstc-woc-9-backend',
      timestamp: new Date().toISOString()
    });
  });

  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  app.get('/api/docs.json', (_req: Request, res: Response) => {
    res.status(200).json(swaggerSpec);
  });

  app.use('/api', frontendAuthRouter);
  app.use('/api', registrationRouter);
  app.use('/api/auth', authModuleRouter);

  // Unknown API routes return consistent JSON rather than falling through to HTML.
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'API endpoint not found.',
      code: 'NOT_FOUND'
    });
  });

  // Serve the existing, unmodified woc_2.4.html on the same origin.
  const serveFrontend = (_req: Request, res: Response) => {
    if (!fs.existsSync(env.frontendHtmlPath)) {
      res.status(404).json({
        error: 'Frontend HTML file not found.',
        code: 'FRONTEND_NOT_FOUND'
      });
      return;
    }
    res.sendFile(env.frontendHtmlPath);
  };

  app.get('/', serveFrontend);
  app.get('/woc_2.4.html', serveFrontend);

  app.use(errorHandler);

  return app;
}
