import { Router } from 'express';
import { z } from 'zod';
import { localDateSchema, timeSlotSchema } from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';
import { pathParam } from '../http.js';

const todayQuerySchema = z.object({ date: localDateSchema });
const replaceBodySchema = z.object({ taskId: z.string().min(1) });
const slotBodySchema = z.object({ date: localDateSchema, slot: timeSlotSchema.nullable() });

export function todayRouter(container: ServerContainer): Router {
  const router = Router();
  const { today, dailyFlow } = container.services;

  router.get('/', async (req, res) => {
    const { date } = todayQuerySchema.parse(req.query);
    res.json(await today.getToday(date));
  });

  router.post('/open', async (req, res) => {
    const { date } = todayQuerySchema.parse(req.body);
    res.json(await dailyFlow.openDay(date));
  });

  router.post('/close', async (req, res) => {
    const { date } = todayQuerySchema.parse(req.body);
    res.json(await dailyFlow.closeDay(date));
  });

  router.post('/recycle', async (req, res) => {
    const { date } = todayQuerySchema.parse(req.body);
    res.json(await today.recycleUnfinished(date));
  });

  router.post('/entries/:entryId/complete', async (req, res) => {
    const { date } = todayQuerySchema.parse(req.body);
    await today.completeEntry(date, pathParam(req, 'entryId'));
    res.status(204).end();
  });

  router.put('/entries/:entryId/slot', async (req, res) => {
    const { date, slot } = slotBodySchema.parse(req.body);
    res.json(await today.setEntrySlot(date, pathParam(req, 'entryId'), slot));
  });

  router.post('/entries/:entryId/skip', async (req, res) => {
    const { date } = todayQuerySchema.parse(req.body);
    await today.skipEntry(date, pathParam(req, 'entryId'));
    res.status(204).end();
  });

  router.post('/entries/:entryId/return', async (req, res) => {
    const { date } = todayQuerySchema.parse(req.body);
    res.json(await today.returnToPool(date, pathParam(req, 'entryId')));
  });

  router.post('/entries/:entryId/replace', async (req, res) => {
    const { date } = todayQuerySchema.parse(req.body);
    const { taskId } = replaceBodySchema.parse(req.body);
    res.json(await today.replaceEntry(date, pathParam(req, 'entryId'), taskId));
  });

  return router;
}
