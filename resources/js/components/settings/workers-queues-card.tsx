import { useCallback, useEffect, useState } from 'react';
import {
    Activity,
    ChevronDown,
    ChevronRight,
    RotateCw,
    Trash2,
    X,
    XCircle,
} from 'lucide-react';
import AutoRefreshToggle, {
    useAutoRefresh,
    useAutoRefreshSetting,
} from '@/components/auto-refresh-toggle';
import Button from '@/components/button';
import Card from '@/components/card';
import { sendJson } from '@/lib/http';
import { cn } from '@/lib/utils';

type RuntimeProcess = {
    alias: string;
    pid: number | null;
    running: boolean;
    kind: 'system' | 'run';
};

type PendingJob = {
    id: number;
    queue: string;
    name: string;
    attempts: number;
    reserved: boolean;
    availableAt: string;
    createdAt: string;
};

type FailedJob = {
    id: number;
    uuid: string;
    queue: string;
    name: string;
    summary: string;
    exception: string;
    failedAt: string;
};

type RuntimeSnapshot = {
    processes: RuntimeProcess[];
    pending: { total: number; items: PendingJob[] };
    failed: { total: number; items: FailedJob[] };
};

export default function WorkersQueuesCard() {
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [busyAction, setBusyAction] = useState<string | null>(null);
    const [snapshot, setSnapshot] = useState<RuntimeSnapshot | null>(null);
    const [expandedFailed, setExpandedFailed] = useState<
        Record<string, boolean>
    >({});

    const refresh = useCallback(async () => {
        setLoading(true);
        const result = await sendJson<RuntimeSnapshot>(
            '/diagnostics/runtime',
            'GET',
        );
        if (result.ok && result.data) {
            setSnapshot(result.data);
        }
        setLoading(false);
    }, []);

    useEffect(() => {
        if (!open) {
            return;
        }

        void refresh();
    }, [open, refresh]);

    const [refreshSeconds, setRefreshSeconds] = useAutoRefreshSetting(
        'workers-queues',
        5,
    );
    const poll = useCallback(() => void refresh(), [refresh]);
    useAutoRefresh(open ? refreshSeconds : 0, poll);

    const runAction = async (key: string, url: string) => {
        setBusyAction(key);
        await sendJson(url, 'POST');
        await refresh();
        setBusyAction(null);
    };

    const toggleFailed = (uuid: string) => {
        setExpandedFailed((prev) => ({ ...prev, [uuid]: !prev[uuid] }));
    };

    return (
        <Card
            label="Workers & Queues"
            action={
                open ? (
                    <div className="flex items-center gap-1">
                        <AutoRefreshToggle
                            value={refreshSeconds}
                            onChange={setRefreshSeconds}
                            title="Auto-refresh workers and queues interval"
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={loading}
                            onClick={() => void refresh()}
                        >
                            <RotateCw
                                className={cn(
                                    'size-3.5',
                                    loading && 'animate-spin',
                                )}
                            />
                            Refresh
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setOpen(false)}
                        >
                            <X className="size-3.5" />
                            Close
                        </Button>
                    </div>
                ) : (
                    <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setOpen(true)}
                    >
                        <Activity className="size-4" />
                        Inspect workers &amp; queues
                    </Button>
                )
            }
        >
            {!open ? (
                <p className="text-sm text-muted-foreground">
                    Live NativePHP child processes (<code>
                        queue_default
                    </code>,{' '}
                    <code>queue_sync</code>, <code>scheduler</code>, active CLI
                    runs), pending queue jobs, and failed jobs with retry
                    controls.
                </p>
            ) : !snapshot ? (
                <p className="text-sm text-muted-foreground">
                    Loading runtime workers &amp; queues…
                </p>
            ) : (
                <div className="space-y-5">
                    <div>
                        <p className="mb-2 text-xs font-medium text-muted-foreground">
                            Child Processes ({snapshot.processes.length})
                        </p>
                        <div className="divide-y divide-border rounded-xl border border-border">
                            {snapshot.processes.map((proc) => (
                                <div
                                    key={proc.alias}
                                    className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                                >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        <span
                                            className={cn(
                                                'inline-block size-2 shrink-0 rounded-full',
                                                proc.running
                                                    ? 'bg-emerald-500'
                                                    : 'bg-rose-500',
                                            )}
                                        />
                                        <code className="truncate font-mono text-xs text-foreground">
                                            {proc.alias}
                                        </code>
                                        <span className="rounded bg-card px-1.5 py-0.5 text-xs text-muted-foreground">
                                            {proc.kind === 'system'
                                                ? 'worker'
                                                : 'cli run'}
                                        </span>
                                        {proc.pid !== null && (
                                            <span className="font-mono text-xs text-muted-foreground">
                                                PID {proc.pid}
                                            </span>
                                        )}
                                    </div>
                                    {proc.kind === 'system' ? (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="xs"
                                            disabled={
                                                busyAction ===
                                                `restart:${proc.alias}`
                                            }
                                            onClick={() =>
                                                void runAction(
                                                    `restart:${proc.alias}`,
                                                    `/diagnostics/processes/${encodeURIComponent(proc.alias)}/restart`,
                                                )
                                            }
                                        >
                                            <RotateCw className="size-3" />
                                            Restart
                                        </Button>
                                    ) : (
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="xs"
                                            disabled={
                                                busyAction ===
                                                `stop:${proc.alias}`
                                            }
                                            onClick={() =>
                                                void runAction(
                                                    `stop:${proc.alias}`,
                                                    `/diagnostics/processes/${encodeURIComponent(proc.alias)}/stop`,
                                                )
                                            }
                                        >
                                            <XCircle className="size-3" />
                                            Stop
                                        </Button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div>
                        <p className="mb-2 text-xs font-medium text-muted-foreground">
                            Queued Jobs ({snapshot.pending.total})
                        </p>
                        {snapshot.pending.items.length === 0 ? (
                            <p className="rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground">
                                No pending jobs in the queue.
                            </p>
                        ) : (
                            <div className="divide-y divide-border rounded-xl border border-border">
                                {snapshot.pending.items.map((job) => (
                                    <div
                                        key={job.id}
                                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                                    >
                                        <div className="min-w-0">
                                            <p className="truncate font-mono text-foreground">
                                                {job.name}
                                            </p>
                                            <p className="text-muted-foreground">
                                                queue: {job.queue} · attempts:{' '}
                                                {job.attempts}
                                            </p>
                                        </div>
                                        <span
                                            className={cn(
                                                'shrink-0 rounded px-1.5 py-0.5 text-xs font-medium',
                                                job.reserved
                                                    ? 'bg-amber-500/15 text-amber-600'
                                                    : 'bg-card text-muted-foreground',
                                            )}
                                        >
                                            {job.reserved
                                                ? 'Running'
                                                : 'Waiting'}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div>
                        <div className="mb-2 flex items-center justify-between gap-2">
                            <p className="text-xs font-medium text-muted-foreground">
                                Failed Jobs ({snapshot.failed.total})
                            </p>
                            {snapshot.failed.total > 0 && (
                                <div className="flex items-center gap-1.5">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="xs"
                                        disabled={busyAction === 'retry:all'}
                                        onClick={() =>
                                            void runAction(
                                                'retry:all',
                                                '/diagnostics/queues/retry',
                                            )
                                        }
                                    >
                                        <RotateCw className="size-3" />
                                        Retry all
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="danger"
                                        size="xs"
                                        disabled={busyAction === 'flush'}
                                        onClick={() =>
                                            void runAction(
                                                'flush',
                                                '/diagnostics/queues/flush',
                                            )
                                        }
                                    >
                                        <Trash2 className="size-3" />
                                        Flush
                                    </Button>
                                </div>
                            )}
                        </div>
                        {snapshot.failed.items.length === 0 ? (
                            <p className="rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground">
                                No failed jobs.
                            </p>
                        ) : (
                            <div className="divide-y divide-border rounded-xl border border-border">
                                {snapshot.failed.items.map((job) => {
                                    const expanded = Boolean(
                                        expandedFailed[job.uuid],
                                    );

                                    return (
                                        <div
                                            key={job.uuid}
                                            className="px-3 py-2 text-xs"
                                        >
                                            <div className="flex items-start justify-between gap-3">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        toggleFailed(job.uuid)
                                                    }
                                                    className="flex min-w-0 flex-1 items-start gap-1.5 text-left"
                                                >
                                                    {expanded ? (
                                                        <ChevronDown className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                                                    ) : (
                                                        <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                                                    )}
                                                    <div className="min-w-0">
                                                        <p className="truncate font-mono text-foreground">
                                                            {job.name}
                                                        </p>
                                                        <p className="truncate text-rose-600">
                                                            {job.summary}
                                                        </p>
                                                        <p className="text-xs text-muted-foreground">
                                                            queue: {job.queue} ·{' '}
                                                            {job.failedAt}
                                                        </p>
                                                    </div>
                                                </button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="xs"
                                                    disabled={
                                                        busyAction ===
                                                        `retry:${job.uuid}`
                                                    }
                                                    onClick={() =>
                                                        void runAction(
                                                            `retry:${job.uuid}`,
                                                            `/diagnostics/queues/retry/${encodeURIComponent(job.uuid)}`,
                                                        )
                                                    }
                                                >
                                                    <RotateCw className="size-3" />
                                                    Retry
                                                </Button>
                                            </div>
                                            {expanded && (
                                                <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-term p-2 font-mono text-xs whitespace-pre-wrap text-term-bright">
                                                    {job.exception}
                                                </pre>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </Card>
    );
}
