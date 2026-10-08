import React, { useState, useEffect } from 'react';
import {
  Sheet,
  Card,
  Input,
  Switch,
  SegmentedControl,
  Button,
  Dialog,
} from '../../ui';
import { useAppStore } from '../../stores/app-store';
import { useToast } from '../../ui/Toast';
import { benchmark, type BenchRecord } from '../../core/benchmark';
import {
  Laptop,
  Sun,
  Moon,
  Monitor,
  Download,
  Shield,
  Sliders,
  AlertTriangle,
  RotateCcw,
  Gauge,
  Zap,
} from 'lucide-react';

export interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsSheet: React.FC<SettingsSheetProps> = ({ open, onClose }) => {
  const store = useAppStore();
  const { toast } = useToast();

  const [isMobile, setIsMobile] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [deviceName, setDeviceName] = useState(store.settings.deviceName || store.localDevice.name);
  const [benchSizeMB, setBenchSizeMB] = useState(256);
  const [benchRunning, setBenchRunning] = useState<'link' | 'pipeline' | null>(null);
  const [benchResults, setBenchResults] = useState<BenchRecord[]>(benchmark.getResults());

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 1024);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleSaveDeviceName = () => {
    const trimmed = deviceName.trim();
    if (trimmed) {
      store.updateSettings({ deviceName: trimmed });
      toast({ message: 'Device name updated', type: 'success' });
    }
  };

  const handleThemeChange = (theme: 'system' | 'light' | 'dark') => {
    store.updateSettings({ theme });
    if (theme === 'system') {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
  };

  const handleResetEverything = () => {
    localStorage.clear();
    store.reset();
    setShowResetConfirm(false);
    onClose();
    window.location.reload();
  };

  const runBench = async (mode: 'link' | 'pipeline') => {
    if (benchRunning) return;
    setBenchRunning(mode);
    try {
      const bytes = benchSizeMB * 1024 * 1024;
      if (mode === 'link') {
        await benchmark.runLinkTest(bytes);
      } else {
        await benchmark.runPipelineTest(bytes);
      }
      setBenchResults(benchmark.getResults());
      toast({ message: `${mode === 'link' ? 'Link' : 'Pipeline'} test finished`, type: 'success' });
    } catch (err) {
      toast({ message: `Benchmark failed: ${(err as Error).message}`, type: 'error' });
    } finally {
      setBenchRunning(null);
    }
  };

  const lastLink = [...benchResults].reverse().find((r) => r.mode === 'link' && r.role === 'sender');
  const lastPipe = [...benchResults].reverse().find((r) => r.mode === 'pipeline' && r.role === 'sender');
  const benchHint = (() => {
    if (!lastLink || !lastPipe) return null;
    const gap = 1 - lastPipe.mbps / Math.max(0.01, lastLink.mbps);
    if (gap > 0.3) return 'Pipeline is much slower than the link test → app overhead (sender/receiver CPU, storage or hashing) is the bottleneck.';
    if (gap > 0.15) return 'Pipeline trails the link test → moderate app overhead; check long tasks and OPFS/hash times in ?debug=1.';
    return 'Pipeline ≈ link test → the network/SCTP path is the bottleneck (see path type + RTT).';
  })();

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title="Settings"
        description="Configure local transfer preferences"
        position={isMobile ? 'bottom' : 'right'}
      >
        <div className="space-y-4">
          {/* Section 1: Device */}
          <Card padding="sm" className="space-y-3">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
              <Laptop size={15} className="text-[var(--accent)]" /> Device Name
            </div>
            <div className="flex gap-2">
              <Input
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Device Name"
                className="text-[13px]"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={handleSaveDeviceName}
              >
                Save
              </Button>
            </div>
          </Card>

          {/* Section 2: Appearance */}
          <Card padding="sm" className="space-y-3">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
              <Sun size={15} className="text-[var(--accent)]" /> Appearance
            </div>
            <SegmentedControl
              options={[
                { value: 'system', label: 'System', icon: <Monitor size={14} /> },
                { value: 'light', label: 'Light', icon: <Sun size={14} /> },
                { value: 'dark', label: 'Dark', icon: <Moon size={14} /> },
              ]}
              value={store.settings.theme || 'system'}
              onChange={(val) => handleThemeChange(val as 'system' | 'light' | 'dark')}
            />
          </Card>

          {/* Section 3: Receiving */}
          <Card padding="sm" className="space-y-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)] mb-2">
              <Download size={15} className="text-[var(--accent)]" /> Receiving
            </div>
            <Switch
              label="Auto-accept incoming files"
              description="Automatically accept files from approved peers"
              checked={store.settings.autoAccept === 'always'}
              onChange={(val) =>
                store.updateSettings({ autoAccept: val ? 'always' : 'ask_always' })
              }
            />
          </Card>

          {/* Section 3b: Transfer speed */}
          <Card padding="sm" className="space-y-1">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)] mb-2">
              <Zap size={15} className="text-[var(--accent)]" /> Transfer Speed
            </div>
            <Switch
              label="Speed mode"
              description="Maximum throughput: larger send buffers and read blocks; SHA-256 integrity checks are skipped for files over 1 GB (smaller files are always verified)"
              checked={store.settings.speedMode !== false}
              onChange={(val) => store.updateSettings({ speedMode: val })}
            />
          </Card>

          {/* Section 4: Privacy & Security */}
          <Card padding="sm" className="space-y-3">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
              <Shield size={15} className="text-[var(--accent)]" /> Privacy & Security
            </div>
            <div className="space-y-1.5">
              <div className="text-[12px] text-[var(--text-muted)]">WebRTC Routing Policy</div>
              <SegmentedControl
                options={[
                  { value: 'all', label: 'Direct & Relay' },
                  { value: 'relay', label: 'Relay Only' },
                ]}
                value={store.settings.iceTransportPolicy || 'all'}
                onChange={(val) =>
                  store.updateSettings({
                    iceTransportPolicy: val as 'all' | 'relay',
                  })
                }
              />
            </div>
            <div className="pt-1">
              <Switch
                label="Verify integrity (SHA-256)"
                description="Check cryptographic hash for every received chunk"
                checked={store.settings.enableHash ?? true}
                onChange={(val) => store.updateSettings({ enableHash: val })}
              />
            </div>
          </Card>

          {/* Section 7: Advanced (Collapsible) */}
          <Card padding="sm" className="space-y-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="w-full flex items-center justify-between text-[13px] font-semibold text-[var(--text)] cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Sliders size={15} className="text-[var(--text-muted)]" /> Advanced Options
              </div>
              <span className="text-[12px] text-[var(--text-muted)]">
                {showAdvanced ? 'Hide' : 'Show'}
              </span>
            </button>

            {showAdvanced && (
              <div className="pt-2 space-y-3 border-t border-[var(--border)]">
                {/* Speed tests */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--text)]">
                    <Gauge size={14} className="text-[var(--accent)]" /> Link speed test
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                    Link test = raw data-channel ceiling (no file/storage/hash). Pipeline test = the
                    real transfer path. Compare both to find the bottleneck.
                  </p>
                  <SegmentedControl
                    options={[
                      { value: '64', label: '64 MB' },
                      { value: '256', label: '256 MB' },
                      { value: '1024', label: '1 GB' },
                    ]}
                    value={String(benchSizeMB)}
                    onChange={(val) => setBenchSizeMB(Number(val))}
                  />
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={benchRunning === 'link'}
                      disabled={!store.isConnected || benchRunning !== null}
                      onClick={() => void runBench('link')}
                    >
                      Run link test
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={benchRunning === 'pipeline'}
                      disabled={!store.isConnected || benchRunning !== null}
                      onClick={() => void runBench('pipeline')}
                    >
                      Run pipeline test
                    </Button>
                  </div>
                  {!store.isConnected && (
                    <div className="text-[11px] text-[var(--text-muted)]">Connect to a peer to run speed tests.</div>
                  )}
                  {benchResults.length > 0 && (
                    <div className="rounded-[var(--r-sm)] border border-[var(--border)] overflow-hidden">
                      <table className="w-full text-[11px] font-mono">
                        <thead>
                          <tr className="bg-[var(--surface-2)] text-[var(--text-muted)] text-left">
                            <th className="px-2 py-1 font-medium">Test</th>
                            <th className="px-2 py-1 font-medium">Side</th>
                            <th className="px-2 py-1 font-medium">Size</th>
                            <th className="px-2 py-1 font-medium">MB/s</th>
                          </tr>
                        </thead>
                        <tbody>
                          {benchResults.slice(-6).reverse().map((r) => (
                            <tr key={`${r.testId}-${r.role}`} className="border-t border-[var(--border)]">
                              <td className="px-2 py-1">{r.mode}</td>
                              <td className="px-2 py-1">{r.role}</td>
                              <td className="px-2 py-1">{(r.bytes / (1024 * 1024)).toFixed(0)} MB</td>
                              <td className="px-2 py-1 font-semibold text-[var(--text)]">{r.mbps.toFixed(1)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {benchHint && (
                    <div className="text-[11px] text-[var(--text-muted)] leading-relaxed border-l-2 border-[var(--accent)] pl-2">
                      {benchHint}
                    </div>
                  )}
                </div>

                <div className="text-[12px] text-[var(--text-muted)] leading-relaxed">
                  Live metrics: open the app with <span className="font-mono text-[var(--text)]">?debug=1</span> for a
                  1-second overlay (throughput, buffer occupancy, RTT, long tasks).
                </div>

                <Button
                  variant="danger"
                  size="sm"
                  fullWidth
                  icon={<RotateCcw size={14} />}
                  onClick={() => setShowResetConfirm(true)}
                >
                  Reset everything
                </Button>
              </div>
            )}
          </Card>
        </div>
      </Sheet>

      {/* Reset Confirmation Dialog */}
      <Dialog
        open={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        title="Reset All Preferences?"
        description="This will clear your saved settings, local pairing keys, and reset BeamDrop."
        maxWidth="sm"
      >
        <div className="space-y-4 pt-2">
          <div className="p-3 bg-[var(--danger)]/10 border border-[var(--danger)]/25 rounded-[var(--r-md)] text-[12px] text-[var(--danger)] flex items-start gap-2">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <span>Active connections and session history will be cleared.</span>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button variant="ghost" size="sm" onClick={() => setShowResetConfirm(false)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={handleResetEverything}>
              Confirm Reset
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
};
