import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { AppError } from '../utils/http';

export interface AuthUser { id: string; email: string; name: string; role: Role }
declare global { namespace Express { interface Request { user?: AuthUser } } }

export const signAccess = (u: { id: string; role: Role }) =>
  jwt.sign({ sub: u.id, role: u.role }, env.JWT_ACCESS_SECRET, { expiresIn: env.ACCESS_TOKEN_TTL } as jwt.SignOptions);
export const signRefresh = (u: { id: string }) =>
  jwt.sign({ sub: u.id, typ: 'refresh' }, env.JWT_REFRESH_SECRET, { expiresIn: env.REFRESH_TOKEN_TTL } as jwt.SignOptions);

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) throw new AppError(401, 'Authentication required', 'UNAUTHENTICATED');
    let payload: jwt.JwtPayload;
    try {
      payload = jwt.verify(h.slice(7), env.JWT_ACCESS_SECRET) as jwt.JwtPayload;
    } catch (e: any) {
      throw new AppError(401, e.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token', 'UNAUTHENTICATED');
    }
    const user = await prisma.user.findUnique({ where: { id: String(payload.sub) } });
    if (!user || !user.isActive) throw new AppError(401, 'Account unavailable', 'UNAUTHENTICATED');
    req.user = { id: user.id, email: user.email, name: user.name, role: user.role };
    next();
  } catch (e) { next(e); }
}

/** ADMIN always passes. Pass additional roles (e.g. 'MANAGER') that may also access the route. */
export const requireRole = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) return next(new AppError(401, 'Authentication required', 'UNAUTHENTICATED'));
  if (req.user.role !== 'ADMIN' && !roles.includes(req.user.role))
    return next(new AppError(403, 'You do not have permission to perform this action', 'FORBIDDEN'));
  next();
};
export const managerUp = requireRole('MANAGER');
export const adminOnly = requireRole();
