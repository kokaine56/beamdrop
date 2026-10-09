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
import { tunnelManager } from './tunnel-manager.js';
import os from 'os';

// ─── Environment & Paths ────────────────────────────────────────────────────

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT ?? '3001', 10);
const HOST = process.env.HOST ?? '0.0.0.0';

const caCandidates = [
  path.resolve(process.cwd(), 'certs/ca.crt'),
  path.resolve(__dirname, '../../../certs/ca.crt'),
  path.resolve(__dirname, '../../certs/ca.crt'),
];

function getCaCertPath(): string | null {
  for (const candidate of caCandidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

// ─── Server Setup ───────────────────────────────────────────────────────────

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? 'info',
  },
});

// ─── Helpers ────────────────────────────────────────────────────────────────

function cleanClientIp(raw?: string): string | undefined {
  if (!raw) return undefined;
  const ip = raw.trim();
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  if (ip === '::1' || ip === '127.0.0.1') return undefined;
  return ip;
}

function getBestLanIp(): string | undefined {
  const interfaces = os.networkInterfaces();
  const addresses: (os.NetworkInterfaceInfo & { name: string })[] = [];

  for (const name of Object.keys(interfaces)) {
    const iface = interfaces[name];
    if (!iface) continue;

    for (const info of iface) {
      if (info.family === 'IPv4' && !info.internal) {
        addresses.push({ ...info, name });
      }
    }
  }

  const filtered = addresses.filter((a) => {
    const lowerName = a.name.toLowerCase();
    return (
      !lowerName.includes('veth') &&
      !lowerName.includes('docker') &&
      !lowerName.includes('wsl') &&
      !lowerName.includes('virtual') &&
      !lowerName.includes('vmware') &&
      !lowerName.includes('hyper-v') &&
      !lowerName.includes('tailscale') &&
      !lowerName.includes('zerotier') &&
      !lowerName.includes('vpn')
    );
  });

  filtered.sort((a, b) => {
    const aName = a.name.toLowerCase();
    const bName = b.name.toLowerCase();

    const aIsUsb = aName.includes('usb') || aName.includes('rndis') || aName.includes('tether');
    const bIsUsb = bName.includes('usb') || bName.includes('rndis') || bName.includes('tether');
    if (aIsUsb && !bIsUsb) return -1;
    if (!aIsUsb && bIsUsb) return 1;

    const aIsWifi = aName.includes('wi-fi') || aName.includes('wlan');
    const bIsWifi = bName.includes('wi-fi') || bName.includes('wlan');
    if (aIsWifi && !bIsWifi) return -1;
    if (!aIsWifi && bIsWifi) return 1;

    const aIsEth = aName.includes('ethernet') || aName.includes('eth');
    const bIsEth = bName.includes('ethernet') || bName.includes('eth');
    if (aIsEth && !bIsEth) return -1;
    if (!aIsEth && bIsEth) return 1;

    return 0;
  });

  return filtered.length > 0 ? filtered[0].address : (addresses.length > 0 ? addresses[0].address : undefined);
}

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

/** CA Certificate download endpoint */
app.get(`${API_PREFIX}/ca.crt`, async (_request, reply) => {
  const caPath = getCaCertPath();
  if (!caPath) {
    return reply.status(404).send({ error: 'Root CA certificate not found' });
  }
  const stream = fs.createReadStream(caPath);
  reply.header('Content-Type', 'application/x-x509-ca-cert');
  reply.header('Content-Disposition', 'attachment; filename="beamdrop-ca.crt"');
  return reply.send(stream);
});

app.get('/ca.crt', async (_request, reply) => {
  const caPath = getCaCertPath();
  if (!caPath) {
    return reply.status(404).send({ error: 'Root CA certificate not found' });
  }
  const stream = fs.createReadStream(caPath);
  reply.header('Content-Type', 'application/x-x509-ca-cert');
  reply.header('Content-Disposition', 'attachment; filename="beamdrop-ca.crt"');
  return reply.send(stream);
});

/** Network information including active interfaces and public verified SSL tunnel */
app.get(`${API_PREFIX}/network-info`, async () => {
  const interfaces = os.networkInterfaces();
  const addresses: { address: string; family: string; mac: string; internal: boolean; name: string }[] = [];

  for (const name of Object.keys(interfaces)) {
    const iface = interfaces[name];
    if (!iface) continue;

    for (const info of iface) {
      if (info.family === 'IPv4' && !info.internal) {
        addresses.push({ ...info, name });
      }
    }
  }

  // Filter out virtual adapters and known VPNs
  const filtered = addresses.filter((a) => {
    const lowerName = a.name.toLowerCase();
    return (
      !lowerName.includes('veth') &&
      !lowerName.includes('docker') &&
      !lowerName.includes('wsl') &&
      !lowerName.includes('virtual') &&
      !lowerName.includes('vmware') &&
      !lowerName.includes('hyper-v') &&
      !lowerName.includes('tailscale') &&
      !lowerName.includes('zerotier') &&
      !lowerName.includes('vpn')
    );
  });

  // Sort: USB/Tethering first, then Wi-Fi, then Ethernet, then others
  filtered.sort((a, b) => {
    const aName = a.name.toLowerCase();
    const bName = b.name.toLowerCase();

    const aIsUsb = aName.includes('usb') || aName.includes('rndis') || aName.includes('tether');
    const bIsUsb = bName.includes('usb') || bName.includes('rndis') || bName.includes('tether');
    if (aIsUsb && !bIsUsb) return -1;
    if (!aIsUsb && bIsUsb) return 1;

    const aIsWifi = aName.includes('wi-fi') || aName.includes('wlan');
    const bIsWifi = bName.includes('wi-fi') || bName.includes('wlan');
    if (aIsWifi && !bIsWifi) return -1;
    if (!aIsWifi && bIsWifi) return 1;

    const aIsEth = aName.includes('ethernet') || aName.includes('eth');
    const bIsEth = bName.includes('ethernet') || bName.includes('eth');
    if (aIsEth && !bIsEth) return -1;
    if (!aIsEth && bIsEth) return 1;

    return 0;
  });

  const bestInterface = filtered.length > 0 ? filtered[0] : (addresses.length > 0 ? addresses[0] : { address: '127.0.0.1', name: 'localhost' });

  // Provide available connections
  const available = addresses.map((a) => ({ name: a.name, ip: a.address }));
  const caPath = getCaCertPath();

  return {
    lanIp: bestInterface.address,
    selectedInterface: bestInterface.name,
    available,
    hasCaCert: Boolean(caPath),
    tunnelUrl: tunnelManager.getUrl(),
    tunnelActive: tunnelManager.isActive(),
    tunnelAvailable: tunnelManager.isAvailable(),
  };
});

/** Tunnel management endpoints */
app.get(`${API_PREFIX}/tunnel`, async () => {
  return {
    available: tunnelManager.isAvailable(),
    active: tunnelManager.isActive(),
    url: tunnelManager.getUrl(),
  };
});

app.post(`${API_PREFIX}/tunnel/start`, async () => {
  const url = await tunnelManager.start();
  return {
    success: Boolean(url),
    active: tunnelManager.isActive(),
    url,
  };
});

app.post(`${API_PREFIX}/tunnel/stop`, async () => {
  tunnelManager.stop();
  return {
    success: true,
    active: false,
    url: null,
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

  const { joinTokenHash, deviceName, hostLanIp } = parsed.data;
  const lanIp = hostLanIp || getBestLanIp();
  const session = createSession(joinTokenHash, deviceName, lanIp);

  return reply.status(201).send({
    sessionId: session.id,
    hostToken: session.hostToken,
    expiresAt: new Date(session.expiresAt).toISOString(),
    iceServers: session.iceServers,
  });
});

// ─── WebSocket Route ────────────────────────────────────────────────────────

app.register(async function (fastify) {
  fastify.get('/ws', { websocket: true }, (socket, req) => {
    // Preserve client remote IP when proxied by Vite or Nginx
    const forwarded = req.headers['x-forwarded-for'];
    const rawIp = typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.ip;
    const cleanIp = cleanClientIp(rawIp);
    if (cleanIp) {
      (socket as any)._clientIp = cleanIp;
    }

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

// ─── Cleanup Hooks ──────────────────────────────────────────────────────────

const shutdown = () => {
  tunnelManager.stop();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// ─── Start ──────────────────────────────────────────────────────────────────

startCleanupInterval();

try {
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`BeamDrop server running on ${HOST}:${PORT}`);

  // Log available URLs for the user
  console.log('\n🚀 BeamDrop is ready!');
  console.log(`\n  Local:   http://localhost:${PORT}`);

  const interfaces = os.networkInterfaces();
  const addresses: { ip: string; name: string }[] = [];
  for (const name of Object.keys(interfaces)) {
    const iface = interfaces[name];
    if (!iface) continue;
    for (const info of iface) {
      if (info.family === 'IPv4' && !info.internal) {
        addresses.push({ ip: info.address, name });
      }
    }
  }

  const filtered = addresses.filter((a) => {
    const lower = a.name.toLowerCase();
    return (
      !lower.includes('veth') &&
      !lower.includes('docker') &&
      !lower.includes('wsl') &&
      !lower.includes('virtual') &&
      !lower.includes('vmware') &&
      !lower.includes('hyper-v') &&
      !lower.includes('tailscale') &&
      !lower.includes('zerotier')
    );
  });

  filtered.sort((a, b) => {
    const aName = a.name.toLowerCase();
    const bName = b.name.toLowerCase();

    const aIsUsb = aName.includes('usb') || aName.includes('rndis') || aName.includes('tether');
    const bIsUsb = bName.includes('usb') || bName.includes('rndis') || bName.includes('tether');
    if (aIsUsb && !bIsUsb) return -1;
    if (!aIsUsb && bIsUsb) return 1;

    const aIsWifi = aName.includes('wi-fi') || aName.includes('wlan');
    const bIsWifi = bName.includes('wi-fi') || bName.includes('wlan');
    if (aIsWifi && !bIsWifi) return -1;
    if (!aIsWifi && bIsWifi) return 1;

    const aIsEth = aName.includes('ethernet') || aName.includes('eth');
    const bIsEth = bName.includes('ethernet') || bName.includes('eth');
    if (aIsEth && !bIsEth) return -1;
    if (!aIsEth && bIsEth) return 1;
    return 0;
  });

  const bestIp = filtered.length > 0 ? filtered[0].ip : (addresses.length > 0 ? addresses[0].ip : null);

  if (bestIp) {
    console.log(`  Network: http://${bestIp}:${PORT}`);
    console.log(`  Interface: ${filtered.length > 0 ? filtered[0].name : addresses[0].name}`);
  }

  // Auto-launch verified SSL tunnel for mobile devices if available
  if (tunnelManager.isAvailable() && process.env.DISABLE_TUNNEL !== 'true') {
    tunnelManager
      .start()
      .then((url) => {
        if (url) {
          console.log(`\n  🔒 Verified SSL URL: ${url}`);
          console.log('     (Mobile devices trust this automatically with ZERO security warnings)\n');
        }
      })
      .catch((e) => {
        console.warn('[Tunnel] Auto-start notice:', e);
      });
  }

  console.log('\n');
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
