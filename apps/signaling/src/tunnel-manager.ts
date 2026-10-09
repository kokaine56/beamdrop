import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';

export class TunnelManager {
  private process: ChildProcess | null = null;
  private currentUrl: string | null = null;
  private executablePath: string | null = null;
  private isStarting = false;
  private startPromise: Promise<string | null> | null = null;

  constructor() {
    this.executablePath = this.findCloudflared();
  }

  /** Locate cloudflared binary */
  private findCloudflared(): string | null {
    const candidates = [
      'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
      'C:\\Program Files\\cloudflared\\cloudflared.exe',
      path.resolve(process.cwd(), 'bin/cloudflared.exe'),
      path.resolve(process.cwd(), 'cloudflared.exe'),
    ];

    for (const cand of candidates) {
      if (fs.existsSync(cand)) {
        return cand;
      }
    }

    // Check system PATH
    const pathDirs = (process.env.PATH || '').split(path.delimiter);
    const exeName = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
    for (const dir of pathDirs) {
      const full = path.join(dir, exeName);
      if (fs.existsSync(full)) {
        return full;
      }
    }

    return null;
  }

  isAvailable(): boolean {
    return Boolean(this.executablePath);
  }

  isActive(): boolean {
    return Boolean(this.process && this.currentUrl);
  }

  getUrl(): string | null {
    return this.currentUrl;
  }

  async start(targetUrl = 'https://localhost:5173'): Promise<string | null> {
    if (this.isActive() && this.currentUrl) {
      return this.currentUrl;
    }

    if (this.isStarting && this.startPromise) {
      return this.startPromise;
    }

    if (!this.executablePath) {
      console.warn('[Tunnel] cloudflared binary not found on system.');
      return null;
    }

    this.isStarting = true;
    this.startPromise = new Promise<string | null>((resolve) => {
      const args = ['tunnel', '--url', targetUrl, '--no-tls-verify'];
      console.log(`[Tunnel] Launching cloudflared tunnel pointing to ${targetUrl}...`);

      try {
        const child = spawn(this.executablePath!, args, {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });

        this.process = child;
        const regex = /https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/;
        let resolved = false;

        const timeout = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            this.isStarting = false;
            console.warn('[Tunnel] Timed out waiting for tunnel URL from cloudflared.');
            resolve(this.currentUrl);
          }
        }, 15000);

        const handleOutput = (data: Buffer) => {
          const text = data.toString();
          const match = text.match(regex);
          if (match && !resolved) {
            resolved = true;
            clearTimeout(timeout);
            this.currentUrl = match[0];
            this.isStarting = false;
            console.log(`\n🔒 [Tunnel] Verified Secure Public URL: ${this.currentUrl}`);
            console.log('   (Trusted SSL · Zero "Insecure website" warnings on iOS/Android)\n');
            resolve(this.currentUrl);
          }
        };

        child.stdout?.on('data', handleOutput);
        child.stderr?.on('data', handleOutput);

        child.on('error', (err) => {
          console.error('[Tunnel] cloudflared process error:', err);
          this.currentUrl = null;
          this.process = null;
          this.isStarting = false;
          if (!resolved) {
            resolved = true;
            clearTimeout(timeout);
            resolve(null);
          }
        });

        child.on('exit', (code, signal) => {
          console.log(`[Tunnel] cloudflared exited with code ${code}, signal ${signal}`);
          this.currentUrl = null;
          this.process = null;
          this.isStarting = false;
          if (!resolved) {
            resolved = true;
            clearTimeout(timeout);
            resolve(null);
          }
        });
      } catch (err) {
        console.error('[Tunnel] Failed to spawn cloudflared:', err);
        this.isStarting = false;
        resolve(null);
      }
    });

    return this.startPromise;
  }

  stop(): void {
    if (this.process) {
      try {
        this.process.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.process = null;
    }
    this.currentUrl = null;
    this.isStarting = false;
    this.startPromise = null;
    console.log('[Tunnel] Stopped cloudflared tunnel.');
  }
}

export const tunnelManager = new TunnelManager();
