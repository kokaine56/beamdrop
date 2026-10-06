import Fastify from 'fastify';
import fastifyWebsocket from '@fastify/websocket';
import fastifyCors from '@fastify/cors';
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
  methods: ['GET', 'POST', 'OPTIONS'],
});

await app.register(fastifyWebsocket);

// ─── HTTP Routes ────────────────────────────────────────────────────────────

/** Health check */
app.get(`${API_PREFIX}/health`, async () => {
  return {
    status: 'ok',
    activeSessions: getSessionCount(),
    uptime: process.uptime(),
  };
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

// ─── Start ──────────────────────────────────────────────────────────────────

startCleanupInterval();

try {
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`BeamDrop signaling server running on ${HOST}:${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
