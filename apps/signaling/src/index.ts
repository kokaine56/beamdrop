import Fastify from 'fastify';
import fastifyWebsocket from '@fastify/websocket';
import fastifyCors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { API_PREFIX } from '@beamdrop/protocol';
import { CreateSessionRequestSchema } from '@beamdrop/protocol';
import { createSession, getSessionCount, startCleanupInterval } from './sessions.js';
import { handleWebSocketMessage, handleWebSocketClose } from './ws-handler.js';

// ─── Server Setup ───────────────────────────────────────────────────────────

const PORT = parseInt(process.env.PORT ?? '3001', 10);
const HOST = process.env.HOST ?? '0.0.0.0';

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
  },
});

// ─── Plugins ────────────────────────────────────────────────────────────────

await app.register(fastifyCors, {
  origin: process.env.CORS_ORIGIN ?? '*',
  methods: ['GET', 'POST', 'HEAD', 'OPTIONS'],
});

await app.register(fastifyWebsocket);

// ─── HTTP API Routes ────────────────────────────────────────────────────────

/** Health check */
app.get(`${API_PREFIX}/health`, async () => {
  return {
    status: 'ok',
    activeSessions: getSessionCount(),
    uptime: process.uptime(),
  };
});

/** Root Health check for hosting platforms */
app.get('/health', async () => {
  return { status: 'ok' };
});

app.get('/healthz', async () => {
  return { status: 'ok' };
});

/** Create a new session */
app.post(`${API_PREFIX}/sessions`, async (request, reply) => {
  const parsed = CreateSessionRequestSchema.safeParse(request.body);
  if (!parsed.success) {
    return reply.status(400).send({
      error: 'Invalid request',
      details: parsed.error.flatten(),
    });
  }

  const { joinTokenHash, deviceName } = parsed.data;
  const session = createSession(joinTokenHash, deviceName);

  return reply.status(201).send({
    sessionId: session.id,
    hostToken: session.hostToken,
    expiresAt: new Date(session.expiresAt).toISOString(),
    iceServers: session.iceServers,
  });
});

// ─── WebSocket Route ────────────────────────────────────────────────────────

app.register(async function (fastify) {
  fastify.get('/ws', { websocket: true }, (socket, _req) => {
    socket.on('message', (raw) => {
      handleWebSocketMessage(socket, raw);
    });

    socket.on('close', () => {
      handleWebSocketClose(socket);
    });

    socket.on('error', (err) => {
      app.log.error({ err }, 'WebSocket error');
      handleWebSocketClose(socket);
    });
  });
});

// ─── Static Files & SPA Fallback ────────────────────────────────────────────

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const candidates = [
  process.env.WEB_DIST_PATH,
  path.resolve(__dirname, '../../web/dist'),
  path.resolve(__dirname, '../web/dist'),
  path.resolve(process.cwd(), 'apps/web/dist'),
  path.resolve(process.cwd(), 'web/dist'),
  '/app/apps/web/dist',
];

const webDistPath = candidates.find((p) => p && fs.existsSync(p));

if (webDistPath) {
  app.log.info(`Serving web client static assets from: ${webDistPath}`);
  await app.register(fastifyStatic, {
    root: webDistPath,
    prefix: '/',
  });

  // SPA fallback for client-side routing
  app.setNotFoundHandler((request, reply) => {
    const url = request.raw.url || '';
    if (url.startsWith('/api') || url.startsWith('/ws')) {
      reply.status(404).send({ error: 'Not Found' });
    } else {
      reply.sendFile('index.html');
    }
  });
}

// ─── Start ──────────────────────────────────────────────────────────────────

startCleanupInterval();

try {
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`BeamDrop server running on ${HOST}:${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
