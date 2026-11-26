import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { adminOnly, authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { AppError, asyncHandler } from '../../utils/http';
import { passwordRule, pub } from '../auth/auth.routes';

// "Registration" is admin-created accounts: only admins can add users (no public sign-up).
export const usersRouter = Router();
usersRouter.use(authenticate, adminOnly);
usersRouter.get('/', asyncHandler(async (_req, res) => res.json({ data: (await prisma.user.findMany({ orderBy: { createdAt: 'asc' } })).map((u) => ({ ...pub(u), isActive: u.isActive, createdAt: u.createdAt })) })));
usersRouter.post('/', validate(z.object({ name: z.string().trim().min(1).max(100), email: z.string().email().toLowerCase(), password: passwordRule, role: z.enum(['ADMIN', 'MANAGER', 'STAFF']).default('STAFF') })), asyncHandler(async (req, res) => {
  const { password, ...rest } = req.body;
  res.status(201).json({ data: pub(await prisma.user.create({ data: { ...rest, passwordHash: await bcrypt.hash(password, 12) } })) });
}));
usersRouter.put('/:id', validate(z.object({ role: z.enum(['ADMIN', 'MANAGER', 'STAFF']).optional(), isActive: z.boolean().optional() })), asyncHandler(async (req, res) => {
  if (req.params.id === req.user!.id) throw new AppError(400, 'You cannot change your own role or status', 'FORBIDDEN');
  res.json({ data: pub(await prisma.user.update({ where: { id: req.params.id }, data: req.body })) });
}));
