import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { HttpError } from '../errors.js';

const digest = value => createHash('sha256').update(value).digest();
const lifetime = 2 * 60 * 60 * 1000;
const cookie = 'fde_admin';

export function adminAccess(password) {
  const expected = password?.trim() ? digest(password) : null;
  const sessions = new Map();
  const failures = new Map();
  const router = Router();
  const token = req => req.headers.cookie?.match(/(?:^|;\s*)fde_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
  const options = req => ({
    httpOnly: true, sameSite: 'strict', path: '/api',
    secure: req.secure || req.get('x-forwarded-proto') === 'https'
  });
  function check(req, res, next) {
    if (!expected) throw new HttpError(503, 'ADMIN_DISABLED', '尚未配置管理密码，请联系管理员');
    const remaining = (sessions.get(token(req)) || 0) - Date.now();
    if (remaining <= 0) throw new HttpError(401, 'ADMIN_REQUIRED', '请验证管理密码');
    res.locals.remaining = remaining;
    next();
  }
  router.get('/', check, (req, res) => res.json({ remaining: res.locals.remaining }));
  router.post('/', (req, res) => {
    if (!expected) throw new HttpError(503, 'ADMIN_DISABLED', '尚未配置管理密码，请联系管理员');
    const now = Date.now();
    for (const [key, expiry] of sessions) if (expiry <= now) sessions.delete(key);
    for (const [ip, entry] of failures) if (entry.until <= now) failures.delete(ip);
    const attempts = failures.get(req.ip) || { count: 0, until: now + 60000 };
    if (attempts.count >= 5) {
      res.set('Retry-After', String(Math.ceil((attempts.until - now) / 1000)));
      throw new HttpError(429, 'ADMIN_LIMIT', '尝试次数过多，请稍后再试');
    }
    const value = req.body?.password;
    if (typeof value !== 'string' || !timingSafeEqual(digest(value), expected)) {
      attempts.count++;
      failures.set(req.ip, attempts);
      throw new HttpError(401, 'ADMIN_INVALID', '管理密码错误，请重新输入');
    }
    failures.delete(req.ip);
    sessions.delete(token(req));
    const key = randomBytes(32).toString('hex');
    sessions.set(key, now + lifetime);
    res.cookie(cookie, key, { ...options(req), maxAge: lifetime }).json({ remaining: lifetime });
  });
  router.delete('/', (req, res) => {
    sessions.delete(token(req));
    res.clearCookie(cookie, options(req)).json({ ok: true });
  });
  return { router, check };
}
