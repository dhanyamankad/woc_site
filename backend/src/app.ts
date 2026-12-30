import fs from 'node:fs';
import { upgradeMobileFrontend } from './utils/mobileFrontend';
import { upgradeRegistrationFrontend } from './utils/registrationFrontend';
import path from 'node:path';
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

import { workspaceRouter } from './modules/admin/workspaces.routes';
import { adminPathwayRouter } from './modules/admin/pathways.routes';
import { adminRouter, requireAdmin } from './modules/admin/admin.routes';
import { allocationRouter } from './modules/admin/allocation.routes';
import { authenticate } from './middleware/authenticate';
import { worldRouter } from './modules/registration/world.routes';
import { registrationRouter } from './modules/registration/registration.routes';
import { emailWorkerRouter } from './modules/email/email.routes';
import { pathwayRouter } from './modules/registration/pathways.routes';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  // Trust only the explicitly configured reverse-proxy hop count.
  app.set('trust proxy', env.trustProxyHops);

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
          styleSrc: ["'self'", "'unsafe-inline'", 'https://accounts.google.com', 'https://fonts.googleapis.com'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://*.googleusercontent.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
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

  app.use('/api', (req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    if (['POST','PUT','PATCH','DELETE'].includes(req.method)) {
      const origin=req.get('origin');
      if ((origin && origin!==new URL(env.appOrigin).origin) || req.get('sec-fetch-site')==='cross-site') {
        res.status(403).json({error:'Invalid request origin.',code:'INVALID_ORIGIN'});return;
      }
      if (!origin && (req.get('cookie') || !req.get('authorization')?.startsWith('Bearer '))) {
        res.status(403).json({error:'Request origin required.',code:'INVALID_ORIGIN'});return;
      }
    }
    next();
  });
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

  if(env.nodeEnv!=='production'){
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
    app.get('/api/docs.json', (_req: Request, res: Response) => res.status(200).json(swaggerSpec));
  }

  // Apply authorization before every admin API, including learning routes and future endpoints.
  app.use('/api/admin', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store, max-age=0');
    next();
  }, authenticate, requireAdmin);

  app.use('/api', frontendAuthRouter);
  app.use('/api', registrationRouter);
  app.use('/api', worldRouter);
  app.use('/api', emailWorkerRouter);
  app.use('/api', pathwayRouter);
  app.use('/api/auth', authModuleRouter);

  app.use('/api/admin', adminRouter);
  app.use('/api/admin', allocationRouter);
  app.use('/api/admin', workspaceRouter);
  app.use('/api/admin', adminPathwayRouter);

  // Unknown API routes return consistent JSON rather than falling through to HTML.
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'API endpoint not found.',
      code: 'NOT_FOUND'
    });
  });

  // Version-controlled UI modules overlay the stable scene entry point.
  const uiDir = path.resolve(process.cwd(), process.env.FRONTEND_UI_PATH || '../frontend');
  app.get('/ui/vault.css', (_req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(uiDir, 'vault.css')); });
  app.get('/ui/vault.js', (_req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(uiDir, 'vault.js')); });
  app.get('/ui/loading.css', (_req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(uiDir, 'loading.css')); });
  app.get('/ui/loading.js', (_req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(uiDir, 'loading.js')); });
  for(const file of ['mobile-tour.js','mobile-cinematic.js','mobile-cinematic.css','mobile-dashboard.js','mobile-dashboard.css','world-content.js','world-content.css','pathway-selection.js','pathway-selection.css','evaluation.js','evaluation.css','mobile.css']) {
    app.get('/ui/'+file, (_req,res)=>{res.set('Cache-Control','no-store');res.sendFile(path.join(uiDir,file));});
  }
  app.use('/ui/assets/mobile', express.static(
    path.join(uiDir, 'assets', 'mobile'),
    { maxAge: '1d', index: false }
  ));

  app.get('/ui/notifications.js', (_req,res) => { res.set('Cache-Control','no-store'); res.sendFile(path.join(uiDir,'notifications.js')); });
  app.get('/ui/admin-entry.js', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(uiDir, 'admin-entry.js'));
  });
  for(const [file,asset] of Object.entries({
    'admin-pdfmake.js':'pdfmake.min.js',
    'admin-pdf-fonts.js':'vfs_fonts.js'
  })){
    app.get('/ui/'+file,authenticate,requireAdmin,(_req,res)=>{
      const bundled=path.join(uiDir,file);
      const local=path.resolve(
        process.cwd(),'node_modules','pdfmake','build',asset
      );
      res.set('Cache-Control','private, no-store');
      res.sendFile(fs.existsSync(bundled)?bundled:local);
    });
  }

  for (const file of ['admin.css', 'admin.js', 'admin-data.js', 'admin-participant.js', 'admin-allocation.js', 'admin-workspaces.js', 'admin-export.js']) {
    app.get('/ui/' + file, authenticate, requireAdmin, (_req, res) => {
      res.set('Cache-Control', 'no-store');
      res.sendFile(path.join(uiDir, file));
    });
  }
  app.use('/admin', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store, max-age=0');
    res.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    next();
  }, authenticate, requireAdmin);
  app.get('/admin', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.sendFile(path.join(uiDir, 'admin.html'));
  });
  // Render a friendly denial without exposing the admin dashboard or any data.
  app.use('/admin', (err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    const status = (err as {statusCode?: number})?.statusCode;
    if (status !== 401 && status !== 403) { next(err); return; }
    res.status(status).type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Restricted access · MSTC</title><body style="margin:0;background:#071c1b;color:#fff8e9;font:16px system-ui;display:grid;min-height:100vh;place-items:center"><main style="max-width:460px;padding:28px"><p style="color:#ffd17b;letter-spacing:.15em">MSTC · WINTER OF CODE</p><h1>Restricted access</h1><p>This area is reserved for authorized MSTC administrators.</p><a style="color:#9ef2d3" href="/">Return to Winter of Code →</a></main></body></html>');
  });
  // Serve the stable HTML on the same origin.
  let frontendCache: {mtime:number;size:number;html:string}|undefined;
  const serveFrontend = (req: Request, res: Response) => {
    if (!fs.existsSync(env.frontendHtmlPath)) {
      res.status(404).json({
        error: 'Frontend HTML file not found.',
        code: 'FRONTEND_NOT_FOUND'
      });
      return;
    }
    const stat=fs.statSync(env.frontendHtmlPath);
    if(!frontendCache||frontendCache.mtime!==stat.mtimeMs||frontendCache.size!==stat.size){
      frontendCache={mtime:stat.mtimeMs,size:stat.size,html:upgradeMobileFrontend(upgradeRegistrationFrontend(fs.readFileSync(env.frontendHtmlPath,'utf8')))};
    }
    let html=frontendCache.html;
    const mobile=/iPhone|iPad|iPod|Android|Mobile/i.test(
      req.get('user-agent') || ''
    );

    if(mobile){
      html=html.replace(
        /<script type="module">\s*const status=document\.querySelector[\s\S]*?<\/script>/,
        '<script type="module" src="/ui/mobile-cinematic.js"></script>'
      );

      html=html.replace(
        /<body([^>]*)>/i,
        '<body$1><script>document.body.classList.add("mobile-cinematic")</script>'
      );

      // Avoid starting a second heavy WebGL world on mobile.
      html=html.replace(
        'async function build(){const T=await import',
        'async function build(){world.classList.add("lodge-fallback");return;const T=await import'
      );
    }

    if(mobile){
      html=html.replace(/<\/head>/i,
        '<link rel="stylesheet" href="/ui/mobile-cinematic.css"><link rel="stylesheet" href="/ui/mobile-dashboard.css"><script type="module" src="/ui/mobile-dashboard.js"></script></head>'
      );
    }

    res.vary('User-Agent');
    const ui = '<link rel="stylesheet" href="/ui/vault.css"><script src="/ui/vault.js" defer></script><link rel="stylesheet" href="/ui/world-content.css"><script src="/ui/world-content.js" defer></script><link rel="stylesheet" href="/ui/pathway-selection.css"><script src="/ui/pathway-selection.js" defer></script><link rel="stylesheet" href="/ui/evaluation.css"><script src="/ui/evaluation.js" defer></script><link rel="stylesheet" href="/ui/mobile.css">';
    res.set('Cache-Control', 'no-store');
    const loading = '<link rel="stylesheet" href="/ui/loading.css"><script src="/ui/loading.js"></script><script src="/ui/admin-entry.js"></script>';
    res.type('html').send(html.replace(/<head(?:\s[^>]*)?>/i, match => match + loading).replace(/<\/body>/i, ui + '</body>'));
  };

  app.get('/', serveFrontend);
  app.get('/woc_2.4.html', serveFrontend);

  app.use(errorHandler);

  return app;
}
