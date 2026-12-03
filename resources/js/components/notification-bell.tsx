import { Link, router, usePage } from '@inertiajs/react';
import {
    Activity,
    AlertCircle,
    ArrowRight,
    ArrowUpCircle,
    Bell,
    Check,
    CheckCheck,
    CheckCircle2,
    Clock,
    X,
} from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import StatusPill, { type Tone } from '@/components/status-pill';
import { runStatus } from '@/lib/servers';
import { cn } from '@/lib/utils';
import { index as runsIndex, show as showRun } from '@/routes/runs';
import { show as showSettings } from '@/routes/settings';
import type {
    ActiveRunSummary,
    NotificationItem,
    NotificationPayload,
    RecentRunSummary,
    RunStatus,
} from '@/types/larakube';
import {
    NativeEvents,
    useNativeEventReload,
    useRunReload,
} from '@/lib/native-events';

function formatRelativeTime(iso: string | null): string {
    if (!iso) return '—';
    const date = new Date(iso);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays === 1) return '1d ago';
    if (diffDays < 7) return `${diffDays}d ago`;

    return date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
    });
}

function StatusIcon({ status, type }: { status?: RunStatus; type?: string }) {
    if (type === 'update') {
        return <ArrowUpCircle className="size-3.5 shrink-0 text-indigo-500" />;
    }
    if (status === 'running') {
        return (
            <span className="relative flex size-3.5 items-center justify-center">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-amber-500" />
            </span>
        );
    }
    if (status === 'failed') {
        return <AlertCircle className="size-3.5 shrink-0 text-rose-500" />;
    }
    if (status === 'succeeded') {
        return <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />;
    }
    return <X className="size-3.5 shrink-0 text-muted-foreground" />;
}

export default function NotificationBell() {
    const page = usePage<{
        activeRuns?: ActiveRunSummary[];
        recentRuns?: RecentRunSummary[];
        notifications?: NotificationPayload;
    }>();

    const activeRuns = page.props.activeRuns ?? [];
    const notifications = page.props.notifications;
    const items = notifications?.items ?? [];
    const unreadCount = notifications?.unreadCount ?? 0;
    const isRunning = activeRuns.length > 0;

    const [open, setOpen] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    // Show a run the moment it starts or ends, from any window, the tray or MCP (ADR 0021).
    useRunReload(['activeRuns', 'recentRuns', 'notifications']);
    useNativeEventReload(NativeEvents.notificationCreated, ['notifications']);

    // Backstop poll while runs are executing (events carry the immediate updates).
    useEffect(() => {
        if (!isRunning) return;

        const interval = setInterval(() => {
            router.reload({
                only: ['activeRuns', 'recentRuns', 'notifications'],
            });
        }, 15000);

        return () => clearInterval(interval);
    }, [isRunning]);

    // Handle click outside and Escape key
    useEffect(() => {
        if (!open) return;

        function onPointerDown(event: globalThis.MouseEvent) {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target as Node)
            ) {
                setOpen(false);
            }
        }

        function onKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setOpen(false);
            }
        }

        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    function toggleOpen() {
        if (!open) {
            router.reload({
                only: ['activeRuns', 'recentRuns', 'notifications'],
            });
            setOpen(true);
        } else {
            setOpen(false);
        }
    }

    function handleMarkAllAsRead() {
        router
            .optimistic((props) => {
                const payload = (
                    props as { notifications?: NotificationPayload }
                ).notifications;

                if (!payload) {
                    return {};
                }

                const now = new Date().toISOString();

                return {
                    notifications: {
                        ...payload,
                        unreadCount: 0,
                        items: payload.items.map((entry) =>
                            entry.read_at ? entry : { ...entry, read_at: now },
                        ),
                    },
                };
            })
            .post(
                '/notifications/read-all',
                {},
                {
                    preserveScroll: true,
                    preserveState: true,
                    only: ['notifications'],
                },
            );
    }

    function handleMarkAsRead(id: string, e?: MouseEvent) {
        e?.stopPropagation();
        e?.preventDefault();
        router
            .optimistic((props) => {
                const payload = (
                    props as { notifications?: NotificationPayload }
                ).notifications;

                if (!payload) {
                    return {};
                }

                let decremented = false;
                const now = new Date().toISOString();
                const items = payload.items.map((entry) => {
                    if (entry.id === id && !entry.read_at) {
                        decremented = true;

                        return { ...entry, read_at: now };
                    }

                    return entry;
                });

                return {
                    notifications: {
                        ...payload,
                        unreadCount: decremented
                            ? Math.max(0, payload.unreadCount - 1)
                            : payload.unreadCount,
                        items,
                    },
                };
            })
            .post(
                `/notifications/${id}/read`,
                {},
                {
                    preserveScroll: true,
                    preserveState: true,
                    only: ['notifications'],
                },
            );
    }

    function handleNotificationClick(item: NotificationItem) {
        if (!item.read_at) {
            handleMarkAsRead(item.id);
        }
        setOpen(false);

        if (item.data.type === 'update') {
            router.visit(showSettings().url);
        } else if (item.data.run_id) {
            router.visit(showRun(item.data.run_id).url);
        }
    }

    return (
        <div ref={containerRef} className="relative">
            <button
                type="button"
                onClick={toggleOpen}
                aria-label="Activity and notifications"
                aria-expanded={open}
                title="Activity & Notifications"
                className={cn(
                    'relative flex size-8 cursor-pointer items-center justify-center rounded-lg border transition',
                    open
                        ? 'border-border bg-muted/50 text-foreground shadow-2xs'
                        : 'border-transparent text-muted-foreground hover:border-border/60 hover:bg-muted/50 hover:text-foreground',
                )}
            >
                <Bell className="size-4" />

                {/* Status Badges */}
                {isRunning ? (
                    <span
                        className="absolute -top-0.5 -right-0.5 flex size-2.5"
                        title={`${activeRuns.length} run(s) in progress`}
                    >
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                        <span className="relative inline-flex size-2.5 rounded-full bg-amber-500" />
                    </span>
                ) : unreadCount > 0 ? (
                    <span
                        className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white shadow-2xs"
                        title={`${unreadCount} unread notification(s)`}
                    >
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                ) : null}
            </button>

            {/* Dropdown Popover */}
            {open && (
                <div
                    role="dialog"
                    aria-label="Activity notifications"
                    className="absolute top-full left-0 z-50 mt-2 w-88 animate-in overflow-hidden rounded-xl border border-border bg-card shadow-2xl duration-100 zoom-in-95 fade-in"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between border-b border-border/60 bg-muted/50 px-3.5 py-2.5">
                        <div className="flex items-center gap-2">
                            <Activity className="size-3.5 text-indigo-500" />
                            <span className="text-xs font-semibold text-foreground">
                                Notifications
                            </span>
                            {unreadCount > 0 && (
                                <span className="py-0.2 rounded-full bg-indigo-500/10 px-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                                    {unreadCount} unread
                                </span>
                            )}
                        </div>
                        {isRunning ? (
                            <span className="flex items-center gap-1.5 text-xs font-medium text-amber-500">
                                <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
                                {activeRuns.length} running
                            </span>
                        ) : unreadCount > 0 ? (
                            <button
                                type="button"
                                onClick={handleMarkAllAsRead}
                                className="flex cursor-pointer items-center gap-1 text-xs font-medium text-indigo-600 transition hover:text-indigo-700 dark:text-indigo-400"
                                title="Mark all notifications as read"
                            >
                                <CheckCheck className="size-3" />
                                <span>Mark all read</span>
                            </button>
                        ) : (
                            <span className="text-xs text-muted-foreground">
                                All caught up
                            </span>
                        )}
                    </div>

                    {/* Notification List */}
                    <div className="max-h-80 divide-y divide-border/40 overflow-y-auto pr-1">
                        {items.length === 0 ? (
                            <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                                <Clock className="mb-2 size-6 text-muted-foreground" />
                                <p className="text-xs font-medium text-muted-foreground">
                                    No activity yet
                                </p>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                    CLI runs and commands will appear here.
                                </p>
                            </div>
                        ) : (
                            items.map((item) => {
                                const isUnread = !item.read_at;
                                const status = item.data.status;
                                const [statusLabel, statusTone]: [
                                    string,
                                    Tone,
                                ] =
                                    status && runStatus[status]
                                        ? runStatus[status]
                                        : [status ?? 'Done', 'muted'];

                                return (
                                    <div
                                        key={item.id}
                                        onClick={() =>
                                            handleNotificationClick(item)
                                        }
                                        className={cn(
                                            'group flex cursor-pointer items-start gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-muted/50',
                                            isUnread &&
                                                'bg-indigo-50/40 dark:bg-indigo-950/20',
                                        )}
                                    >
                                        <div className="mt-0.5 shrink-0">
                                            <StatusIcon
                                                status={status}
                                                type={item.data.type}
                                            />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center justify-between gap-2">
                                                <span
                                                    className={cn(
                                                        'truncate text-xs font-medium',
                                                        isUnread
                                                            ? 'font-semibold text-foreground'
                                                            : 'text-muted-foreground',
                                                    )}
                                                >
                                                    {item.data.title ??
                                                        item.data.message ??
                                                        'Activity'}
                                                </span>
                                                <div className="flex shrink-0 items-center gap-1.5">
                                                    {status && (
                                                        <StatusPill
                                                            tone={statusTone}
                                                        >
                                                            {statusLabel}
                                                        </StatusPill>
                                                    )}
                                                    {isUnread && (
                                                        <button
                                                            type="button"
                                                            onClick={(e) =>
                                                                handleMarkAsRead(
                                                                    item.id,
                                                                    e,
                                                                )
                                                            }
                                                            className="flex size-4.5 cursor-pointer items-center justify-center rounded text-muted-foreground opacity-0 transition group-hover:opacity-100 hover:bg-border hover:text-foreground"
                                                            title="Mark as read"
                                                        >
                                                            <Check className="size-3" />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                                                <span>
                                                    {formatRelativeTime(
                                                        item.created_at,
                                                    )}
                                                </span>
                                                {item.data.duration && (
                                                    <>
                                                        <span>·</span>
                                                        <span>
                                                            {item.data.duration}
                                                        </span>
                                                    </>
                                                )}
                                                {isUnread && (
                                                    <span className="size-1.5 rounded-full bg-indigo-500" />
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* Footer */}
                    <div className="border-t border-border/60 bg-muted/30 px-3.5 py-2">
                        <Link
                            href={runsIndex().url}
                            onClick={() => setOpen(false)}
                            className="flex items-center justify-between text-xs font-medium text-muted-foreground transition hover:text-foreground"
                        >
                            <span>View all in Activity</span>
                            <ArrowRight className="size-3" />
                        </Link>
                    </div>
                </div>
            )}
        </div>
    );
}
