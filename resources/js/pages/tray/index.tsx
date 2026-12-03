import { useEffect, useState, useTransition } from 'react';
import {
    Activity,
    ExternalLink,
    FolderGit2,
    Maximize2,
    Play,
    PowerOff,
    RefreshCw,
    Settings,
    Wrench,
    Layers,
    ChevronDown,
    Check,
    Server,
    Square,
    Plus,
} from 'lucide-react';
import TrayLayout from '@/layouts/tray-layout';
import ConfirmModal from '@/components/confirm-modal';
import ToolLogo, { brandIcon } from '@/components/tool-logo';
import EditorLogo from '@/components/editor-logo';
import ProviderLogo from '@/components/provider-logo';
import ConcentricRadialGauge from '@/components/metrics/concentric-radial-gauge';
import { openExternalUrl } from '@/lib/open-external';
import { sendJson } from '@/lib/http';
import { NativeEvents, onNativeEvent } from '@/lib/native-events';
import { cn } from '@/lib/utils';

type ServerItem = {
    id: number;
    name: string;
    role: string;
    provider: string;
    status: string;
    context?: string | null;
    isPrimary?: boolean;
    isLocal?: boolean;
};

type ProjectItem = {
    id: number;
    name: string;
    path: string;
    webHost?: string | null;
    exists: boolean;
};

type LocalProjectItem = {
    id: number;
    name: string;
    path: string;
    exists: boolean;
    framework?: string | null;
    webHost?: string | null;
    domain?: string | null;
    status:
        | 'running'
        | 'paused'
        | 'starting'
        | 'stopping'
        | 'down'
        | 'uninitialized';
    statusLabel: string;
    statusTone: 'ok' | 'warn' | 'busy' | 'muted';
    replicas?: number;
    readyReplicas?: number;
    activeRun?: {
        id: number;
        label: string;
        kind?: string | null;
        status: string;
    } | null;
};

type ToolItem = {
    id: number;
    tool: string;
    host?: string | null;
    url?: string | null;
};

type PlexEngineTelemetry = {
    ramPercent: number | null;
    cpuPercent: number | null;
    capacityPercent: number;
    ramUsage?: string | null;
    ramLimit: string;
    cpuUsage?: string | null;
    cpuLimit: string;
    capacityUsage: number;
    capacityLimit: number;
    capacityLabel: string;
    capacityUnit: string;
};

type PlexEngine = {
    slot: string;
    driver: string;
    name: string;
    status: 'healthy' | 'degraded';
    statusText: string;
    telemetry?: PlexEngineTelemetry;
};

type PlexItem = {
    initialized: boolean;
    status: 'healthy' | 'degraded';
    statusText: string;
    engines: PlexEngine[];
} | null;

type ActiveRunItem = {
    id: number;
    label: string;
    kind?: string | null;
    status: string;
};

type MetricsItem = {
    cpuPercent?: number | null;
    memoryPercent?: number | null;
    cpuUsage?: string | null;
    memoryUsage?: string | null;
} | null;

type TrayProps = {
    activeTab?: 'projects' | 'clusters';
    servers: ServerItem[];
    selectedServerId?: number | null;
    metrics: MetricsItem;
    projects: ProjectItem[];
    localProjects?: LocalProjectItem[];
    hasRunningLocal?: boolean;
    tools: ToolItem[];
    plex?: PlexItem;
    activeRun: ActiveRunItem | null;
    defaultEditor?: string;
    windows: boolean;
};

function RadialGaugeMini({
    value,
    label,
    color = 'brand',
}: {
    value: number;
    label: string;
    color?: 'brand' | 'tools';
}) {
    const safe = Math.min(100, Math.max(0, value));
    const r = 15;
    const c = 2 * Math.PI * r;
    const offset = c - (safe / 100) * c;
    const strokeColor =
        safe >= 85
            ? 'stroke-destructive'
            : safe >= 70
              ? 'stroke-warning'
              : color === 'brand'
                ? 'stroke-primary'
                : 'stroke-primary';

    return (
        <div className="flex flex-1 items-center gap-2.5 rounded-lg border border-border bg-card p-2 shadow-2xs">
            <div className="relative size-9.5 shrink-0">
                <svg className="size-full -rotate-90" viewBox="0 0 38 38">
                    <circle
                        cx="19"
                        cy="19"
                        r={r}
                        fill="transparent"
                        className="stroke-muted"
                        strokeWidth="3.5"
                    />
                    <circle
                        cx="19"
                        cy="19"
                        r={r}
                        fill="transparent"
                        className={cn(
                            'transition-all duration-500 ease-out',
                            strokeColor,
                        )}
                        strokeWidth="3.5"
                        strokeDasharray={c}
                        strokeDashoffset={offset}
                        strokeLinecap="round"
                    />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center text-xs font-bold text-foreground">
                    {safe}%
                </div>
            </div>
            <div className="flex flex-col truncate">
                <span className="text-xs font-medium text-muted-foreground">
                    {label}
                </span>
                <span className="truncate text-xs font-medium text-muted-foreground">
                    {safe >= 80
                        ? 'Heavy Load'
                        : safe >= 50
                          ? 'Moderate'
                          : 'Optimal'}
                </span>
            </div>
        </div>
    );
}

export default function TrayIndex(initialProps: TrayProps) {
    const [data, setData] = useState<TrayProps>(initialProps);
    const [refreshing, setRefreshing] = useState(false);
    const [actionPending, startTransition] = useTransition();
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [serverMenuOpen, setServerMenuOpen] = useState(false);

    const [activeTab, setActiveTab] = useState<'projects' | 'clusters'>(
        initialProps.activeTab ?? 'projects',
    );

    const [selectedServerId, setSelectedServerId] = useState<number | null>(
        initialProps.selectedServerId ?? initialProps.servers[0]?.id ?? null,
    );

    const activeServer =
        data.servers.find((s) => s.id === selectedServerId) ??
        data.servers.find((s) => s.isPrimary) ??
        data.servers[0];

    const runningLocalCount =
        data.localProjects?.filter((p) => p.status === 'running').length ?? 0;

    const refreshData = async (overrideServerId?: number | null) => {
        setRefreshing(true);
        const targetId =
            overrideServerId !== undefined
                ? overrideServerId
                : selectedServerId;
        const queryParams = new URLSearchParams();
        if (targetId) queryParams.set('server_id', String(targetId));
        if (activeTab) queryParams.set('tab', activeTab);
        const query = queryParams.toString()
            ? `?${queryParams.toString()}`
            : '';
        try {
            const res = await sendJson<TrayProps>(`/tray/data${query}`, 'GET');
            if (res.ok && res.data) {
                setData(res.data);
                if (
                    res.data.selectedServerId &&
                    res.data.selectedServerId !== selectedServerId
                ) {
                    setSelectedServerId(res.data.selectedServerId);
                }
            }
        } catch {
        } finally {
            setRefreshing(false);
        }
    };

    // Refresh immediately on pushed sync events, with a 30s backstop poll.
    useEffect(() => {
        const offWorkloads = onNativeEvent(
            NativeEvents.localWorkloadsSynced,
            () => void refreshData(),
        );
        const offServers = onNativeEvent(
            NativeEvents.serversSynced,
            () => void refreshData(),
        );
        const timer = setInterval(() => {
            void refreshData();
        }, 30000);
        return () => {
            offWorkloads();
            offServers();
            clearInterval(timer);
        };
    }, [selectedServerId, activeTab]);

    const handleTabChange = (tab: 'projects' | 'clusters') => {
        setActiveTab(tab);
        void sendJson('/tray/settings', 'POST', { tab });
    };

    const handleSelectServer = (id: number) => {
        setSelectedServerId(id);
        setServerMenuOpen(false);
        void sendJson('/tray/settings', 'POST', { server_id: id });
        void refreshData(id);
    };

    const openMainWindow = async (path: string = '/') => {
        await sendJson('/tray/open-main', 'POST', { path });
    };

    const openSettings = async () => {
        await sendJson('/tray/open-settings', 'POST');
    };

    const openProject = async (id: number) => {
        await sendJson(`/tray/open-project/${id}`, 'POST');
    };

    const openServerPlex = async (id?: number) => {
        if (!id) return;
        await sendJson(`/tray/open-server/${id}`, 'POST');
    };

    const toggleProject = (
        id: number,
        action?: 'stop' | 'start' | 'up' | 'down',
    ) => {
        startTransition(async () => {
            const verb =
                action === 'stop'
                    ? 'Stopping'
                    : action === 'start'
                      ? 'Resuming'
                      : 'Starting';
            setActionMessage(`${verb} project...`);
            const res = await sendJson<{ success: boolean; message?: string }>(
                `/tray/projects/${id}/toggle`,
                'POST',
                action ? { action } : {},
            );
            if (!res.ok) {
                setActionMessage(
                    res.data?.message || 'Failed to trigger project',
                );
            } else {
                setActionMessage('Task queued');
                await refreshData();
            }
            setTimeout(() => setActionMessage(null), 3000);
        });
    };

    const defaultEditor = data?.defaultEditor ?? 'vscode';
    const editorLabel =
        (
            {
                claude: 'Claude Desktop',
                'claude-code': 'Claude Code',
                antigravity: 'Antigravity',
                opencode: 'OpenCode',
                chatgpt: 'ChatGPT',
                cursor: 'Cursor',
                windsurf: 'Windsurf',
                vscode: 'VS Code',
                phpstorm: 'PhpStorm',
                zed: 'Zed',
                sublime: 'Sublime Text',
            } as Record<string, string>
        )[defaultEditor] ?? 'Editor';

    const openEditor = async (id: number) => {
        await sendJson(`/tray/open-editor/${id}`, 'POST', {
            editor: defaultEditor,
        });
    };

    const [confirmStopLocalOpen, setConfirmStopLocalOpen] = useState(false);

    const stopLocalFleet = () => {
        setConfirmStopLocalOpen(true);
    };

    const confirmStopLocalFleet = () => {
        setConfirmStopLocalOpen(false);
        startTransition(async () => {
            setActionMessage('Stopping local workloads...');
            const res = await sendJson<{ success: boolean; message?: string }>(
                '/tray/stop-all',
                'POST',
            );
            if (!res.ok) {
                setActionMessage(
                    res.data?.message || 'Failed to stop local fleet',
                );
            } else {
                setActionMessage('Stop queued');
                await refreshData();
            }
            setTimeout(() => setActionMessage(null), 3000);
        });
    };

    return (
        <TrayLayout title="LaraKube Control Center">
            <div className="flex h-full flex-col justify-between">
                {/* Header */}
                <div className="border-b border-border bg-muted/60 px-3.5 py-2.5 backdrop-blur-xs">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <span className="flex size-5.5 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground shadow-xs">
                                LK
                            </span>
                            <div>
                                <h1 className="text-xs leading-tight font-semibold tracking-tight text-foreground">
                                    LaraKube Control Center
                                </h1>
                                <p className="text-xs text-muted-foreground">
                                    {activeTab === 'projects'
                                        ? `${(data.localProjects ?? []).length} registered project${(data.localProjects ?? []).length === 1 ? '' : 's'}`
                                        : activeServer
                                          ? `${activeServer.name} • ${activeServer.isLocal ? 'Local k3d' : activeServer.role}`
                                          : 'No active cluster'}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() => void refreshData()}
                                disabled={refreshing}
                                title="Refresh telemetry"
                                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40"
                            >
                                <RefreshCw
                                    className={cn(
                                        'size-3',
                                        refreshing &&
                                            'animate-spin text-destructive',
                                    )}
                                />
                            </button>
                            <button
                                type="button"
                                onClick={() => void openMainWindow()}
                                title="Open main window"
                                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                            >
                                <Maximize2 className="size-3" />
                            </button>
                        </div>
                    </div>

                    {/* Segmented Tab Switcher */}
                    <div className="mt-2.5 flex items-center rounded-lg bg-muted p-0.5 text-xs">
                        <button
                            type="button"
                            onClick={() => handleTabChange('projects')}
                            className={cn(
                                'flex flex-1 items-center justify-center gap-1.5 rounded-md py-1 text-xs font-medium transition',
                                activeTab === 'projects'
                                    ? 'bg-card font-semibold text-foreground shadow-2xs'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            <FolderGit2 className="size-3 text-primary" />
                            <span>Projects</span>
                            {(data.localProjects ?? []).length > 0 && (
                                <span
                                    className={cn(
                                        'py-0.2 ml-0.5 rounded-full px-1.5 font-mono text-xs leading-tight',
                                        data.hasRunningLocal
                                            ? 'bg-success/15 font-semibold text-success'
                                            : 'bg-muted/50 text-muted-foreground',
                                    )}
                                >
                                    {(data.localProjects ?? []).length}
                                </span>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => handleTabChange('clusters')}
                            className={cn(
                                'flex flex-1 items-center justify-center gap-1.5 rounded-md py-1 text-xs font-medium transition',
                                activeTab === 'clusters'
                                    ? 'bg-card font-semibold text-foreground shadow-2xs'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            <Server className="size-3 text-primary" />
                            <span>Clusters</span>
                            {data.servers.length > 0 && (
                                <span className="py-0.2 ml-0.5 rounded-full bg-muted/50 px-1.5 text-xs leading-tight text-muted-foreground">
                                    {data.servers.length}
                                </span>
                            )}
                        </button>
                    </div>

                    {/* Sub-bar for Projects Tab */}
                    {activeTab === 'projects' && (
                        <div className="mt-2">
                            {data.hasRunningLocal ? (
                                <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-amber-600 dark:text-amber-400">
                                    <div className="flex items-center gap-1.5">
                                        <span className="relative flex size-2 shrink-0">
                                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-500 opacity-75" />
                                            <span className="relative inline-flex size-2 rounded-full bg-amber-500" />
                                        </span>
                                        <span className="text-xs font-medium">
                                            {runningLocalCount} local workload
                                            {runningLocalCount === 1
                                                ? ''
                                                : 's'}{' '}
                                            running
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={stopLocalFleet}
                                        disabled={actionPending}
                                        title="Stop all local workloads to cool down laptop fans"
                                        className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-xs font-semibold text-amber-700 hover:bg-amber-500/30 dark:text-amber-300"
                                    >
                                        <PowerOff className="size-2.5" /> Stop
                                        All
                                    </button>
                                </div>
                            ) : (
                                <div className="flex items-center justify-between rounded-lg border border-border bg-card/50 px-2.5 py-1 text-xs text-muted-foreground">
                                    <span className="flex items-center gap-1.5">
                                        <span className="size-1.5 rounded-full bg-success" />
                                        <span>Local workloads idle</span>
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        Fans quiet
                                    </span>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Sub-bar for Clusters Tab */}
                    {activeTab === 'clusters' && (
                        <>
                            {activeServer ? (
                                <button
                                    type="button"
                                    onClick={() =>
                                        setServerMenuOpen((prev) => !prev)
                                    }
                                    className="mt-2 flex w-full items-center justify-between rounded-lg border border-border bg-card/80 px-2.5 py-1.5 text-left text-xs transition hover:bg-card"
                                >
                                    <div className="flex items-center gap-2 overflow-hidden">
                                        <ProviderLogo
                                            provider={activeServer.provider}
                                            size="xs"
                                        />
                                        <div className="truncate">
                                            <span className="truncate font-medium text-foreground">
                                                {activeServer.name}
                                            </span>
                                            <span className="ml-1.5 text-xs text-muted-foreground">
                                                {activeServer.isLocal
                                                    ? 'Local k3d'
                                                    : activeServer.role}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                        <span className="size-1.5 rounded-full bg-success" />
                                        <ChevronDown
                                            className={cn(
                                                'size-3 text-muted-foreground transition-transform duration-150',
                                                serverMenuOpen && 'rotate-180',
                                            )}
                                        />
                                    </div>
                                </button>
                            ) : (
                                <p className="mt-2 text-xs text-muted-foreground">
                                    No active server
                                </p>
                            )}

                            {/* Active Servers Dropdown */}
                            {serverMenuOpen && data.servers.length > 0 && (
                                <div className="mt-1.5 animate-in rounded-lg border border-border bg-card p-1 shadow-lg zoom-in-95 fade-in">
                                    <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
                                        Active Clusters ({data.servers.length})
                                    </div>
                                    <div className="max-h-44 space-y-0.5 overflow-y-auto">
                                        {data.servers.map((s) => {
                                            const isSelected =
                                                s.id === activeServer?.id;
                                            return (
                                                <button
                                                    key={s.id}
                                                    type="button"
                                                    onClick={() =>
                                                        handleSelectServer(s.id)
                                                    }
                                                    className={cn(
                                                        'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition',
                                                        isSelected
                                                            ? 'bg-muted font-medium text-foreground'
                                                            : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                                                    )}
                                                >
                                                    <div className="flex items-center gap-2 overflow-hidden">
                                                        <ProviderLogo
                                                            provider={
                                                                s.provider
                                                            }
                                                            size="xs"
                                                        />
                                                        <div className="truncate">
                                                            <div className="truncate text-xs font-medium text-foreground">
                                                                {s.name}
                                                            </div>
                                                            <div className="truncate text-xs text-muted-foreground capitalize">
                                                                {s.isLocal
                                                                    ? 'Local k3d'
                                                                    : `${s.provider} • ${s.role}`}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="flex shrink-0 items-center gap-1.5">
                                                        <span className="size-1.5 rounded-full bg-success" />
                                                        {isSelected && (
                                                            <Check className="size-3.5 text-primary" />
                                                        )}
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Radial Telemetry Gauges for Selected Server */}
                            {data.metrics && (
                                <div className="mt-2 flex items-center gap-2">
                                    <RadialGaugeMini
                                        value={data.metrics.cpuPercent ?? 0}
                                        label="CPU Load"
                                        color="brand"
                                    />
                                    <RadialGaugeMini
                                        value={data.metrics.memoryPercent ?? 0}
                                        label="RAM Usage"
                                        color="tools"
                                    />
                                </div>
                            )}
                        </>
                    )}

                    {/* Active Run HUD */}
                    {data.activeRun && (
                        <div className="mt-2 flex items-center justify-between rounded-lg border border-destructive/20 bg-destructive/60 px-2 py-1.5 text-destructive shadow-2xs">
                            <div className="flex items-center gap-1.5 overflow-hidden">
                                <span className="relative flex size-2 shrink-0">
                                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
                                    <span className="relative inline-flex size-2 rounded-full bg-primary" />
                                </span>
                                <span className="truncate text-xs font-medium">
                                    {data.activeRun.label}
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={() => void openMainWindow()}
                                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold underline underline-offset-2 hover:opacity-80"
                            >
                                <Activity className="size-2.5" /> View
                            </button>
                        </div>
                    )}

                    {actionMessage && !data.activeRun && (
                        <div className="animate-fade-in mt-1.5 rounded-md bg-muted px-2 py-1 text-center text-xs font-medium text-muted-foreground">
                            {actionMessage}
                        </div>
                    )}
                </div>

                {/* Body Content */}
                <div className="flex-1 space-y-3 overflow-y-auto p-3">
                    {activeTab === 'projects' ? (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between px-0.5">
                                <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                                    <FolderGit2 className="size-3 text-primary" />{' '}
                                    Local Projects (
                                    {(data.localProjects ?? []).length})
                                </span>
                                <button
                                    type="button"
                                    onClick={() => void openMainWindow()}
                                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-foreground"
                                >
                                    <Plus className="size-3" /> Add Project
                                </button>
                            </div>

                            {(data.localProjects ?? []).length === 0 ? (
                                <div className="rounded-lg border border-dashed border-border p-4 text-center">
                                    <p className="text-xs font-medium text-foreground">
                                        No local projects
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        Register projects in LaraKube to control
                                        workloads from your menu bar.
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => void openMainWindow()}
                                        className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground shadow-xs hover:bg-primary/90"
                                    >
                                        <Plus className="size-3" /> Add Project
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-1.5">
                                    {(data.localProjects ?? []).map(
                                        (project) => {
                                            const isRunning =
                                                project.status === 'running';
                                            const isStarting =
                                                project.status === 'starting';
                                            const isStopping =
                                                project.status === 'stopping';
                                            const isPaused =
                                                project.status === 'paused';
                                            const isDown =
                                                project.status === 'down' ||
                                                project.status ===
                                                    'uninitialized';

                                            return (
                                                <div
                                                    key={project.id}
                                                    className={cn(
                                                        'group flex items-center justify-between rounded-xl border p-2 shadow-2xs transition',
                                                        isRunning
                                                            ? 'border-success/30 bg-card/90 hover:border-success/60'
                                                            : 'border-border bg-card/60 hover:border-muted-foreground/40',
                                                    )}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            void openProject(
                                                                project.id,
                                                            )
                                                        }
                                                        className="flex flex-1 items-center gap-2.5 overflow-hidden text-left"
                                                    >
                                                        {/* Status indicator dot */}
                                                        <span className="relative flex size-2 shrink-0">
                                                            {isRunning && (
                                                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
                                                            )}
                                                            <span
                                                                className={cn(
                                                                    'relative inline-flex size-2 rounded-full',
                                                                    isRunning &&
                                                                        'bg-success',
                                                                    isPaused &&
                                                                        'bg-amber-500',
                                                                    (isStarting ||
                                                                        isStopping) &&
                                                                        'animate-pulse bg-primary',
                                                                    isDown &&
                                                                        'bg-muted-foreground',
                                                                )}
                                                            />
                                                        </span>

                                                        <div className="min-w-0 truncate">
                                                            <div className="flex items-center gap-1.5 truncate">
                                                                <span className="truncate text-xs font-semibold text-foreground group-hover:text-primary">
                                                                    {
                                                                        project.name
                                                                    }
                                                                </span>
                                                                {project.framework && (
                                                                    <span className="py-0.2 rounded bg-muted px-1 text-xs font-medium text-muted-foreground">
                                                                        {
                                                                            project.framework
                                                                        }
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                                                                {project.webHost ? (
                                                                    <span className="truncate font-mono">
                                                                        {
                                                                            project.webHost
                                                                        }
                                                                    </span>
                                                                ) : (
                                                                    <span className="truncate">
                                                                        {
                                                                            project.statusLabel
                                                                        }
                                                                    </span>
                                                                )}
                                                                {isRunning &&
                                                                    project.readyReplicas !==
                                                                        undefined && (
                                                                        <span className="shrink-0 text-xs text-success">
                                                                            •{' '}
                                                                            {
                                                                                project.readyReplicas
                                                                            }{' '}
                                                                            pod
                                                                            {project.readyReplicas ===
                                                                            1
                                                                                ? ''
                                                                                : 's'}
                                                                        </span>
                                                                    )}
                                                            </div>
                                                        </div>
                                                    </button>

                                                    {/* Action buttons */}
                                                    <div className="ml-2 flex shrink-0 items-center gap-0.5">
                                                        {/* Open in browser (if webHost exists and workload is running) */}
                                                        {project.webHost &&
                                                            isRunning && (
                                                                <button
                                                                    type="button"
                                                                    title={`Open http://${project.webHost}`}
                                                                    onClick={() =>
                                                                        void openExternalUrl(
                                                                            `http://${project.webHost}`,
                                                                        )
                                                                    }
                                                                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                                                >
                                                                    <ExternalLink className="size-3" />
                                                                </button>
                                                            )}

                                                        {/* Open in default editor / AI agent */}
                                                        <button
                                                            type="button"
                                                            title={`Open in ${editorLabel}`}
                                                            onClick={() =>
                                                                void openEditor(
                                                                    project.id,
                                                                )
                                                            }
                                                            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                                        >
                                                            <EditorLogo
                                                                slug={
                                                                    defaultEditor
                                                                }
                                                                size="xs"
                                                            />
                                                        </button>

                                                        {/* Workload control button */}
                                                        {isRunning ? (
                                                            <button
                                                                type="button"
                                                                title="Stop workload (scale to 0)"
                                                                disabled={
                                                                    actionPending ||
                                                                    isStopping
                                                                }
                                                                onClick={() =>
                                                                    toggleProject(
                                                                        project.id,
                                                                        'stop',
                                                                    )
                                                                }
                                                                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-amber-500/15 hover:text-amber-600 disabled:opacity-40"
                                                            >
                                                                <Square className="size-3 text-amber-500" />
                                                            </button>
                                                        ) : isPaused ? (
                                                            <button
                                                                type="button"
                                                                title="Resume workload (scale to 1)"
                                                                disabled={
                                                                    actionPending ||
                                                                    isStarting
                                                                }
                                                                onClick={() =>
                                                                    toggleProject(
                                                                        project.id,
                                                                        'start',
                                                                    )
                                                                }
                                                                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-success/15 hover:text-success disabled:opacity-40"
                                                            >
                                                                <Play className="size-3 text-success" />
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                title="Start project (up)"
                                                                disabled={
                                                                    actionPending ||
                                                                    isStarting
                                                                }
                                                                onClick={() =>
                                                                    toggleProject(
                                                                        project.id,
                                                                        'up',
                                                                    )
                                                                }
                                                                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-success/15 hover:text-success disabled:opacity-40"
                                                            >
                                                                <Play className="size-3 text-muted-foreground hover:text-success" />
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        },
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
                        <>
                            {/* Plex Commons Status & Engines */}
                            {data.plex?.initialized ? (
                                <div className="relative overflow-hidden rounded-xl border border-violet-500/25 bg-gradient-to-b from-violet-500/8 to-card p-2.5 shadow-2xs">
                                    <div className="mb-2 flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                            <span className="flex size-4.5 items-center justify-center rounded-md bg-violet-600/15 text-violet-600 dark:text-violet-400">
                                                <Layers className="size-3" />
                                            </span>
                                            <span className="text-xs font-medium text-foreground">
                                                Plex Commons
                                            </span>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            {/* 3-Ring Concentric Gauge Key */}
                                            <div
                                                className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground"
                                                title="Concentric Multi-Ring Gauge: Outer = RAM, Middle = CPU, Inner = Capacity/Slots"
                                            >
                                                <span className="inline-flex items-center gap-0.5">
                                                    <span className="size-1 rounded-full bg-emerald-500" />{' '}
                                                    RAM
                                                </span>
                                                <span className="inline-flex items-center gap-0.5">
                                                    <span className="size-1 rounded-full bg-sky-500" />{' '}
                                                    CPU
                                                </span>
                                                <span className="inline-flex items-center gap-0.5">
                                                    <span className="size-1 rounded-full bg-violet-500" />{' '}
                                                    Cap
                                                </span>
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void openServerPlex(
                                                        activeServer?.id,
                                                    )
                                                }
                                                title="Open Plex Commons in Main Window"
                                                className="p-0.5 text-muted-foreground transition hover:text-foreground"
                                            >
                                                <ExternalLink className="size-2.5" />
                                            </button>
                                        </div>
                                    </div>

                                    {/* Active Engines: 2-Column Balanced Deck with Concentric Radial Gauges */}
                                    {data.plex.engines.length > 0 && (
                                        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                                            {data.plex.engines.map((engine) => {
                                                const isOk =
                                                    engine.status === 'healthy';
                                                const ram =
                                                    engine.telemetry
                                                        ?.ramPercent ?? null;
                                                const cpu =
                                                    engine.telemetry
                                                        ?.cpuPercent ?? null;
                                                const cap =
                                                    engine.telemetry
                                                        ?.capacityPercent ?? 0;

                                                const tooltip = [
                                                    `${engine.name} (${engine.statusText})`,
                                                    `• RAM: ${engine.telemetry?.ramUsage ?? '—'} / ${engine.telemetry?.ramLimit ?? '—'} (${ram !== null ? `${ram}%` : 'warming up'})`,
                                                    `• CPU: ${engine.telemetry?.cpuUsage ?? '—'} / ${engine.telemetry?.cpuLimit ?? '—'} (${cpu !== null ? `${cpu}%` : 'warming up'})`,
                                                    `• ${engine.telemetry?.capacityLabel ?? 'Capacity'}: ${engine.telemetry?.capacityUsage ?? 0} / ${engine.telemetry?.capacityLimit ?? '—'} ${engine.telemetry?.capacityUnit ?? ''} (${cap}%)`,
                                                ].join('\n');

                                                return (
                                                    <div
                                                        key={engine.driver}
                                                        title={tooltip}
                                                        className="group flex items-center gap-2 rounded-xl border border-border bg-card/90 p-2 text-left shadow-2xs transition hover:border-violet-500/40 hover:bg-card"
                                                    >
                                                        {/* 3-Ring Concentric Radial Gauge */}
                                                        <ConcentricRadialGauge
                                                            size={40}
                                                            rings={[
                                                                {
                                                                    value: ram,
                                                                    label: 'RAM',
                                                                },
                                                                {
                                                                    value: cpu,
                                                                    label: 'CPU',
                                                                },
                                                                {
                                                                    value: cap,
                                                                    label:
                                                                        engine
                                                                            .telemetry
                                                                            ?.capacityLabel ??
                                                                        'Capacity',
                                                                },
                                                            ]}
                                                        >
                                                            {brandIcon(
                                                                engine.driver,
                                                                11,
                                                            ) ?? (
                                                                <span
                                                                    className={cn(
                                                                        'size-1.5 rounded-full',
                                                                        isOk
                                                                            ? 'bg-success'
                                                                            : 'bg-warning',
                                                                    )}
                                                                />
                                                            )}
                                                        </ConcentricRadialGauge>

                                                        {/* Engine Identity & 3-line micro telemetry */}
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center justify-between gap-1">
                                                                <span className="truncate text-xs leading-tight font-semibold text-foreground">
                                                                    {
                                                                        engine.name
                                                                    }
                                                                </span>
                                                                <span
                                                                    className={cn(
                                                                        'size-1.5 shrink-0 rounded-full',
                                                                        isOk
                                                                            ? 'bg-success'
                                                                            : 'bg-warning',
                                                                    )}
                                                                />
                                                            </div>

                                                            <div className="mt-1 flex flex-col gap-0.5 font-mono text-xs leading-none">
                                                                <div className="flex items-center justify-between text-muted-foreground">
                                                                    <span className="flex items-center gap-1">
                                                                        <span className="size-1 rounded-full bg-emerald-500" />
                                                                        <span>
                                                                            RAM
                                                                        </span>
                                                                    </span>
                                                                    <span
                                                                        className={cn(
                                                                            'font-semibold',
                                                                            (ram ??
                                                                                0) >=
                                                                                85
                                                                                ? 'text-rose-500'
                                                                                : (ram ??
                                                                                        0) >=
                                                                                    70
                                                                                  ? 'text-amber-500'
                                                                                  : 'text-foreground',
                                                                        )}
                                                                    >
                                                                        {ram !==
                                                                        null
                                                                            ? `${ram}%`
                                                                            : '—'}
                                                                    </span>
                                                                </div>
                                                                <div className="flex items-center justify-between text-muted-foreground">
                                                                    <span className="flex items-center gap-1">
                                                                        <span className="size-1 rounded-full bg-sky-500" />
                                                                        <span>
                                                                            CPU
                                                                        </span>
                                                                    </span>
                                                                    <span
                                                                        className={cn(
                                                                            'font-semibold',
                                                                            (cpu ??
                                                                                0) >=
                                                                                85
                                                                                ? 'text-rose-500'
                                                                                : (cpu ??
                                                                                        0) >=
                                                                                    70
                                                                                  ? 'text-amber-500'
                                                                                  : 'text-foreground',
                                                                        )}
                                                                    >
                                                                        {cpu !==
                                                                        null
                                                                            ? `${cpu}%`
                                                                            : '—'}
                                                                    </span>
                                                                </div>
                                                                <div className="flex items-center justify-between text-muted-foreground">
                                                                    <span className="flex items-center gap-1">
                                                                        <span className="size-1 rounded-full bg-violet-500" />
                                                                        <span className="max-w-[36px] truncate">
                                                                            {engine
                                                                                .telemetry
                                                                                ?.capacityLabel ??
                                                                                'Cap'}
                                                                        </span>
                                                                    </span>
                                                                    <span
                                                                        className={cn(
                                                                            'font-semibold',
                                                                            cap >=
                                                                                85
                                                                                ? 'text-rose-500'
                                                                                : cap >=
                                                                                    70
                                                                                  ? 'text-amber-500'
                                                                                  : 'text-foreground',
                                                                        )}
                                                                    >
                                                                        {cap}%
                                                                    </span>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            ) : null}

                            {/* Deployed Projects Section for Selected Server */}
                            <div>
                                <div className="mb-1.5 flex items-center justify-between px-0.5">
                                    <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                                        <FolderGit2 className="size-3 text-primary" />{' '}
                                        Deployed Projects (
                                        {data.projects.length})
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => void openMainWindow()}
                                        className="text-xs text-muted-foreground transition hover:text-foreground"
                                    >
                                        View all
                                    </button>
                                </div>

                                {data.projects.length === 0 ? (
                                    <div className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                                        No projects deployed to{' '}
                                        {activeServer?.name ?? 'this cluster'}{' '}
                                        yet.
                                    </div>
                                ) : (
                                    <div className="space-y-1">
                                        {data.projects.map((project) => (
                                            <div
                                                key={project.id}
                                                className="group flex items-center justify-between rounded-lg border border-border bg-card p-1.5 shadow-2xs transition hover:border-primary/40"
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        void openProject(
                                                            project.id,
                                                        )
                                                    }
                                                    className="flex flex-1 items-center gap-2 overflow-hidden text-left"
                                                >
                                                    <span
                                                        className={cn(
                                                            'size-2 shrink-0 rounded-full',
                                                            project.exists
                                                                ? 'bg-success'
                                                                : 'bg-muted-foreground',
                                                        )}
                                                    />
                                                    <div className="truncate">
                                                        <div className="truncate text-xs font-medium text-foreground group-hover:text-primary">
                                                            {project.name}
                                                        </div>
                                                        {project.webHost && (
                                                            <div className="truncate font-mono text-xs text-muted-foreground">
                                                                {
                                                                    project.webHost
                                                                }
                                                            </div>
                                                        )}
                                                    </div>
                                                </button>

                                                <div className="flex shrink-0 items-center gap-0.5">
                                                    {project.webHost && (
                                                        <button
                                                            type="button"
                                                            title={`Open https://${project.webHost}`}
                                                            onClick={() =>
                                                                void openExternalUrl(
                                                                    `https://${project.webHost}`,
                                                                )
                                                            }
                                                            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                                        >
                                                            <ExternalLink className="size-3" />
                                                        </button>
                                                    )}

                                                    <button
                                                        type="button"
                                                        title={`Open in ${editorLabel}`}
                                                        onClick={() =>
                                                            void openEditor(
                                                                project.id,
                                                            )
                                                        }
                                                        className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                                    >
                                                        <EditorLogo
                                                            slug={defaultEditor}
                                                            size="xs"
                                                        />
                                                    </button>

                                                    <button
                                                        type="button"
                                                        title="Toggle / Start project"
                                                        disabled={actionPending}
                                                        onClick={() =>
                                                            toggleProject(
                                                                project.id,
                                                            )
                                                        }
                                                        className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-40"
                                                    >
                                                        <Play className="size-3 text-success" />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Cluster Tools Quick Launchers for Selected Server */}
                            {data.tools.length > 0 && (
                                <div>
                                    <div className="mb-1.5 flex items-center justify-between px-0.5">
                                        <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                                            <Wrench className="size-3 text-primary" />{' '}
                                            Cluster Tools (
                                            {activeServer?.name ?? 'Active'})
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-1.5">
                                        {data.tools.map((tool) => (
                                            <button
                                                key={tool.id}
                                                type="button"
                                                disabled={!tool.url}
                                                onClick={() =>
                                                    void openExternalUrl(
                                                        tool.url,
                                                    )
                                                }
                                                className="flex items-center gap-1.5 rounded-lg border border-border bg-card p-1.5 text-left shadow-2xs transition hover:border-primary/40 disabled:opacity-50"
                                            >
                                                <ToolLogo
                                                    slug={tool.tool}
                                                    size="sm"
                                                />
                                                <div className="truncate">
                                                    <div className="truncate text-xs font-medium text-foreground capitalize">
                                                        {tool.tool}
                                                    </div>
                                                    <div className="truncate text-xs text-muted-foreground">
                                                        {tool.host
                                                            ? 'Online'
                                                            : 'Installed'}
                                                    </div>
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* Footer Controls */}
                <div className="border-t border-border bg-muted/60 p-2.5 backdrop-blur-xs">
                    <div className="flex items-center justify-between gap-1.5">
                        <button
                            type="button"
                            onClick={() => void openMainWindow()}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1.5 text-xs font-medium text-foreground shadow-2xs transition hover:bg-muted/50"
                        >
                            <Maximize2 className="size-3 text-primary" /> Open
                            App
                        </button>

                        <button
                            type="button"
                            onClick={stopLocalFleet}
                            disabled={actionPending}
                            title="Stop all local workloads on this computer"
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-destructive shadow-2xs transition hover:bg-destructive/10 disabled:opacity-50"
                        >
                            <PowerOff className="size-3" /> Stop Local
                        </button>

                        <button
                            type="button"
                            onClick={() => void openSettings()}
                            title="Open Settings in Main Window"
                            className="inline-flex size-7.5 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground shadow-2xs transition hover:bg-muted/50 hover:text-foreground"
                        >
                            <Settings className="size-3.5" />
                        </button>
                    </div>
                </div>
            </div>
            <ConfirmModal
                isOpen={confirmStopLocalOpen}
                onClose={() => setConfirmStopLocalOpen(false)}
                onConfirm={confirmStopLocalFleet}
                title="Stop local workloads?"
                description={
                    activeServer && !activeServer.isLocal
                        ? `Stop all local development containers on this computer? Remote cluster "${activeServer.name}" will not be affected.`
                        : 'Stop all local development workloads and containers?'
                }
                confirmLabel="Stop Local"
                tone="danger"
                icon={<PowerOff className="size-5" />}
                confirmIcon={<PowerOff className="size-3.5" />}
            />
        </TrayLayout>
    );
}

TrayIndex.layout = (page: React.ReactNode) => page;
