import { Router } from 'express';
import {
  createBusyBlockInputSchema,
  localDateSchema,
  setCycleOverrideInputSchema,
  setDayTypeInputSchema,
  updateBusyBlockInputSchema,
} from '@elastic-reminder/domain';
import type { ServerContainer } from '../container.js';
import { pathParam } from '../http.js';

export function dayContextRouter(container: ServerContainer): Router {
  const router = Router();
  const dayContext = container.services.dayContext;

  router.get('/', async (req, res) => {
    const from = localDateSchema.parse(String(req.query.from ?? ''));
    const to = localDateSchema.parse(String(req.query.to ?? ''));
    res.json(await dayContext.listRange(from, to));
  });

  router.patch('/:date/busy-blocks/:blockId', async (req, res) => {
    const input = updateBusyBlockInputSchema.parse(req.body);
    res.json(await dayContext.updateBusyBlock(pathParam(req, 'date'), pathParam(req, 'blockId'), input));
  });

  router.get('/:date', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    res.json(await dayContext.getContext(date));
  });

  router.put('/:date/day-type', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    const { dayType } = setDayTypeInputSchema.parse(req.body);
    res.json(await dayContext.setDayType(date, dayType));
  });

  router.put('/:date/cycle-override', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    const { override } = setCycleOverrideInputSchema.parse(req.body);
    res.json(await dayContext.setCycleOverride(date, override));
  });

  router.post('/:date/busy-blocks', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    const input = createBusyBlockInputSchema.parse(req.body);
    res.status(201).json(await dayContext.addBusyBlock(date, input));
  });

  router.delete('/:date/busy-blocks/:blockId', async (req, res) => {
    const date = localDateSchema.parse(pathParam(req, 'date'));
    res.json(await dayContext.removeBusyBlock(date, pathParam(req, 'blockId')));
  });

  return router;
}
