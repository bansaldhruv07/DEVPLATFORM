import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { allowedOrigins } from './config/env';
import { isDatabaseConnected } from './config/database';
import type { Deps } from './deps';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { accountRoutes } from './routes/account';
import { activityRoutes } from './routes/activity';
import { analysisRoutes } from './routes/analyses';
import { assistRoutes } from './routes/assist';
import { authRoutes } from './routes/auth';
import { boardRoutes } from './routes/boards';
import { conversationRoutes } from './routes/conversations';
import { indexRoutes } from './routes/indexes';
import { insightRoutes } from './routes/insights';
import { jobRoutes, notificationRoutes } from './routes/jobs';
import { repoRoutes } from './routes/repos';
import { repositoryRoutes } from './routes/repositories';
import { reviewRoutes } from './routes/reviews';
import { searchRoutes } from './routes/search';
import { webhookRoutes } from './routes/webhooks';

export const createApp = (deps: Deps) => {
  const app = express();
  app.set('trust proxy', deps.env.TRUST_PROXY);

  app.use(helmet());
  // An exact allow-list. Other origins get no CORS headers, so browsers block them.
  app.use(
    cors({
      origin: allowedOrigins(deps.env),
      credentials: true,
      exposedHeaders: ['X-Request-Id'],
    })
  );
  app.use(requestLogger);
  // Before the JSON parser: the signature is checked against the bytes as sent.
  app.use('/api/v1/webhooks', webhookRoutes(deps));
  app.use(express.json({ limit: '300kb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    const database = isDatabaseConnected();
    // A failing status code lets the hosting platform notice and restart the service.
    res.status(database ? 200 : 503).json({
      status: database ? 'ok' : 'degraded',
      database: database ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  });

  // Readiness is separate from liveness, so that a Redis outage takes the service
  // out of rotation without making the platform restart it in a loop.
  app.get('/ready', async (_req, res) => {
    const database = isDatabaseConnected();
    const cache = await deps.cache.ping();
    res.status(database && cache ? 200 : 503).json({
      status: database && cache ? 'ready' : 'unavailable',
      database: database ? 'connected' : 'disconnected',
      cache: cache ? deps.cache.kind : 'unreachable',
    });
  });

  const api = express.Router();
  api.use('/auth', authRoutes(deps));
  api.use('/account', accountRoutes(deps));
  api.use('/analyses', analysisRoutes(deps));
  api.use('/conversations', conversationRoutes(deps));
  api.use('/jobs', jobRoutes(deps));
  api.use('/search', searchRoutes(deps));
  api.use('/notifications', notificationRoutes(deps));
  api.use('/indexes', indexRoutes(deps));
  api.use('/reviews', reviewRoutes(deps));
  api.use('/repos', repoRoutes(deps));
  api.use('/repositories', repositoryRoutes(deps));
  // These routers define their own full paths and authenticate per request.
  api.use(scoped(['/boards', '/tasks'], boardRoutes(deps)));
  api.use(scoped(['/code', '/planner'], assistRoutes(deps)));
  api.use(activityRoutes(deps));
  api.use(insightRoutes(deps));
  app.use('/api/v1', api);

  app.use((_req, res) => {
    res.status(404).json({ success: false, message: 'Route not found', code: 'not_found' });
  });
  app.use(errorHandler);

  return app;
};

/** Only enter a router for its own paths, so its middleware does not affect others. */
const scoped =
  (prefixes: string[], router: express.Router): express.RequestHandler =>
  (req, res, next) =>
    prefixes.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`))
      ? router(req, res, next)
      : next();
