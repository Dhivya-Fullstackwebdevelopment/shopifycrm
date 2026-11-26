import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../../config/env';
import { authenticate, managerUp } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { AppError, asyncHandler } from '../../utils/http';
import * as svc from './customers.service';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 } });
const ids = z.object({ ids: z.array(z.string()).min(1).max(1000) });

export const customersRouter = Router();
customersRouter.use(authenticate);
customersRouter.get('/', validate(svc.customerList, 'query'), asyncHandler(async (req, res) => res.json(await svc.listCustomers(req.query as any))));
customersRouter.get('/export', managerUp, asyncHandler(async (req, res) => {
  res.setHeader('Content-Type', 'text/csv'); res.setHeader('Content-Disposition', 'attachment; filename="customers.csv"');
  res.send(await svc.exportCustomersCsv(req.query.q as string | undefined));
}));
customersRouter.post('/bulk-import', managerUp, upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file || !/\.csv$/i.test(req.file.originalname)) throw new AppError(400, 'Upload a .csv file with columns name,email,phone', 'BAD_FILE');
  res.json({ data: await svc.importCustomersCsv(req.file.buffer, req.user!.id) });
}));
customersRouter.post('/bulk-delete', managerUp, validate(ids), asyncHandler(async (req, res) => res.json({ data: await svc.bulkDeleteCustomers(req.body.ids, req.user!.id) })));
customersRouter.post('/bulk-restore', managerUp, validate(ids), asyncHandler(async (req, res) => res.json({ data: await svc.bulkDeleteCustomers(req.body.ids, req.user!.id, true) })));
customersRouter.post('/', validate(svc.customerInput), asyncHandler(async (req, res) => res.status(201).json({ data: await svc.createCustomer(req.body, req.user!.id) })));
customersRouter.get('/:id', asyncHandler(async (req, res) => res.json({ data: await svc.getCustomer(req.params.id) })));
customersRouter.put('/:id', validate(svc.customerInput.partial()), asyncHandler(async (req, res) => res.json({ data: await svc.updateCustomer(req.params.id, req.body) })));
customersRouter.delete('/:id', managerUp, asyncHandler(async (req, res) => res.json({ data: await svc.bulkDeleteCustomers([req.params.id], req.user!.id) })));
