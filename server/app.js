import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { adminAccess } from './routes/admin.js';
import { openDatabase } from './db.js';
import { createCaseMatcher } from './services/cases.js';
import { SurveyService } from './services/surveys.js';
import { createApiRouter } from './routes/api.js';
import { HttpError } from './errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8')).version;
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function isSameOriginWrite(req) {
  if (req.get('sec-fetch-site') === 'cross-site') return false;
  const origin = req.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === req.get('host');
  } catch {
    return false;
  }
}

export function createApp(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, 'data');
  const publicDir = options.publicDir || path.join(PROJECT_ROOT, 'public');
  const dbPath = options.dbPath || process.env.FDE_DB_PATH || path.join(PROJECT_ROOT, 'data', 'fde-survey.sqlite');
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const rolesData = readJson(path.join(dataDir, 'roles.json'));
  const sampleData = readJson(path.join(dataDir, 'sample.json'));
  const casesData = readJson(path.join(dataDir, 'cases.json'));
  const rosterData = readJson(path.join(dataDir, 'survey-roster.json'));

  const db = openDatabase(dbPath);
  db.exec('CREATE TABLE IF NOT EXISTS case_edits(sid INTEGER PRIMARY KEY, payload TEXT NOT NULL)');
  const edits = new Map(db.prepare('SELECT * FROM case_edits').all().map(r => [r.sid, JSON.parse(r.payload)]));
  const service = new SurveyService(db, { rolesData, sampleData, rosterData, matcher: createCaseMatcher(casesData, edits) });
  service.version = APP_VERSION;
  service.editCase = (sid, fields) => {
    const next = createCaseMatcher(casesData, new Map(edits).set(sid, fields));
    db.prepare('INSERT OR REPLACE INTO case_edits VALUES (?,?)').run(sid, JSON.stringify(fields));
    edits.set(sid, fields);
    service.matcher = next;
  };

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    next();
  });
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isSameOriginWrite(req)) {
      return next(new HttpError(403, 'CROSS_SITE_BLOCKED', '仅允许同源写入请求'));
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  // Trial sessions never share a connection with analytics or persistent records.
  const trialDb = openDatabase(':memory:');
  const trial = new SurveyService(trialDb, { rolesData, sampleData, matcher: service.matcher });
  trial.isTrial = true;
  service.insightOptions = options.insightOptions;
  const sampleSurveyId = options.sampleSurveyId ?? process.env.FDE_SAMPLE_SURVEY_ID;
  const admin = adminAccess(options.adminPassword ?? process.env.FDE_ADMIN_PASSWORD);
  app.use('/api/admin/session', admin.router);
  app.use('/api/quick', admin.check);
  app.use('/api/surveys/export', (req, res, next) => {
    if (req.query.format === 'xlsx') return admin.check(req, res, next);
    next();
  });
  app.use('/api', createApiRouter(service, trial, options.draftModel, options.workflowModel, sampleSurveyId));
  app.use(express.static(publicDir, { index: 'index.html', etag: true, maxAge: 0, dotfiles: 'deny' }));

  // SPA fallback for any non-API GET (hash routing is used client-side)
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api') && !path.extname(req.path)) {
      return res.sendFile(path.join(publicDir, 'index.html'));
    }
    next();
  });

  // Error handler
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const withRequestId = (status, payload) => {
      if (req.requestId) payload.requestId = req.requestId;
      return res.status(status).json(payload);
    };
    if (err instanceof HttpError) {
      return withRequestId(err.status, {
        error: { code: err.code, message: err.message, details: err.details || null }
      });
    }
    if (err && err.type === 'entity.parse.failed') {
      return withRequestId(400, { error: { code: 'BAD_JSON', message: '请求体不是有效的 JSON' } });
    }
    if (err && (err.type === 'entity.too.large' || err.status === 413)) {
      return withRequestId(413, { error: { code: 'PAYLOAD_TOO_LARGE', message: '请求体超过 2 MB 限制' } });
    }
    if (err && err.status === 415) {
      return withRequestId(415, { error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: '请求体编码不受支持' } });
    }
    console.error(`[api] unhandled error ${req.requestId || '-'}:`, err);
    return withRequestId(500, { error: { code: 'INTERNAL', message: '服务器内部错误，请稍后重试' } });
  });

  return {
    app,
    service,
    db,
    version: APP_VERSION,
    close: () => { try { trial.stop(); trialDb.close(); db.close(); } catch { /* already closed */ } }
  };
}
