import { useEffect, useState } from 'react';
import { Deferred, Head, Link, usePage } from '@inertiajs/react';
import { ChevronRight, Download, Plus, Settings } from 'lucide-react';
import { buttonClass } from '@/components/button';
import DevBoxImportModal from '@/components/devbox-import-modal';
import PageHeader from '@/components/page-header';
import Redactable from '@/components/redactable';
import ProviderLogo from '@/components/provider-logo';
import { ServerActions } from '@/components/server-dialogs';
import ExperimentalBadge from '@/components/experimental-badge';
import StatusPill from '@/components/status-pill';
import ViewToggle, { type ViewMode } from '@/components/view-toggle';
import { getServerStatusBadge } from '@/lib/servers';
import { create, show } from '@/routes/devboxes';
import { show as settingsShow } from '@/routes/settings';
import { index as workspacesIndex } from '@/routes/workspaces';
import { providerLabels } from '@/types/larakube';
import type { Server, Untested } from '@/types/larakube';

export default function DevBoxes({
    devBoxes,
    disabled = false,
}: {
    devBoxes?: Server[] | null;
    disabled?: boolean;
}) {
    const { untested } = usePage<{ untested: Untested }>().props;
    const [viewMode, setViewMode] = useState<ViewMode>('table');
    const [importOpen, setImportOpen] = useState(false);

    useEffect(() => {
        const saved = localStorage.getItem('larakube_view_mode_devboxes');
        if (saved === 'cards' || saved === 'table') {
            setViewMode(saved);
        }
    }, []);

    const handleViewModeChange = (mode: ViewMode) => {
        setViewMode(mode);
        localStorage.setItem('larakube_view_mode_devboxes', mode);
    };

    if (disabled) {
        return (
            <>
                <Head title="Dev Boxes" />
                <PageHeader
                    title="Dev Boxes"
                    badge={
                        untested.capabilities.includes('dev-boxes') && (
                            <ExperimentalBadge side="bottom" />
                        )
                    }
                />
                <div className="rounded-xl bg-card px-8 py-14 text-center ring-1 ring-border ring-inset">
                    <p className="text-lg font-semibold tracking-[-0.015em]">
                        Experimental features are off
                    </p>
                    <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
                        Dev boxes are still being tried out. Turn on &ldquo;Show
                        experimental features&rdquo; in Settings and save to use
                        them. Dev boxes you already made keep running either
                        way.
                    </p>
                    <Link
                        href={settingsShow().url}
                        className={buttonClass('primary', 'md', 'mt-5')}
                    >
                        <Settings className="size-4" />
                        <span>Open Settings</span>
                    </Link>
                </div>
            </>
        );
    }

    return (
        <>
            <Head title="Dev Boxes" />
            <PageHeader
                title="Dev Boxes"
                badge={
                    untested.capabilities.includes('dev-boxes') && (
                        <ExperimentalBadge side="bottom" />
                    )
                }
                subtitle="A server you work on, like your own computer: Podman, a local cluster and the LaraKube CLI. Make an app there, run it, and deploy it from there. Billed by your provider."
                actions={
                    <div className="flex items-center gap-2.5">
                        <ViewToggle
                            mode={viewMode}
                            onChange={handleViewModeChange}
                        />
                        <button
                            type="button"
                            onClick={() => setImportOpen(true)}
                            className={buttonClass('secondary')}
                        >
                            <Download className="size-4" />
                            <span>Import dev box</span>
                        </button>
                        <Link
                            href={create().url}
                            className={buttonClass('primary')}
                        >
                            <Plus className="size-4" />
                            <span>Create a dev box</span>
                        </Link>
                    </div>
                }
            />

            <Deferred
                data="devBoxes"
                fallback={
                    <div className="h-40 animate-pulse rounded-xl bg-card ring-1 ring-border" />
                }
            >
                {devBoxes == null ? (
                    <p className="text-sm text-muted-foreground">
                        The LaraKube CLI isn't ready yet. Finish Setup first.
                    </p>
                ) : devBoxes.length === 0 ? (
                    <div className="rounded-xl bg-card px-8 py-14 text-center ring-1 ring-border ring-inset">
                        <p className="text-lg font-semibold tracking-[-0.015em]">
                            No dev boxes yet
                        </p>
                        <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
                            A dev box is a server with Podman, a local cluster
                            and the LaraKube CLI already set up. Create one,
                            connect with SSH, and run{' '}
                            <span className="font-mono">larakube new</span>.
                        </p>
                        <div className="mt-5 flex items-center justify-center gap-2.5">
                            <button
                                type="button"
                                onClick={() => setImportOpen(true)}
                                className={buttonClass('secondary')}
                            >
                                <Download className="size-4" />
                                <span>Import bundle</span>
                            </button>
                            <Link
                                href={create().url}
                                className={buttonClass('primary')}
                            >
                                <Plus className="size-4" />
                                <span>Create a dev box</span>
                            </Link>
                        </div>
                    </div>
                ) : (
                    <DevBoxList boxes={devBoxes} viewMode={viewMode} />
                )}
            </Deferred>

            <DevBoxImportModal
                isOpen={importOpen}
                onClose={() => setImportOpen(false)}
            />

            <p className="mt-8 text-xs text-muted-foreground">
                Looking for browser editors on a deploy server?{' '}
                <Link
                    href={workspacesIndex().url}
                    className="text-foreground underline"
                >
                    Browser workspaces
                </Link>{' '}
                (advanced).
            </p>
        </>
    );
}

function DevBoxList({
    boxes,
    viewMode,
}: {
    boxes: Server[];
    viewMode: ViewMode;
}) {
    if (viewMode === 'cards') {
        return (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
                {boxes.map((box) => {
                    const [label, tone] = getServerStatusBadge(box.status);

                    return (
                        <div
                            key={box.name}
                            className="rounded-xl bg-card p-4 ring-1 ring-border transition-all ring-inset hover:ring-border"
                        >
                            <Link href={show(box.name).url} className="block">
                                <div className="flex items-center justify-between gap-3">
                                    <span className="truncate text-sm font-semibold">
                                        {box.name}
                                    </span>
                                    <StatusPill tone={tone}>{label}</StatusPill>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                    <ProviderLogo
                                        provider={box.provider}
                                        size="xs"
                                    />
                                    <span>
                                        {providerLabels[box.provider] ??
                                            box.provider}
                                    </span>
                                    {box.region && <span>· {box.region}</span>}
                                </div>
                                <div className="mt-3 flex items-center justify-between">
                                    <span className="font-mono text-xs text-muted-foreground">
                                        {box.ip ? (
                                            <Redactable
                                                value={box.ip}
                                                kind="ip"
                                            />
                                        ) : (
                                            'Provisioning IP…'
                                        )}
                                    </span>
                                    <span className="text-sm font-medium text-primary hover:underline">
                                        View →
                                    </span>
                                </div>
                            </Link>
                            <div className="mt-3 border-t border-border pt-3">
                                <ServerActions server={box} />
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    }

    return (
        <div className="overflow-hidden rounded-xl bg-card px-5.5 ring-1 ring-border ring-inset">
            <table className="w-full text-left text-sm">
                <thead>
                    <tr className="text-xs text-muted-foreground">
                        {[
                            'Name',
                            'Provider',
                            'Region',
                            'IP address',
                            'Status',
                            'Quick actions',
                            '',
                        ].map((heading) => (
                            <th key={heading} className="py-3 font-medium">
                                {heading}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {boxes.map((box) => {
                        const [label, tone] = getServerStatusBadge(box.status);

                        return (
                            <tr
                                key={box.name}
                                className="border-t border-border"
                            >
                                <td className="py-3.5 font-medium">
                                    <Link
                                        href={show(box.name).url}
                                        className="font-semibold hover:underline"
                                    >
                                        {box.name}
                                    </Link>
                                </td>
                                <td className="text-muted-foreground">
                                    <div className="flex items-center gap-1.5">
                                        <ProviderLogo
                                            provider={box.provider}
                                            size="xs"
                                        />
                                        <span>
                                            {providerLabels[box.provider] ??
                                                box.provider}
                                        </span>
                                    </div>
                                </td>
                                <td className="font-mono text-sm text-muted-foreground">
                                    {box.region ?? '—'}
                                </td>
                                <td className="font-mono text-sm">
                                    {box.ip ? (
                                        <Redactable value={box.ip} kind="ip" />
                                    ) : (
                                        '—'
                                    )}
                                </td>
                                <td>
                                    <StatusPill tone={tone}>{label}</StatusPill>
                                </td>
                                <td className="py-2">
                                    <ServerActions server={box} />
                                </td>
                                <td className="text-right">
                                    <Link
                                        href={show(box.name).url}
                                        className="inline-flex p-1 text-muted-foreground transition-colors hover:text-foreground"
                                        aria-label={`Open ${box.name}`}
                                    >
                                        <ChevronRight className="size-4" />
                                    </Link>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
