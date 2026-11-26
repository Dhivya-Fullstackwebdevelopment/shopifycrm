import { NextFunction, Request, Response } from 'express';
import { ZodTypeAny } from 'zod';

type Part = 'body' | 'query' | 'params';
/** Validates and replaces req[part] with the parsed (coerced, stripped) value. */
export const validate = (schema: ZodTypeAny, part: Part = 'body') => (req: Request, _res: Response, next: NextFunction) => {
  const r = schema.safeParse(req[part]);
  if (!r.success) return next(r.error);
  Object.defineProperty(req, part, { value: r.data, writable: true, configurable: true });
  next();
};
