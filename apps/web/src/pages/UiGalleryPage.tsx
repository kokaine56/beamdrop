import { useState } from 'react';
import {
  Button,
  IconButton,
  Pill,
  Card,
  Sheet,
  Dialog,
  Menu,
  Popover,
  Tooltip,
  Switch,
  SegmentedControl,
  Input,
  TextArea,
  Progress,
  Skeleton,
  Stepper,
  DeviceIcon,
  Kbd,
  useToast,
} from '../ui';
import {
  Send,
  Download,
  Settings,
  MoreVertical,
  Sun,
  Moon,
  Laptop,
  ShieldAlert,
  Search,
} from 'lucide-react';

export function UiGalleryPage() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [sheetBottomOpen, setSheetBottomOpen] = useState(false);
  const [sheetRightOpen, setSheetRightOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [switchVal, setSwitchVal] = useState(true);
  const [segmentedVal, setSegmentedVal] = useState('direct');
  const [inputText, setInputText] = useState('BeamDrop User');
  const [areaText, setAreaText] = useState('Quick message demo');
  const [progressVal, setProgressVal] = useState(64);
  const { toast } = useToast();

  const handleToggleTheme = (newTheme: 'dark' | 'light') => {
    setTheme(newTheme);
    document.documentElement.setAttribute('data-theme', newTheme);
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] p-4 sm:p-8 max-w-5xl mx-auto space-y-10 font-sans pb-24">
      {/* Header & Theme Control */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-[var(--border)]">
        <div>
          <h1 className="text-[24px] font-semibold text-[var(--text)] tracking-tight">
            BeamDrop Primitives Gallery
          </h1>
          <p className="text-[14px] text-[var(--text-muted)] mt-1">
            Component verification system adhering to Triple-A Console Dashboard tokens.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <SegmentedControl
            options={[
              { value: 'dark', label: 'Dark', icon: <Moon size={14} /> },
              { value: 'light', label: 'Light', icon: <Sun size={14} /> },
            ]}
            value={theme}
            onChange={(val) => handleToggleTheme(val as 'dark' | 'light')}
            fullWidth={false}
          />
        </div>
      </div>

      {/* 1. Buttons */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          1. Buttons & Sizes
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="sm">Primary Small</Button>
          <Button variant="primary" size="md">Primary Medium</Button>
          <Button variant="primary" size="lg">Primary Large</Button>
          <Button variant="secondary" icon={<Download size={15} />}>Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button variant="primary" loading>Loading</Button>
          <Button variant="secondary" disabled>Disabled</Button>
        </div>
      </section>

      {/* 2. Icon Buttons */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          2. Icon Buttons (Min 44×44px Touch Targets)
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <IconButton variant="primary" size="md" aria-label="Send">
            <Send size={18} />
          </IconButton>
          <IconButton variant="secondary" size="md" aria-label="Settings">
            <Settings size={18} />
          </IconButton>
          <IconButton variant="ghost" size="md" aria-label="More actions">
            <MoreVertical size={18} />
          </IconButton>
          <IconButton variant="danger" size="md" aria-label="Alert">
            <ShieldAlert size={18} />
          </IconButton>
          <IconButton variant="secondary" size="md" loading aria-label="Loading action">
            <MoreVertical size={18} />
          </IconButton>
        </div>
      </section>

      {/* 3. Pills & Status Badges */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          3. Status Pills (Connection & Progress)
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Pill variant="muted">Waiting for device</Pill>
          <Pill variant="warning" pulse>Waiting for approval</Pill>
          <Pill variant="warning" spinner>Connecting…</Pill>
          <Pill variant="success">Direct · MacBook Pro</Pill>
          <Pill variant="warning">Relayed · Pixel 8</Pill>
          <Pill variant="danger">Disconnected</Pill>
          <Pill variant="accent" interactive onClick={() => alert('Pill clicked')}>
            Tap for diagnostics
          </Pill>
        </div>
      </section>

      {/* 4. Cards & Containers */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          4. Cards
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card padding="md">
            <h3 className="text-[15px] font-semibold text-[var(--text)]">Standard Card</h3>
            <p className="text-[13px] text-[var(--text-muted)] mt-1">
              Surfaced with 1px hairlines and subtle glassmorphic backdrop.
            </p>
          </Card>
          <Card padding="md" interactive onClick={() => alert('Card clicked')}>
            <h3 className="text-[15px] font-semibold text-[var(--text)]">Interactive Card</h3>
            <p className="text-[13px] text-[var(--text-muted)] mt-1">
              Provides subtle hover borders and active tap transitions.
            </p>
          </Card>
        </div>
      </section>

      {/* 5. Inputs & Text Areas */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          5. Inputs & Auto-growing TextArea
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Device Name"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            prefixIcon={<Laptop size={16} />}
            helper="Visible to nearby pairing peers"
          />
          <Input
            label="Search files"
            placeholder="Type file name..."
            prefixIcon={<Search size={16} />}
          />
        </div>
        <div className="mt-4">
          <label className="block text-[13px] font-medium text-[var(--text)] mb-1.5">
            Auto-Growing Composer Dock
          </label>
          <TextArea
            value={areaText}
            onChange={(e) => setAreaText(e.target.value)}
            placeholder="Message peer..."
            minLines={2}
            maxLines={6}
          />
        </div>
      </section>

      {/* 6. Controls (Switch, Segmented, Progress) */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          6. Toggles, Selectors & Progress Tracks
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-[var(--surface)] p-5 border border-[var(--border)] rounded-[var(--r-lg)]">
          <div className="space-y-3">
            <Switch
              label="Auto-accept incoming transfers"
              description="Automatically save files sent by approved paired devices"
              checked={switchVal}
              onChange={setSwitchVal}
            />
            <div className="pt-2">
              <label className="block text-[13px] font-medium text-[var(--text)] mb-2">
                Transport Preference
              </label>
              <SegmentedControl
                options={[
                  { value: 'all', label: 'Any Path' },
                  { value: 'direct', label: 'Direct LAN' },
                  { value: 'relay', label: 'Relay Only' },
                ]}
                value={segmentedVal}
                onChange={setSegmentedVal}
              />
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-[13px] mb-1.5 font-mono tabular-nums">
                <span className="text-[var(--text-muted)]">Transfer Progress</span>
                <span className="font-semibold text-[var(--text)]">{progressVal}%</span>
              </div>
              <Progress value={progressVal} variant="accent" size="md" />
              <div className="flex gap-2 mt-3">
                <Button size="sm" variant="secondary" onClick={() => setProgressVal(Math.max(0, progressVal - 15))}>
                  -15%
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setProgressVal(Math.min(100, progressVal + 15))}>
                  +15%
                </Button>
              </div>
            </div>

            <div className="pt-2">
              <div className="text-[13px] text-[var(--text-muted)] mb-1.5">Indeterminate Transfer</div>
              <Progress indeterminate variant="warning" size="md" />
            </div>
          </div>
        </div>
      </section>

      {/* 7. Stepper & Diagnostics */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          7. Stepper (Guest Connection Staged Progress)
        </h2>
        <Card padding="md">
          <Stepper
            steps={[
              { id: '1', label: 'Reaching signaling server', state: 'completed', description: 'Connected via secure WebSocket' },
              { id: '2', label: 'Joining session', state: 'completed', description: 'Session verified' },
              { id: '3', label: 'Waiting for host approval', state: 'current', description: 'Accept the prompt on the host device' },
              { id: '4', label: 'Connecting securely', state: 'pending', description: 'Negotiating direct WebRTC data channels' },
            ]}
          />
        </Card>
      </section>

      {/* 8. Modals, Sheets, Popovers & Menus */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          8. Sheets, Dialogs, Menus & Overlays
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={() => setSheetBottomOpen(true)}>
            Open Bottom Sheet
          </Button>
          <Button variant="secondary" onClick={() => setSheetRightOpen(true)}>
            Open Side Drawer
          </Button>
          <Button variant="secondary" onClick={() => setDialogOpen(true)}>
            Open Centered Dialog
          </Button>

          {/* Menu */}
          <Menu
            trigger={<Button variant="secondary" iconRight={<MoreVertical size={14} />}>Open Menu</Button>}
            items={[
              { id: 'new', label: 'New session', onClick: () => alert('New session') },
              { id: 'settings', label: 'Settings', onClick: () => alert('Settings') },
              'divider',
              { id: 'end', label: 'End session', destructive: true, onClick: () => alert('Ended') },
            ]}
          />

          {/* Popover */}
          <Popover
            trigger={<Button variant="secondary">Open Popover</Button>}
          >
            {(close) => (
              <div className="space-y-3">
                <div className="font-semibold text-[14px]">Connection Diagnostics</div>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Active connection via Direct Host candidate. RTT ~12ms.
                </p>
                <Button size="sm" variant="primary" fullWidth onClick={close}>
                  Dismiss
                </Button>
              </div>
            )}
          </Popover>

          {/* Tooltip */}
          <Tooltip content="End-to-end encrypted WebRTC channel" position="top">
            <Button variant="ghost">Hover for Tooltip</Button>
          </Tooltip>
        </div>
      </section>

      {/* 9. Toasts */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          9. Toasts
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => toast({ message: 'Files sent successfully', type: 'success' })}
          >
            Success Toast
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => toast({ message: 'Relayed connection fallback', type: 'warning' })}
          >
            Warning Toast
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              toast({
                message: 'Connection timed out',
                type: 'error',
                action: { label: 'Retry', onClick: () => alert('Retrying...') },
              })
            }
          >
            Error with Action
          </Button>
        </div>
      </section>

      {/* 10. Device Icons & Monospace Badges */}
      <section className="space-y-4">
        <h2 className="text-[16px] font-semibold text-[var(--text)] uppercase tracking-wider text-[12px] text-[var(--text-muted)]">
          10. Device Glyphs & Keyboard Badges
        </h2>
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2">
            <DeviceIcon name="iPhone 15" size={22} className="text-[var(--accent)]" />
            <span className="text-[13px]">iPhone</span>
          </div>
          <div className="flex items-center gap-2">
            <DeviceIcon name="MacBook Pro" size={22} className="text-[var(--accent)]" />
            <span className="text-[13px]">MacBook</span>
          </div>
          <div className="flex items-center gap-2">
            <DeviceIcon name="Windows PC" size={22} className="text-[var(--accent)]" />
            <span className="text-[13px]">Windows</span>
          </div>
          <div className="flex items-center gap-2">
            <DeviceIcon name="iPad Air" size={22} className="text-[var(--accent)]" />
            <span className="text-[13px]">iPad</span>
          </div>
          <div className="flex items-center gap-2 text-[13px]">
            <span>Send message:</span> <Kbd>Enter</Kbd>
          </div>
          <div className="flex items-center gap-2 text-[13px]">
            <span>New line:</span> <Kbd>Shift</Kbd> + <Kbd>Enter</Kbd>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[13px] text-[var(--text-muted)]">Skeleton:</span>
            <Skeleton width={80} height={18} rounded="md" />
          </div>
        </div>
      </section>

      {/* Sheets and Dialog Instances */}
      <Sheet
        open={sheetBottomOpen}
        onClose={() => setSheetBottomOpen(false)}
        title="Bottom Sheet"
        description="Optimized for thumb ergonomics on mobile devices"
        position="bottom"
      >
        <p className="text-[13px] text-[var(--text-muted)]">
          Content inside bottom sheet with safe-area insets.
        </p>
        <Button variant="primary" fullWidth onClick={() => setSheetBottomOpen(false)}>
          Close
        </Button>
      </Sheet>

      <Sheet
        open={sheetRightOpen}
        onClose={() => setSheetRightOpen(false)}
        title="Side Drawer"
        description="Desktop utility drawer for settings"
        position="right"
      >
        <p className="text-[13px] text-[var(--text-muted)]">
          Right side drawer with 420px max width.
        </p>
        <Button variant="primary" fullWidth onClick={() => setSheetRightOpen(false)}>
          Close
        </Button>
      </Sheet>

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="Centered Dialog"
        description="Focused modal for device pairing approvals"
        maxWidth="md"
      >
        <p className="text-[13px] text-[var(--text-muted)] mb-4">
          Pixel 8 wants to establish a peer-to-peer data connection.
        </p>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={() => setDialogOpen(false)}>Deny</Button>
          <Button variant="primary" onClick={() => setDialogOpen(false)}>Approve</Button>
        </div>
      </Dialog>
    </div>
  );
}
