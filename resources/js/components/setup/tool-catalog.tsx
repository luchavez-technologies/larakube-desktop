import { useEffect, useRef, useState } from 'react';
import { router } from '@inertiajs/react';
import {
    ArrowUpCircle,
    Check,
    Copy,
    Download,
    RefreshCw,
    RotateCw,
} from 'lucide-react';
import Button from '@/components/button';
import { ListRow, TwoLine } from '@/components/list-row';
import ProviderLogo from '@/components/provider-logo';
import StatusPill from '@/components/status-pill';
import { sendJson } from '@/lib/http';
import {
    forgetToolStatus,
    toolIsInstalled,
    useToolStatus,
} from '@/lib/tool-status';
import { cn } from '@/lib/utils';
import { install, update } from '@/routes/setup/tools';
import type { Tool } from '@/types/larakube';

export type CatalogEntry = Omit<Tool, 'installed' | 'path' | 'version'>;

/** An indeterminate progress bar — installs stream no byte count, so this communicates "working" without faking a percentage. */
function InstallingBar() {
    return (
        <div className="flex items-center gap-2">
            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                <div className="h-full w-1/3 animate-indeterminate rounded-full bg-primary" />
            </div>
            <span className="text-xs font-medium text-muted-foreground">
                Installing…
            </span>
        </div>
    );
}

function CopyablePath({ path }: { path: string }) {
    const [copied, setCopied] = useState(false);

    const copy = () => {
        void navigator.clipboard?.writeText(path);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
    };

    return (
        <button
            type="button"
            onClick={copy}
            title={copied ? 'Copied location' : `Copy path: ${path}`}
            aria-label={copied ? 'Copied location' : `Copy path ${path}`}
            className="group -mx-1 mt-0.5 inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-left font-mono text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
            <span className="truncate">{path}</span>
            {copied ? (
                <>
                    <Check className="size-3 shrink-0 text-success" />
                    <span className="font-sans text-xs font-medium text-success">
                        Copied
                    </span>
                </>
            ) : (
                <Copy className="size-3 shrink-0 opacity-60 transition-opacity group-hover:opacity-100" />
            )}
        </button>
    );
}

/** Marks a tool that exists on both Windows and LaraKube Linux. */
export function AlsoOnBadge({ label }: { label: string }) {
    return (
        <span className="inline-flex shrink-0 items-center rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border">
            {label}
        </span>
    );
}

export function ToolRow({
    entry,
    channel,
    refresh,
    highlight = false,
    installing = false,
    hideEnvironment = false,
    alsoOn,
}: {
    entry: CatalogEntry;
    channel: string;
    refresh: number;
    highlight?: boolean;
    /** Inside a per-side tab, where the tab already says Windows or LaraKube Linux. */
    hideEnvironment?: boolean;
    /** The tool also exists on the other side, e.g. "Also in LaraKube Linux". */
    alsoOn?: string;
    /** This row's install/update is the one an in-progress "Install everything" run is currently on. */
    installing?: boolean;
}) {
    const rowRef = useRef<HTMLDivElement>(null);
    const { status, checking } = useToolStatus(entry.slug, refresh);
    const tool = status ? { ...entry, ...status } : null;
    const isCorrupted = Boolean(
        tool && tool.installed && tool.version === null && tool.diagnostic,
    );

    useEffect(() => {
        if (highlight && rowRef.current) {
            rowRef.current.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
            });
        }
    }, [highlight]);

    return (
        <div
            ref={rowRef}
            className={cn(
                'transition-all duration-500',
                highlight &&
                    'ring-offset-surface my-1 rounded-xl bg-primary/5 px-2.5 shadow-xs ring-2 ring-primary/60 ring-offset-2',
            )}
        >
            <ListRow
                action={
                    installing ? (
                        <InstallingBar />
                    ) : tool && !checking ? (
                        <ToolState tool={tool} channel={channel} />
                    ) : (
                        <RefreshCw className="size-4 animate-spin text-muted-foreground" />
                    )
                }
            >
                <div className="flex min-w-0 items-center gap-3">
                    <ProviderLogo slug={entry.slug} size="sm" />
                    <div className="min-w-0">
                        <TwoLine
                            title={
                                <span className="flex flex-wrap items-center gap-2">
                                    <span>
                                        {entry.required
                                            ? entry.label
                                            : `${entry.label} · optional`}
                                    </span>
                                    {entry.environment && !hideEnvironment && (
                                        <span
                                            className={cn(
                                                'inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-xs font-semibold ring-1',
                                                entry.environment === 'windows'
                                                    ? 'bg-sky-500/10 text-sky-600 ring-sky-500/20 dark:text-sky-400'
                                                    : 'bg-amber-500/10 text-amber-600 ring-amber-500/20 dark:text-amber-400',
                                            )}
                                        >
                                            {entry.environment === 'windows'
                                                ? 'Windows'
                                                : 'WSL'}
                                        </span>
                                    )}
                                    {tool && !checking && (
                                        <StatusPill
                                            tone={
                                                isCorrupted
                                                    ? 'bad'
                                                    : tool.installed
                                                      ? 'ok'
                                                      : tool.required
                                                        ? 'bad'
                                                        : 'muted'
                                            }
                                            title={
                                                isCorrupted
                                                    ? (tool.diagnostic ??
                                                      undefined)
                                                    : undefined
                                            }
                                        >
                                            {isCorrupted
                                                ? 'Corrupted'
                                                : tool.installed
                                                  ? 'Installed'
                                                  : 'Missing'}
                                        </StatusPill>
                                    )}
                                    {alsoOn && <AlsoOnBadge label={alsoOn} />}
                                    {highlight && !tool?.installed && (
                                        <span className="inline-flex shrink-0 animate-pulse items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary ring-1 ring-primary/20">
                                            Recommended for Observability
                                        </span>
                                    )}
                                </span>
                            }
                            detail={
                                isCorrupted ? (
                                    <span
                                        className="text-destructive"
                                        title={tool?.diagnostic ?? undefined}
                                    >
                                        Corrupted or unreadable binary — click
                                        Reinstall to replace it.
                                    </span>
                                ) : tool?.installed ? (
                                    (tool.version ??
                                    // version check failed without diagnostic
                                    (tool.path ? (
                                        <span title={tool.path}>Installed</span>
                                    ) : (
                                        'Installed'
                                    )))
                                ) : (
                                    entry.purpose
                                )
                            }
                            mono={tool?.installed && tool.version != null}
                        />
                        {tool?.installed && tool.path && (
                            <CopyablePath path={tool.path} />
                        )}
                    </div>
                </div>
            </ListRow>
        </div>
    );
}

function ownerLabel(channel: Tool['channel']): string {
    switch (channel) {
        case 'homebrew':
            return 'Homebrew';
        case 'system':
            return 'your system package manager';
        default:
            return 'another installer';
    }
}

function ToolState({ tool, channel }: { tool: Tool; channel: string }) {
    const [submitting, setSubmitting] = useState(false);
    const isCorrupted =
        tool.installed && tool.version === null && Boolean(tool.diagnostic);
    const isLaraKubeCli =
        tool.slug === 'larakube' || tool.slug === 'larakube-wsl';

    const handleAction = (url: string, data?: Record<string, string>) => {
        setSubmitting(true);
        router.post(url, data ?? {}, {
            preserveScroll: true,
            preserveState: true,
            only:
                tool.slug === 'larakube'
                    ? ['activeRuns', 'versions']
                    : ['activeRuns'],
            onSuccess: () => {
                forgetToolStatus(tool.slug);
            },
            onFinish: () => {
                setSubmitting(false);
            },
        });
    };

    const actionUrl =
        tool.slug === 'larakube' ? '/setup/cli/update' : update(tool.slug).url;
    const updatePayload: Record<string, string> | undefined = isLaraKubeCli
        ? { channel }
        : undefined;
    const reinstallPayload: Record<string, string> = isLaraKubeCli
        ? { channel, reinstall: '1' }
        : { reinstall: '1' };

    if (tool.installed) {
        if (!tool.installable) {
            return null;
        }

        // The CLI leaves a copy apt/snap or another installer owns alone
        // (a second copy would lose to whichever is first on PATH), so offer
        // no Update/Reinstall it would refuse; say who to update it with.
        if (tool.managed === false && !isLaraKubeCli) {
            return (
                <span
                    className="text-xs text-muted-foreground"
                    title={`${tool.path ?? tool.label} was installed by ${ownerLabel(tool.channel)}. Update it there.`}
                >
                    Managed by {ownerLabel(tool.channel)}
                </span>
            );
        }

        if (isCorrupted) {
            return (
                <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={submitting}
                    onClick={() => handleAction(actionUrl, reinstallPayload)}
                >
                    <RotateCw
                        className={cn('size-3.5', submitting && 'animate-spin')}
                    />
                    <span>Reinstall</span>
                </Button>
            );
        }

        if (isLaraKubeCli) {
            return (
                <div className="flex items-center gap-1.5">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={submitting}
                        onClick={() =>
                            handleAction(actionUrl, reinstallPayload)
                        }
                    >
                        <RotateCw
                            className={cn(
                                'size-3.5',
                                submitting && 'animate-spin',
                            )}
                        />
                        <span>Reinstall</span>
                    </Button>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={submitting}
                        onClick={() => handleAction(actionUrl, updatePayload)}
                    >
                        {submitting ? (
                            <RefreshCw className="size-3.5 animate-spin" />
                        ) : (
                            <ArrowUpCircle className="size-3.5" />
                        )}
                        <span>Update</span>
                    </Button>
                </div>
            );
        }

        return (
            <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={submitting}
                onClick={() => handleAction(actionUrl, updatePayload)}
            >
                {submitting ? (
                    <RefreshCw className="size-3.5 animate-spin" />
                ) : (
                    <ArrowUpCircle className="size-3.5" />
                )}
                <span>Update</span>
            </Button>
        );
    }

    if (!tool.installable) {
        return null;
    }

    return (
        <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={submitting}
            onClick={() => handleAction(install(tool.slug).url, { channel })}
        >
            {submitting ? (
                <RefreshCw className="size-3.5 animate-spin" />
            ) : (
                <Download className="size-3.5" />
            )}
            <span>Install</span>
        </Button>
    );
}

/**
 * Polls the same `/runs/{id}/stream` endpoint the floating run HUD
 * (run-drawer.tsx's TrackedRun) already uses, until the run leaves
 * "running" — so a caller can genuinely wait for one install to finish,
 * not just for the HTTP request that started it to come back.
 */
async function waitForRunToFinish(runId: number): Promise<void> {
    for (;;) {
        const res = await sendJson<{ status: string }>(
            `/runs/${runId}/stream`,
            'GET',
        );

        if (!res.ok || res.data.status !== 'running') {
            return;
        }

        await new Promise((resolve) => setTimeout(resolve, 1200));
    }
}

/**
 * Installs every installable tool in the (filtered) catalog that isn't
 * already present, one after another — genuinely one at a time, each
 * awaited to completion before the next starts, not just the HTTP request
 * that kicks it off. CliRunner::start() spawns a background process and
 * returns immediately (see CliRunner.php), so without waitForRunToFinish()
 * every install below would actually run concurrently as independent OS
 * processes — several large downloads (kubectl/OpenTofu/the Google Cloud
 * SDK, 50-150MB each) competing for bandwidth and memory at once on a fresh
 * machine, confirmed live (2026-10-29) to be confusing and resource-risky
 * during first-run onboarding, which is exactly the case this button exists
 * for.
 *
 * Checks each tool's live status before firing its install — `larakube
 * setup --tools=X` is supposed to no-op when a tool is already present, but
 * confirmed live (2026-10-30) that re-running it against an already-working
 * kubectl/gcloud on Windows can still fail (file-in-use, partial
 * re-extraction, etc.), which then shows a contradictory "Failed" run next
 * to a row that still correctly says "Installed" from before. Skipping
 * already-installed tools entirely avoids touching a tool this button has
 * no reason to touch.
 */
/**
 * Card footer: sits under the list so people read which tools it will install
 * before committing to all of them.
 */
function InstallAllButton({
    catalog,
    channel,
    showLocalOnly,
    onInstallingChange,
}: {
    catalog: CatalogEntry[];
    channel: string;
    showLocalOnly: boolean;
    onInstallingChange: (slug: string | null) => void;
}) {
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState<{
        done: number;
        total: number;
    } | null>(null);

    const targets = catalog.filter(
        (entry) => entry.installable && (showLocalOnly || !entry.localOnly),
    );

    if (targets.length === 0) {
        return null;
    }

    const runAll = async () => {
        setRunning(true);
        setProgress({ done: 0, total: targets.length });

        for (const [index, entry] of targets.entries()) {
            if (await toolIsInstalled(entry.slug)) {
                setProgress({ done: index + 1, total: targets.length });
                continue;
            }

            onInstallingChange(entry.slug);

            const runId = await new Promise<number | null>((resolve) => {
                router.post(
                    install(entry.slug).url,
                    { channel },
                    {
                        preserveScroll: true,
                        preserveState: true,
                        only: ['activeRuns'],
                        onSuccess: (page) => {
                            const runs = (page.props.activeRuns ?? []) as {
                                id: number;
                            }[];
                            resolve(runs.length > 0 ? runs[0].id : null);
                        },
                        onError: () => resolve(null),
                    },
                );
            });

            if (runId !== null) {
                await waitForRunToFinish(runId);
            }

            forgetToolStatus(entry.slug);
            setProgress({ done: index + 1, total: targets.length });
        }

        onInstallingChange(null);
        setProgress(null);
        setRunning(false);
    };

    return (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground">
                Installs any tool above that is still missing.
            </p>
            <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={running}
                onClick={runAll}
            >
                {running ? (
                    <RefreshCw className="size-3.5 animate-spin" />
                ) : (
                    <Download className="size-3.5" />
                )}
                <span>
                    {running && progress
                        ? `Installing… (${progress.done} of ${progress.total})`
                        : 'Install everything'}
                </span>
            </Button>
        </div>
    );
}

/** A full "Command-line tools" list, reused by the Setup page and the onboarding wizard's install step. */
export default function ToolCatalogList({
    catalog,
    channel,
    refresh,
    showLocalOnly = true,
    highlight,
    onCheckAgain,
    checking = false,
    hideEnvironment = false,
    alsoOn = {},
}: {
    catalog: CatalogEntry[];
    channel: string;
    refresh: number;
    showLocalOnly?: boolean;
    highlight?: string | null;
    hideEnvironment?: boolean;
    /** Per slug: the badge for a tool that also exists on the other side. */
    alsoOn?: Record<string, string>;
    onCheckAgain?: () => void;
    checking?: boolean;
}) {
    const [installingSlug, setInstallingSlug] = useState<string | null>(null);

    return (
        <>
            {onCheckAgain && (
                <div className="mb-3 flex justify-end">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={checking}
                        onClick={onCheckAgain}
                    >
                        <RotateCw
                            className={cn(
                                'size-3.5',
                                checking && 'animate-spin',
                            )}
                        />
                        <span>{checking ? 'Checking…' : 'Check again'}</span>
                    </Button>
                </div>
            )}
            {catalog
                .filter((entry) => showLocalOnly || !entry.localOnly)
                .map((entry) => (
                    <ToolRow
                        key={entry.slug}
                        entry={entry}
                        channel={channel}
                        refresh={refresh}
                        highlight={highlight === entry.slug}
                        installing={installingSlug === entry.slug}
                        hideEnvironment={hideEnvironment}
                        alsoOn={alsoOn[entry.slug]}
                    />
                ))}
            <InstallAllButton
                catalog={catalog}
                channel={channel}
                showLocalOnly={showLocalOnly}
                onInstallingChange={setInstallingSlug}
            />
        </>
    );
}
