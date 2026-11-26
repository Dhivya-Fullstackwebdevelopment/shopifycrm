import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { authenticate, signAccess, signRefresh } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { AppError, asyncHandler } from '../../utils/http';
import { logActivity } from '../activity';

const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: env.NODE_ENV === 'test' ? 1000 : 20, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many login attempts. Try again later.' } } });
export const pub = (u: { id: string; email: string; name: string; role: string }) => ({ id: u.id, email: u.email, name: u.name, role: u.role });
export const passwordRule = z.string().min(8, 'Use at least 8 characters').max(100).regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a number');

export const authRouter = Router();
authRouter.post('/login', loginLimiter, validate(z.object({ email: z.string().email().toLowerCase(), password: z.string().min(1) })), asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { email: req.body.email } });
  // compare against a dummy hash when the user is unknown to keep timing similar
  const ok = await bcrypt.compare(req.body.password, user?.passwordHash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
  if (!user || !user.isActive || !ok) throw new AppError(401, 'Incorrect email or password', 'INVALID_CREDENTIALS');
  await logActivity({ userId: user.id, action: 'auth.login', entity: 'user', entityId: user.id, message: `${user.name} signed in` });
  res.json({ data: { user: pub(user), accessToken: signAccess(user), refreshToken: signRefresh(user) } });
}));
authRouter.post('/refresh', validate(z.object({ refreshToken: z.string() })), asyncHandler(async (req, res) => {
  let p: jwt.JwtPayload;
  try { p = jwt.verify(req.body.refreshToken, env.JWT_REFRESH_SECRET) as jwt.JwtPayload; } catch { throw new AppError(401, 'Session expired', 'UNAUTHENTICATED'); }
  if (p.typ !== 'refresh') throw new AppError(401, 'Invalid token', 'UNAUTHENTICATED');
  const user = await prisma.user.findUnique({ where: { id: String(p.sub) } });
  if (!user?.isActive) throw new AppError(401, 'Account unavailable', 'UNAUTHENTICATED');
  res.json({ data: { accessToken: signAccess(user), refreshToken: signRefresh(user) } });
}));
// Tokens are stateless JWTs: the client discards them. (Documented: no server-side revocation list.)
authRouter.post('/logout', authenticate, asyncHandler(async (req, res) => {
  await logActivity({ userId: req.user!.id, action: 'auth.logout', entity: 'user', entityId: req.user!.id, message: `${req.user!.name} signed out` });
  res.json({ data: { ok: true } });
}));
authRouter.get('/me', authenticate, asyncHandler(async (req, res) => res.json({ data: pub(req.user!) })));
authRouter.put('/me', authenticate, validate(z.object({ name: z.string().trim().min(1).max(100) })), asyncHandler(async (req, res) =>
  res.json({ data: pub(await prisma.user.update({ where: { id: req.user!.id }, data: { name: req.body.name } })) })));
authRouter.post('/change-password', authenticate, validate(z.object({ currentPassword: z.string(), newPassword: passwordRule })), asyncHandler(async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) throw new AppError(400, 'Current password is incorrect', 'INVALID_CREDENTIALS');
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(req.body.newPassword, 12) } });
  res.json({ data: { ok: true } });
}));
