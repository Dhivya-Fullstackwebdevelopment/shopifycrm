import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../../config/env';
import { authenticate, managerUp } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { AppError, asyncHandler } from '../../utils/http';
import * as svc from './imports.service';

const upload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => (['.csv', '.xlsx'].includes(path.extname(file.originalname).toLowerCase()) ? cb(null, true) : cb(new AppError(400, 'Only .csv and .xlsx files are supported', 'BAD_FILE_TYPE'))),
});
export const importsRouter = Router();
importsRouter.use(authenticate, managerUp);
importsRouter.get('/template', (_req, res) => { res.setHeader('Content-Type', 'text/csv'); res.setHeader('Content-Disposition', 'attachment; filename="orders-import-template.csv"'); res.send(svc.TEMPLATE_CSV); });
importsRouter.post('/upload', upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new AppError(400, 'No file uploaded (field name "file")', 'NO_FILE');
  res.status(201).json({ data: await svc.createJob(req.file, req.user!.id) });
}));
importsRouter.post('/preview', validate(svc.previewSchema), asyncHandler(async (req, res) => res.json({ data: await svc.previewJob(req.body.jobId, req.body.mapping, req.body.duplicateMode, req.user!.id) })));
importsRouter.post('/confirm', validate(z.object({ jobId: z.string(), mapping: svc.mappingSchema.optional(), duplicateMode: z.enum(['skip', 'update']).optional() })), asyncHandler(async (req, res) =>
  res.status(202).json({ data: await svc.confirmJob(req.body.jobId, req.body.mapping, req.body.duplicateMode, req.user!.id) })));
importsRouter.get('/:id/status', asyncHandler(async (req, res) => res.json({ data: await svc.jobStatus(req.params.id, req.user!.id) })));
importsRouter.get('/:id/errors', asyncHandler(async (req, res) => res.json({ data: await svc.jobErrors(req.params.id, req.user!.id) })));
importsRouter.get('/:id/report', validate(z.object({ type: z.enum(['errors', 'failed', 'success']).default('errors') }), 'query'), asyncHandler(async (req, res) => {
  const type = (req.query as any).type;
  res.setHeader('Content-Type', 'text/csv'); res.setHeader('Content-Disposition', `attachment; filename="import-${type}-report.csv"`);
  res.send(await svc.jobReport(req.params.id, req.user!.id, type));
}));
