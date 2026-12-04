import { useState, useEffect, useCallback, useMemo } from 'react';
import { router } from '@inertiajs/react';
import {
    Layers,
    RotateCw,
    FileText,
    X,
    Terminal,
    SquareTerminal,
    Pause,
    Play,
} from 'lucide-react';
import AutoRefreshToggle, {
    useAutoRefresh,
    useAutoRefreshSetting,
} from '@/components/auto-refresh-toggle';
import { LiveReloadBadge } from '@/components/live-reload';
import Button from '@/components/button';
import Card from '@/components/card';
import CopyButton from '@/components/copy-button';
import LogPanel from '@/components/log-panel';
import StatusPill from '@/components/status-pill';
import { NativeEvents, onNativeEvent } from '@/lib/native-events';
import { cn } from '@/lib/utils';
import { start, stop } from '@/routes/projects';
import type { RecentRun } from '@/components/recent-runs-card';
import type { PodInfo, Project } from '@/types/larakube';

export default function WorkloadsPodsCard({
    project,
    activeEnv,
    pods = [],
    runs = [],
    serverName,
    k9sInstalled = false,
    onOpenK9s,
    launchingK9s = false,
    reloadedTargets = [],
}: {
    project: Project;
    activeEnv: string;
    pods?: PodInfo[];
    runs?: RecentRun[];
    serverName?: string;
    k9sInstalled?: boolean;
    onOpenK9s?: () => void;
    launchingK9s?: boolean;
    reloadedTargets?: string[];
}) {
    const [selectedPodForLogs, setSelectedPodForLogs] =
        useState<PodInfo | null>(null);
    const [logs, setLogs] = useState<string>('');
    const [loadingLogs, setLoadingLogs] = useState<boolean>(false);
    const [selectedContainer, setSelectedContainer] = useState<string>('');
    const [refreshing, setRefreshing] = useState(false);
    const [restartingPod, setRestartingPod] = useState<string | null>(null);
    const [launchingTerminal, setLaunchingTerminal] = useState<string | null>(
        null,
    );
    const [autoRefreshInterval, setAutoRefreshInterval] = useAutoRefreshSetting(
        'pods',
        10,
    );
    const [liveLogs, setLiveLogs] = useState<boolean>(true);
    const [pausing, setPausing] = useState(false);
    const [resuming, setResuming] = useState(false);
    const [confirmPauseOpen, setConfirmPauseOpen] = useState(false);

    const activeWorkloadRun = runs.find(
        (run) =>
            [
                'start-project',
                'stop-project',
                'up-project',
                'down-project',
                'heal-project',
            ].includes(run.kind ?? '') &&
            run.status === 'running' &&
            (run.environment === activeEnv ||
                run.label.includes(`(${activeEnv})`) ||
                (!run.label.includes('(') && activeEnv === 'production')),
    );

    const latestWorkloadRun = runs.find(
        (run) =>
            [
                'up-project',
                'down-project',
                'start-project',
                'stop-project',
                'heal-project',
                'reload-project',
                'restart-project',
            ].includes(run.kind ?? '') &&
            ['succeeded', 'running'].includes(run.status) &&
            (run.environment === activeEnv ||
                run.label.includes(`(${activeEnv})`) ||
                (!run.label.includes('(') && activeEnv === 'production')),
    );

    const isPaused = useMemo(() => {
        // 1. Live pod truth: If there are pods running or starting, workloads are NOT paused
        if (pods.length > 0) {
            return false;
        }

        // 2. When pods are 0, check if the latest lifecycle run was stop-project (pause)
        if (
            latestWorkloadRun?.kind === 'stop-project' &&
            latestWorkloadRun.status === 'succeeded'
        ) {
            return true;
        }

        return false;
    }, [pods.length, latestWorkloadRun]);

    const runPollProps = ['runs', 'latestRun', 'project', 'server', 'pods'];

    const handlePause = () => {
        setPausing(true);
        setConfirmPauseOpen(false);
        router.post(
            stop(project.id).url,
            { environment: activeEnv },
            {
                only: runPollProps,
                preserveScroll: true,
                preserveState: true,
                onFinish: () => setPausing(false),
            },
        );
    };

    const handleResume = () => {
        setResuming(true);
        router.post(
            start(project.id).url,
            { environment: activeEnv },
            {
                only: runPollProps,
                preserveScroll: true,
                preserveState: true,
                onFinish: () => setResuming(false),
            },
        );
    };

    const handleRefresh = () => {
        setRefreshing(true);
        router.reload({
            only: ['pods'],
            onFinish: () => setRefreshing(false),
        });
    };

    const handleOpenTerminal = (podName: string, container?: string) => {
        setLaunchingTerminal(podName);
        router.post(
            `/projects/${project.id}/pods/${podName}/terminal`,
            {
                environment: activeEnv,
                ...(container ? { container } : {}),
            },
            {
                preserveScroll: true,
                preserveState: true,
                onFinish: () => setLaunchingTerminal(null),
            },
        );
    };

    useEffect(() => {
        if (activeEnv !== 'local') return;

        return onNativeEvent(NativeEvents.localWorkloadsSynced, () => {
            if (
                typeof document !== 'undefined' &&
                (document.hidden || selectedPodForLogs || refreshing)
            ) {
                return;
            }

            router.reload({ only: ['pods'] });
        });
    }, [activeEnv, selectedPodForLogs, refreshing]);

    const reloadPods = useCallback(() => router.reload({ only: ['pods'] }), []);
    useAutoRefresh(
        autoRefreshInterval,
        reloadPods,
        Boolean(selectedPodForLogs) || refreshing,
    );

    const fetchPodLogs = useCallback(
        async (pod: PodInfo, container: string, isInitial = false) => {
            if (isInitial) {
                setLoadingLogs(true);
                setLogs('');
            }

            try {
                const query = new URLSearchParams({
                    environment: activeEnv,
                    ...(container ? { container } : {}),
                });
                const res = await fetch(
                    `/projects/${project.id}/pods/${pod.name}/logs?${query.toString()}`,
                    {
                        headers: {
                            Accept: 'application/json',
                        },
                    },
                );
                if (res.ok) {
                    const data = await res.json();
                    setLogs(data.logs || 'No log output recorded.');
                } else if (isInitial) {
                    setLogs('Failed to load container logs.');
                }
            } catch (e: any) {
                if (isInitial) {
                    setLogs(`Error loading container logs: ${e?.message ?? e}`);
                }
            } finally {
                if (isInitial) {
                    setLoadingLogs(false);
                }
            }
        },
        [activeEnv, project.id],
    );

    const handleOpenLogs = (pod: PodInfo, container?: string) => {
        setSelectedPodForLogs(pod);
        const targetContainer = container || pod.containers[0] || '';
        setSelectedContainer(targetContainer);
        void fetchPodLogs(pod, targetContainer, true);
    };

    // Auto-poll logs every 2s while modal is open and liveLogs is active
    useEffect(() => {
        if (!selectedPodForLogs || !liveLogs) return;

        const timer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            void fetchPodLogs(selectedPodForLogs, selectedContainer, false);
        }, 2000);

        return () => clearInterval(timer);
    }, [selectedPodForLogs, selectedContainer, liveLogs, fetchPodLogs]);

    const handleRestartPod = (podName: string) => {
        setRestartingPod(podName);
        router.post(
            `/projects/${project.id}/pods/${podName}/restart`,
            { environment: activeEnv },
            {
                preserveScroll: true,
                preserveState: true,
                onFinish: () => {
                    setRestartingPod(null);
                    router.reload({ only: ['pods'] });
                },
            },
        );
    };

    return (
        <>
            <Card
                label="Workloads & Pods"
                action={
                    <div className="flex flex-wrap items-center gap-2">
                        {activeEnv !== 'local' && pods.length > 0 && (
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={
                                    pausing ||
                                    resuming ||
                                    Boolean(activeWorkloadRun)
                                }
                                onClick={() => setConfirmPauseOpen(true)}
                                className="gap-1.5 text-xs font-medium text-amber-600 hover:border-amber-500/50 hover:bg-amber-500/10 dark:text-amber-400"
                                title={`Pause ${activeEnv} — scale deployments to zero to free resources; databases and storage are kept (larakube stop ${activeEnv})`}
                            >
                                <Pause className="size-3.5" />
                                <span>
                                    {pausing ? 'Pausing…' : 'Pause Workloads'}
                                </span>
                            </Button>
                        )}

                        {onOpenK9s && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={launchingK9s}
                                onClick={onOpenK9s}
                                className="gap-1.5 text-xs font-medium text-primary hover:bg-primary/10 hover:text-primary"
                                title={
                                    k9sInstalled
                                        ? `Open k9s terminal UI scoped to ${activeEnv}`
                                        : 'k9s recommended for pod observability'
                                }
                            >
                                <SquareTerminal className="size-3.5" />
                                <span>
                                    {launchingK9s ? 'Opening…' : 'Open k9s'}
                                </span>
                            </Button>
                        )}

                        <AutoRefreshToggle
                            value={autoRefreshInterval}
                            onChange={setAutoRefreshInterval}
                            title="Auto-refresh pods interval"
                        />

                        {/* Manual Refresh button */}
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={refreshing}
                            onClick={handleRefresh}
                            className="gap-1 text-xs text-muted-foreground hover:text-foreground"
                            title="Refresh pods list now"
                        >
                            <RotateCw
                                className={cn(
                                    'size-3.5',
                                    refreshing && 'animate-spin',
                                )}
                            />
                            <span className="hidden sm:inline">Refresh</span>
                        </Button>
                    </div>
                }
            >
                {isPaused ? (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-5">
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-start gap-3.5">
                                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600 ring-1 ring-amber-500/30 dark:text-amber-400">
                                    <Pause className="size-5" />
                                </div>
                                <div>
                                    <h4 className="text-sm font-semibold text-foreground">
                                        Workloads are currently paused
                                        {serverName ? ` on ${serverName}` : ''}
                                    </h4>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        All deployment replicas are scaled to
                                        zero. Public traffic is halted, while
                                        databases and persistent volumes (PVCs)
                                        remain completely safe.
                                    </p>
                                </div>
                            </div>
                            <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                disabled={
                                    resuming || Boolean(activeWorkloadRun)
                                }
                                onClick={handleResume}
                                className="shrink-0 gap-1.5 bg-emerald-600 font-medium text-white hover:bg-emerald-700"
                                title={`Resume ${activeEnv} — scale workloads back up to prior replica count (larakube start ${activeEnv})`}
                            >
                                <Play className="size-3.5 fill-current" />
                                <span>
                                    {resuming
                                        ? 'Resuming…'
                                        : 'Resume Workloads'}
                                </span>
                            </Button>
                        </div>
                    </div>
                ) : pods.length === 0 ? (
                    <div className="py-6 text-center">
                        <Layers className="mx-auto size-7 text-muted-foreground" />
                        <p className="mt-2 text-xs font-medium text-foreground">
                            No pods running in this environment
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Start or Up this environment to launch project
                            containers.
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead>
                                <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                                    <th className="pr-3 pb-2.5 whitespace-nowrap">
                                        Workload / Pod
                                    </th>
                                    <th className="pr-3 pb-2.5 whitespace-nowrap">
                                        Status
                                    </th>
                                    <th className="pr-3 pb-2.5 whitespace-nowrap">
                                        Ready
                                    </th>
                                    <th className="pr-3 pb-2.5 whitespace-nowrap">
                                        Restarts
                                    </th>
                                    <th className="pr-3 pb-2.5 whitespace-nowrap">
                                        Age
                                    </th>
                                    <th className="pb-2.5 text-right whitespace-nowrap">
                                        Actions
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/60">
                                {pods.map((pod) => (
                                    <tr
                                        key={pod.name}
                                        className="transition-colors hover:bg-muted/40"
                                    >
                                        <td className="py-3 pr-3">
                                            <div className="flex items-center gap-2">
                                                <span className="font-semibold text-foreground">
                                                    {pod.componentLabel}
                                                </span>
                                                <span className="rounded bg-border/60 px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                                                    {pod.component}
                                                </span>
                                                {reloadedTargets.includes(
                                                    pod.component,
                                                ) && <LiveReloadBadge />}
                                            </div>
                                            <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                                                <span
                                                    className="max-w-[200px] truncate md:max-w-xs"
                                                    title={pod.name}
                                                >
                                                    {pod.name}
                                                </span>
                                                <CopyButton
                                                    value={pod.name}
                                                    label=""
                                                    copiedLabel=""
                                                    size="xs"
                                                />
                                            </div>
                                        </td>
                                        <td className="py-3 pr-3">
                                            <StatusPill tone={pod.statusTone}>
                                                {pod.statusText}
                                            </StatusPill>
                                        </td>
                                        <td className="py-3 pr-3 text-muted-foreground">
                                            {pod.ready}
                                        </td>
                                        <td className="py-3 pr-3">
                                            {pod.restarts > 0 ? (
                                                <span className="inline-flex rounded bg-destructive/10 px-1.5 py-0.5 text-xs font-semibold text-destructive">
                                                    {pod.restarts}
                                                </span>
                                            ) : (
                                                <span className="text-muted-foreground">
                                                    0
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 pr-3 text-muted-foreground">
                                            {pod.age}
                                        </td>
                                        <td className="py-3 text-right">
                                            {(() => {
                                                const primaryContainer =
                                                    pod.containers.find(
                                                        (c) =>
                                                            c === 'php' ||
                                                            c === 'app' ||
                                                            c === 'web' ||
                                                            c === 'node',
                                                    ) ||
                                                    pod.containers[0] ||
                                                    '';

                                                return (
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        <Button
                                                            type="button"
                                                            variant="secondary"
                                                            size="sm"
                                                            disabled={
                                                                pod.phase !==
                                                                    'Running' ||
                                                                launchingTerminal ===
                                                                    pod.name
                                                            }
                                                            onClick={() =>
                                                                handleOpenTerminal(
                                                                    pod.name,
                                                                    primaryContainer,
                                                                )
                                                            }
                                                            className="gap-1 text-xs"
                                                            title={
                                                                pod.phase ===
                                                                'Running'
                                                                    ? `Open interactive shell in ${pod.name} (${primaryContainer || 'default'})`
                                                                    : 'Pod must be Running to open terminal'
                                                            }
                                                        >
                                                            <Terminal className="size-3" />
                                                            <span>
                                                                {launchingTerminal ===
                                                                pod.name
                                                                    ? 'Opening…'
                                                                    : 'Terminal'}
                                                            </span>
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            variant="secondary"
                                                            size="sm"
                                                            onClick={() =>
                                                                handleOpenLogs(
                                                                    pod,
                                                                )
                                                            }
                                                            className="gap-1 text-xs"
                                                            title={`View logs for ${pod.name}`}
                                                        >
                                                            <FileText className="size-3" />
                                                            <span>Logs</span>
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            disabled={
                                                                restartingPod ===
                                                                pod.name
                                                            }
                                                            onClick={() =>
                                                                handleRestartPod(
                                                                    pod.name,
                                                                )
                                                            }
                                                            className="gap-1 text-xs text-muted-foreground hover:text-foreground"
                                                            title={`Restart pod ${pod.name}`}
                                                        >
                                                            <RotateCw
                                                                className={cn(
                                                                    'size-3',
                                                                    restartingPod ===
                                                                        pod.name &&
                                                                        'animate-spin',
                                                                )}
                                                            />
                                                            <span>
                                                                {restartingPod ===
                                                                pod.name
                                                                    ? 'Rolling…'
                                                                    : 'Restart'}
                                                            </span>
                                                        </Button>
                                                    </div>
                                                );
                                            })()}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* Container Logs Modal */}
            {selectedPodForLogs && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
                    <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl bg-card p-5 shadow-2xl ring-1 ring-border">
                        <div className="flex items-center justify-between border-b border-border pb-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                    <Terminal className="size-3.5" />
                                </span>
                                <div className="min-w-0">
                                    <h3 className="truncate text-sm font-semibold text-foreground">
                                        Logs: {selectedPodForLogs.name}
                                    </h3>
                                    <p className="text-xs text-muted-foreground">
                                        {selectedPodForLogs.componentLabel} ·{' '}
                                        {activeEnv}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setLiveLogs(!liveLogs)}
                                    className={cn(
                                        'flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                                        liveLogs
                                            ? 'border-primary/40 bg-primary/10 text-primary'
                                            : 'border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                                    )}
                                    title={
                                        liveLogs
                                            ? 'Pause live tailing'
                                            : 'Resume live tailing'
                                    }
                                >
                                    <span
                                        className={cn(
                                            'size-2 rounded-full',
                                            liveLogs
                                                ? 'animate-pulse bg-emerald-500'
                                                : 'bg-muted-foreground',
                                        )}
                                    />
                                    <span>
                                        {liveLogs ? 'Live (2s)' : 'Paused'}
                                    </span>
                                </button>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={
                                        selectedPodForLogs.phase !==
                                            'Running' ||
                                        launchingTerminal ===
                                            selectedPodForLogs.name
                                    }
                                    onClick={() =>
                                        handleOpenTerminal(
                                            selectedPodForLogs.name,
                                            selectedContainer,
                                        )
                                    }
                                    className="gap-1 text-xs"
                                    title={`Open interactive shell in ${selectedContainer || selectedPodForLogs.name}`}
                                >
                                    <Terminal className="size-3" />
                                    <span>
                                        {launchingTerminal ===
                                        selectedPodForLogs.name
                                            ? 'Opening…'
                                            : 'Terminal'}
                                    </span>
                                </Button>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={loadingLogs}
                                    onClick={() =>
                                        void fetchPodLogs(
                                            selectedPodForLogs,
                                            selectedContainer,
                                            false,
                                        )
                                    }
                                    className="gap-1 text-xs"
                                    title="Refresh logs now"
                                >
                                    <RotateCw
                                        className={cn(
                                            'size-3',
                                            loadingLogs && 'animate-spin',
                                        )}
                                    />
                                    <span>Refresh</span>
                                </Button>
                                <button
                                    type="button"
                                    onClick={() => setSelectedPodForLogs(null)}
                                    className="cursor-pointer rounded-lg p-1 text-muted-foreground transition-colors hover:text-foreground focus:outline-none"
                                >
                                    <X className="size-4" />
                                </button>
                            </div>
                        </div>

                        {/* Multi-container switcher tabs */}
                        {selectedPodForLogs.containers.length > 1 && (
                            <div className="flex items-center gap-1.5 border-b border-border pt-3 pb-2.5">
                                <span className="text-xs font-medium text-muted-foreground">
                                    Container:
                                </span>
                                {selectedPodForLogs.containers.map(
                                    (container) => (
                                        <button
                                            key={container}
                                            type="button"
                                            onClick={() =>
                                                handleOpenLogs(
                                                    selectedPodForLogs,
                                                    container,
                                                )
                                            }
                                            className={cn(
                                                'cursor-pointer rounded-lg px-2.5 py-1 font-mono text-xs transition-colors',
                                                selectedContainer === container
                                                    ? 'bg-primary/10 font-semibold text-primary ring-1 ring-primary/30'
                                                    : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                                            )}
                                        >
                                            {container}
                                        </button>
                                    ),
                                )}
                            </div>
                        )}

                        {/* Logs Output */}
                        <div className="mt-3 min-h-0 flex-1 overflow-hidden">
                            <LogPanel
                                output={
                                    loadingLogs
                                        ? 'Fetching container logs…'
                                        : logs
                                }
                                placeholder="No logs recorded."
                                className="h-[400px] max-h-[55vh]"
                                follow={true}
                            />
                        </div>
                    </div>
                </div>
            )}

            {/* Confirmation Modal for Cloud Workload Pause */}
            {confirmPauseOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
                    <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-2xl">
                        <div className="flex items-start gap-3.5">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500 ring-1 ring-amber-500/20">
                                <Pause className="size-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <h3 className="text-base font-semibold text-foreground">
                                    Pause {activeEnv.toUpperCase()} Workloads?
                                </h3>
                                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                    This will run{' '}
                                    <code className="rounded bg-muted/50 px-1 py-0.5 font-mono text-foreground">
                                        larakube stop {activeEnv}
                                    </code>
                                    {serverName ? ` on ${serverName}` : ''}. All
                                    public-facing web and worker pods will be
                                    scaled to zero, halting public traffic.
                                </p>
                                <p className="mt-2 text-xs text-muted-foreground">
                                    Persistent databases, storage volumes
                                    (PVCs), and configurations remain completely
                                    safe and untouched. You can resume at any
                                    time.
                                </p>
                            </div>
                        </div>

                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <Button
                                variant="secondary"
                                size="sm"
                                disabled={pausing}
                                onClick={() => setConfirmPauseOpen(false)}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="danger"
                                size="sm"
                                disabled={pausing}
                                onClick={handlePause}
                                className="gap-1.5"
                            >
                                <Pause className="size-3.5" />
                                <span>
                                    {pausing
                                        ? 'Pausing…'
                                        : `Pause ${activeEnv.toUpperCase()} Workloads`}
                                </span>
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

export function WorkloadsPodsCardSkeleton() {
    return (
        <Card
            label="Workloads & Pods"
            action={
                <div className="flex flex-wrap items-center gap-2">
                    <div className="h-7 w-20 animate-pulse rounded-lg bg-muted/50 ring-1 ring-border/60" />
                    <div className="h-7 w-28 animate-pulse rounded-lg bg-muted/50 ring-1 ring-border/60" />
                    <div className="h-7 w-16 animate-pulse rounded-lg bg-muted/50 ring-1 ring-border/60" />
                </div>
            }
        >
            <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                    <thead>
                        <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                            <th className="pr-3 pb-2.5 whitespace-nowrap">
                                Workload / Pod
                            </th>
                            <th className="pr-3 pb-2.5 whitespace-nowrap">
                                Status
                            </th>
                            <th className="pr-3 pb-2.5 whitespace-nowrap">
                                Ready
                            </th>
                            <th className="pr-3 pb-2.5 whitespace-nowrap">
                                Restarts
                            </th>
                            <th className="pr-3 pb-2.5 whitespace-nowrap">
                                Age
                            </th>
                            <th className="pb-2.5 text-right whitespace-nowrap">
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                        {[1, 2].map((i) => (
                            <tr key={i} className="animate-pulse">
                                <td className="py-3 pr-3">
                                    <div className="flex items-center gap-2">
                                        <div className="h-4 w-24 rounded bg-muted/50" />
                                        <div className="h-4 w-10 rounded bg-muted/50" />
                                    </div>
                                    <div className="mt-1.5 h-3 w-36 rounded bg-muted/50" />
                                </td>
                                <td className="py-3 pr-3">
                                    <div className="h-5 w-20 rounded-full bg-muted/50" />
                                </td>
                                <td className="py-3 pr-3">
                                    <div className="h-4 w-6 rounded bg-muted/50" />
                                </td>
                                <td className="py-3 pr-3">
                                    <div className="h-4 w-4 rounded bg-muted/50" />
                                </td>
                                <td className="py-3 pr-3">
                                    <div className="h-4 w-8 rounded bg-muted/50" />
                                </td>
                                <td className="py-3 text-right">
                                    <div className="flex items-center justify-end gap-1.5">
                                        <div className="h-7 w-18 rounded-lg bg-muted/50 ring-1 ring-border/60" />
                                        <div className="h-7 w-14 rounded-lg bg-muted/50 ring-1 ring-border/60" />
                                        <div className="h-7 w-16 rounded-lg bg-muted/50 ring-1 ring-border/60" />
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </Card>
    );
}
