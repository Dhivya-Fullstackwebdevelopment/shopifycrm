import { NextFunction, Request, RequestHandler, Response } from 'express';

export class AppError extends Error {
  constructor(public status: number, message: string, public code = 'ERROR', public details?: unknown) {
    super(message);
  }
}
export const notFound = (what = 'Resource') => new AppError(404, `${what} not found`, 'NOT_FOUND');

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = (d: unknown) => (d === null || d === undefined ? 0 : Number(d));

export function paginationMeta(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}
