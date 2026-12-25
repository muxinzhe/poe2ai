import { Router } from 'express';
import { HttpError } from '../httpError.js';
import type { PoeAuthService } from '../services/poeAuth.js';
import { asyncHandler } from './asyncHandler.js';
import type { BuildSession } from './session.js';

export function createAuthRouter(poeAuth: PoeAuthService, session: BuildSession): Router {
  const router = Router();

  router.get(
    '/status',
    asyncHandler(async (_req, res) => {
      const status = await poeAuth.getStatus();
      res.json(status);
    }),
  );

  router.post(
    '/login',
    asyncHandler(async (_req, res) => {
      const result = await poeAuth.startLogin();
      res.json(result);
    }),
  );

  router.post(
    '/logout',
    asyncHandler(async (_req, res) => {
      await poeAuth.logout();
      res.json({ ok: true });
    }),
  );

  router.post(
    '/refresh',
    asyncHandler(async (_req, res) => {
      const status = await poeAuth.refreshToken();
      res.json(status);
    }),
  );

  router.get(
    '/characters',
    asyncHandler(async (req, res) => {
      const realm = typeof req.query.realm === 'string' && req.query.realm.trim()
        ? req.query.realm.trim()
        : 'poe2';
      const characters = await poeAuth.listCharacters(realm);
      res.json({ characters });
    }),
  );

  router.post(
    '/import',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as {
        characterName?: unknown;
        realm?: unknown;
        existingBuildId?: unknown;
      };
      if (typeof body.characterName !== 'string' || !body.characterName.trim()) {
        throw new HttpError(400, 'characterName is required');
      }
      const detail = await session.importPoeCharacter({
        characterName: body.characterName,
        realm: typeof body.realm === 'string' ? body.realm : undefined,
        existingBuildId:
          typeof body.existingBuildId === 'string' && body.existingBuildId.trim()
            ? body.existingBuildId.trim()
            : undefined,
      });
      res.json(detail);
    }),
  );

  return router;
}
