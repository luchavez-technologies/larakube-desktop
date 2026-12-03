import { Link, router, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
    ArrowRight,
    ChevronDown,
    ChevronUp,
    ExternalLink,
    Maximize2,
    Plus,
    RefreshCw,
    X,
    CheckCircle2,
    AlertCircle,
} from 'lucide-react';
import { buttonClass } from '@/components/button';
import LogPanel from '@/components/log-panel';
import StatusPill from '@/components/status-pill';
import { sendJson } from '@/lib/http';
import { currentRunStep, elapsedSince } from '@/lib/run-steps';
import { useIsAnyRightDrawerOpen } from '@/lib/right-drawer-open';
import { celebratesOnSuccess } from '@/lib/run-kinds';
import { runStatus } from '@/lib/servers';
import { forgetToolStatus } from '@/lib/tool-status';
import { useCelebrateOnSuccess } from '@/lib/use-celebrate';
import { cn } from '@/lib/utils';
import { show as showDevBox } from '@/routes/devboxes';
import { show as showBoxProject } from '@/routes/devboxes/projects';
import {
    create as createProject,
    show as showProject,
} from '@/routes/projects';
import { cancel as cancelRoute, show as showRunRoute } from '@/routes/runs';
import type { Run } from '@/types/larakube';

type ActiveRunSummary = {
    id: number;
    label: string;
    status: string;
    created_at?: string;
};

type StreamData = {
    id: number;
    label: string;
    kind: string | null;
    status: string;
    output: string;
    exitCode: number | null;
    startedAt: string | null;
    finishedAt: string | null;
    subject: string | null;
    meta: Run['meta'];
};

function placeholderStream(seed: ActiveRunSummary): StreamData {
    return {
        id: seed.id,
        label: seed.label,
        kind: null,
        status: seed.status,
        output: '',
        exitCode: null,
        startedAt: seed.created_at ?? null,
        finishedAt: null,
        subject: null,
        meta: null,
    };
}

/**
 * How long a finished run stays before closing itself, like a toast. A failure
 * stays until dismissed (its log says why), and so does a success that offers
 * a next step; cancelling was the person's own action, so it goes sooner.
 */
function autoCloseAfterMs(stream: StreamData): number | null {
    if (stream.status === 'succeeded') {
        return successActions(stream) === null ? 8000 : null;
    }

    return stream.status === 'cancelled' ? 4000 : null;
}

/** The "what next" buttons a finished new-project run earns, the same ones its old inline terminal card offered. */
function successActions(stream: StreamData): ReactNode {
    if (
        stream.kind !== 'new-project' &&
        stream.kind !== 'new-dev-box-project'
    ) {
        return null;
    }

    const server = stream.meta?.server;
    const app = stream.meta?.app;

    return (
        <>
            <Link
                href={createProject().url}
                className={buttonClass('secondary', 'sm')}
            >
                <Plus className="size-3.5" />
                <span>Create another</span>
            </Link>
            {stream.kind === 'new-project' && stream.meta?.project && (
                <Link
                    href={showProject(Number(stream.meta.project)).url}
                    className={buttonClass('primary', 'sm')}
                >
                    <span>Open project</span>
                    <ArrowRight className="size-3.5" />
                </Link>
            )}
            {stream.kind === 'new-dev-box-project' && server && (
                <Link
                    href={
                        (app
                            ? showBoxProject({ box: server, project: app })
                            : showDevBox(server)
                        ).url
                    }
                    className={buttonClass('primary', 'sm')}
                >
                    <span>Open the dev box</span>
                    <ArrowRight className="size-3.5" />
                </Link>
            )}
        </>
    );
}

/**
 * One tracked run's card — either the big log panel (when it's the stack's
 * single "expanded" slot) or a collapsed pill. Owns its own polling and
 * confetti; the parent only owns which id (if any) is expanded.
 */
function TrackedRun({
    seed,
    expanded,
    onExpand,
    onCollapse,
    onDismiss,
    onFinished,
}: {
    seed: ActiveRunSummary;
    expanded: boolean;
    onExpand: (id: number) => void;
    onCollapse: (id: number) => void;
    onDismiss: (id: number) => void;
    onFinished: (id: number, stays: boolean) => void;
}) {
    const [stream, setStream] = useState<StreamData>(() =>
        placeholderStream(seed),
    );

    useCelebrateOnSuccess(
        stream.status === 'succeeded' && celebratesOnSuccess(stream.kind),
    );

    // The step the CLI last announced (its `▸` lines) and how long the run has taken, for the pill.
    const currentStep = currentRunStep(stream.output);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (stream.status !== 'running') return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [stream.status]);
    const elapsed = elapsedSince(stream.startedAt, now);

    // Pop this card's log panel open the moment it finishes, even if it was
    // minimized while running — but only if nothing else currently has the
    // stack's one expanded slot (handled by the parent via onFinished).
    const wasRunning = useRef(stream.status === 'running');
    useEffect(() => {
        if (wasRunning.current && stream.status !== 'running') {
            onFinished(seed.id, autoCloseAfterMs(stream) === null);
            if (stream.kind === 'install-tool') {
                // subject is the tool's own slug (ToolInstallController) — no
                // reason for every other row to recheck itself too.
                forgetToolStatus(stream.subject ?? undefined);
            } else if (stream.kind === 'setup-local') {
                forgetToolStatus();
            }
            router.reload();
        }
        wasRunning.current = stream.status === 'running';
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stream.status]);

    // Poll this run while it is active.
    useEffect(() => {
        let isMounted = true;

        const fetchStream = async () => {
            const res = await sendJson<StreamData>(
                `/runs/${seed.id}/stream`,
                'GET',
            );

            if (isMounted && res.ok) {
                setStream(res.data);
            }
        };

        void fetchStream();

        const interval = setInterval(() => {
            if (stream.status !== 'running') {
                clearInterval(interval);
                return;
            }
            void fetchStream();
        }, 1200);

        return () => {
            isMounted = false;
            clearInterval(interval);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seed.id, stream.status]);

    // Counts down only while nobody is looking at it: hovering the card or
    // having its logs open pauses the close.
    const closeAfter = autoCloseAfterMs(stream);
    const [hovered, setHovered] = useState(false);
    const [remainingMs, setRemainingMs] = useState<number | null>(null);
    const paused = hovered || expanded;

    useEffect(() => {
        setRemainingMs(closeAfter);
    }, [closeAfter]);

    useEffect(() => {
        if (remainingMs === null || paused) {
            return;
        }

        if (remainingMs <= 0) {
            onDismiss(seed.id);

            return;
        }

        const tick = 100;
        const timer = setTimeout(
            () => setRemainingMs((ms) => (ms === null ? null : ms - tick)),
            tick,
        );

        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [remainingMs, paused]);

    const isRunning = stream.status === 'running';
    const isSucceeded = stream.status === 'succeeded';
    const isFailed = stream.status === 'failed';
    const [statusLabel, statusTone] = runStatus[
        stream.status as keyof typeof runStatus
    ] ?? ['Unknown', 'muted'];

    const detach = async () => {
        await sendJson(`/runs/${stream.id}/detach`, 'POST');
    };

    if (expanded) {
        return (
            <div
                key="expanded"
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                className="mb-2 flex h-[460px] w-[620px] max-w-[calc(100vw-3rem)] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
            >
                {/* Header */}
                <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                        {isRunning && (
                            <RefreshCw className="size-4 shrink-0 animate-spin text-primary" />
                        )}
                        {isSucceeded && (
                            <CheckCircle2 className="size-4 shrink-0 text-success" />
                        )}
                        {isFailed && (
                            <AlertCircle className="size-4 shrink-0 text-destructive" />
                        )}
                        <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                            {stream.label}
                        </span>
                        <StatusPill tone={statusTone}>{statusLabel}</StatusPill>
                    </div>

                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            title="Detach into separate window"
                            onClick={() => void detach()}
                            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
                        >
                            <ExternalLink className="size-4" />
                        </button>
                        <Link
                            href={showRunRoute(stream.id).url}
                            title="Open full screen"
                            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
                        >
                            <Maximize2 className="size-4" />
                        </Link>
                        <button
                            type="button"
                            title="Minimize"
                            onClick={() => onCollapse(seed.id)}
                            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
                        >
                            <ChevronDown className="size-4" />
                        </button>
                    </div>
                </div>

                {/* Log Terminal Body */}
                <div className="bg-term-bg min-h-0 flex-1 p-2 font-mono text-xs">
                    <LogPanel
                        output={stream.output}
                        placeholder="Waiting for command output…"
                        className="h-full"
                    />
                </div>

                {/* Footer */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-card px-4 py-2 text-xs text-muted-foreground">
                    <span className="shrink-0">
                        {isRunning
                            ? 'Process running in background'
                            : `Run finished (${stream.status})`}
                    </span>
                    <div className="flex items-center gap-2">
                        {isRunning && (
                            <Link
                                href={cancelRoute(stream.id).url}
                                method="post"
                                as="button"
                                className="rounded-md border border-border px-2.5 py-1 text-xs text-destructive transition hover:bg-muted/50"
                            >
                                Cancel process
                            </Link>
                        )}
                        {!isRunning && successActions(stream)}
                        {!isRunning && (
                            <button
                                type="button"
                                onClick={() => onDismiss(seed.id)}
                                className={buttonClass('ghost', 'sm')}
                            >
                                Dismiss
                            </button>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div
            key="collapsed"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            className="relative flex items-center gap-3 overflow-hidden rounded-full border border-border bg-card/95 px-4 py-2.5 shadow-lg backdrop-blur-md transition-colors hover:bg-card"
        >
            {remainingMs !== null && closeAfter !== null && (
                <span
                    aria-hidden
                    className={cn(
                        'absolute inset-y-0 left-0 transition-[width] duration-100 ease-linear',
                        isSucceeded ? 'bg-success-soft' : 'bg-muted/50',
                    )}
                    style={{
                        width: `${Math.max(0, remainingMs / closeAfter) * 100}%`,
                    }}
                />
            )}
            <div className="relative flex items-center gap-2">
                {isRunning && (
                    <RefreshCw className="size-3.5 animate-spin text-primary" />
                )}
                {isSucceeded && (
                    <CheckCircle2 className="size-3.5 text-success" />
                )}
                {isFailed && (
                    <AlertCircle className="size-3.5 text-destructive" />
                )}
                <span className="flex max-w-[260px] min-w-0 flex-col">
                    <span className="truncate text-xs font-medium text-foreground">
                        {stream.label}
                    </span>
                    {isRunning && (currentStep || elapsed) && (
                        <span className="truncate text-xs text-muted-foreground">
                            {currentStep ?? 'Starting…'}
                            {elapsed && (
                                <span className="font-mono text-muted-foreground">
                                    {' · '}
                                    {elapsed}
                                </span>
                            )}
                        </span>
                    )}
                </span>
                <StatusPill tone={statusTone}>{statusLabel}</StatusPill>
            </div>

            <div className="relative flex items-center gap-1 border-l border-border pl-2">
                <button
                    type="button"
                    onClick={() => onExpand(seed.id)}
                    className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-foreground transition hover:bg-muted/50"
                >
                    <ChevronUp className="size-3.5" />
                    <span>Logs</span>
                </button>
                <button
                    type="button"
                    title="Detach window"
                    onClick={() => void detach()}
                    className="rounded-md p-1 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
                >
                    <ExternalLink className="size-3.5" />
                </button>
                {!isRunning && (
                    <button
                        type="button"
                        title="Dismiss"
                        onClick={() => onDismiss(seed.id)}
                        className="rounded-md p-1 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
                    >
                        <X className="size-3.5" />
                    </button>
                )}
            </div>
        </div>
    );
}

const explicitlyCollapsedIds = new Set<number>();

export default function RunDrawer() {
    const page = usePage<{
        activeRuns?: ActiveRunSummary[];
    }>();

    const activeRunsFromProps = page.props.activeRuns ?? [];
    const incomingKey = activeRunsFromProps.map((run) => run.id).join(',');

    // One card per run still being tracked, newest first. While on the page,
    // a run stays here (showing its final state) after it finishes, until dismissed.
    // On fresh page mount/reload, we only track runs that are currently active in props.
    const [seeds, setSeeds] = useState<ActiveRunSummary[]>(() => [
        ...activeRunsFromProps,
    ]);

    // Starts collapsed by default — a run only pops its panel open once it
    // finishes (see TrackedRun's onFinished), not the moment it starts. A
    // freshly-started run taking over the screen while the person is still
    // looking at whatever they just clicked was reported live (2026-11-02)
    // as bad UX; minimized-by-default with a surfaced result is the fix.
    const [expandedId, setExpandedId] = useState<number | null>(null);
    const moveAside = useIsAnyRightDrawerOpen();

    useEffect(() => {
        const known = new Set(seeds.map((seed) => seed.id));
        const fresh = activeRunsFromProps.filter((run) => !known.has(run.id));

        if (fresh.length === 0) {
            return;
        }

        setSeeds((prev) => [...fresh, ...prev]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [incomingKey]);

    function expand(id: number) {
        explicitlyCollapsedIds.delete(id);
        setExpandedId(id);
    }

    function collapse(id: number) {
        explicitlyCollapsedIds.add(id);
        setExpandedId(null);
    }

    function dismiss(id: number) {
        explicitlyCollapsedIds.delete(id);
        setSeeds((prev) => prev.filter((seed) => seed.id !== id));
        setExpandedId((prev) => (prev === id ? null : prev));
    }

    function finished(id: number, stays: boolean) {
        // A run that closes itself stays a pill; only one that needs reading
        // (a failure, or a success with a next step) opens its log.
        if (!stays || explicitlyCollapsedIds.has(id)) {
            return;
        }
        // Only steal the expanded slot if nothing else is already in it —
        // a run finishing shouldn't yank focus from one you're reading.
        setExpandedId((prev) => prev ?? id);
    }

    if (page.component === 'runs/show' || seeds.length === 0) {
        // The runs/show page already shows its own run's full terminal
        // inline — the floating HUD would just duplicate that one card.
        return null;
    }

    return (
        <aside
            aria-label="Activity HUD"
            // Below every drawer/modal overlay (all z-50, mounted later in the
            // DOM so they'd otherwise win the tie and sit on top) so an open
            // drawer's own footer buttons are never covered by this HUD —
            // still comfortably above ordinary page content. A right-anchored
            // drawer being open would otherwise hide this completely behind
            // it (exactly where Quick Launch tells someone to come look for
            // it), so it moves to the opposite corner instead.
            className={cn(
                'fixed bottom-4 z-40 flex flex-col',
                moveAside ? 'left-6 items-start' : 'right-6 items-end',
            )}
        >
            {seeds.map((seed) => (
                <TrackedRun
                    key={seed.id}
                    seed={seed}
                    expanded={seed.id === expandedId}
                    onExpand={expand}
                    onCollapse={collapse}
                    onDismiss={dismiss}
                    onFinished={finished}
                />
            ))}
        </aside>
    );
}
