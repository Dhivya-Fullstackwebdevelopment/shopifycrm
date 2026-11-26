import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/http';

export const productsRouter = Router();
productsRouter.use(authenticate);
productsRouter.get('/', validate(z.object({ q: z.string().trim().max(100).optional(), limit: z.coerce.number().int().min(1).max(50).default(15) }), 'query'), asyncHandler(async (req, res) => {
  const { q, limit } = req.query as any;
  const data = await prisma.product.findMany({
    where: q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { variants: { some: { sku: { contains: q, mode: 'insensitive' } } } }] } : {},
    include: { variants: true }, take: limit, orderBy: { title: 'asc' },
  });
  res.json({ data });
}));
