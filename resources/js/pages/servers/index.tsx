import { useState, useEffect, useRef } from 'react';
import { Deferred, Head, Link, Form, router, usePage } from '@inertiajs/react';
import {
    Plus,
    ChevronRight,
    FileUp,
    FolderOpen,
    RotateCw,
    UploadCloud,
    CheckCircle2,
    X,
    Globe,
} from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import ProviderLogo from '@/components/provider-logo';
import Redactable from '@/components/redactable';
import { ServerActions } from '@/components/server-dialogs';
import StatusPill, { type Tone } from '@/components/status-pill';
import ViewToggle, { type ViewMode } from '@/components/view-toggle';
import { NativeEvents, useNativeEventReload } from '@/lib/native-events';
import { getServerStatusBadge, serverEndpointLabel } from '@/lib/servers';
import { cn } from '@/lib/utils';
import { create, show } from '@/routes/servers';
import { providerLabels } from '@/types/larakube';
import type { Server } from '@/types/larakube';

export default function ServersIndex({
    servers,
}: {
    servers?: Server[] | null;
}) {
    const { hideProjects } = usePage<{ hideProjects?: boolean }>().props;
    useNativeEventReload(NativeEvents.serversSynced, ['servers']);
    const [viewMode, setViewMode] = useState<ViewMode>('table');
    const [showImport, setShowImport] = useState(false);
    const [refreshing, setRefreshing] = useState(false);

    const handleRefresh = () => {
        setRefreshing(true);
        router.post(
            '/servers/refresh',
            {},
            {
                preserveScroll: true,
                preserveState: true,
                only: ['servers'],
                onFinish: () => setRefreshing(false),
            },
        );
    };

    useEffect(() => {
        const saved = localStorage.getItem('larakube_view_mode_servers');
        if (saved === 'cards' || saved === 'table') {
            setViewMode(saved);
        }
    }, []);

    const handleViewModeChange = (mode: ViewMode) => {
        setViewMode(mode);
        localStorage.setItem('larakube_view_mode_servers', mode);
    };

    const leftovers =
        servers?.filter((server) => server.status !== 'ready') ?? [];

    // Live reachability for every ready server, not just discovered ones —
    // "Ready" only ever meant "provisioning finished," never "still answers."
    const [health, setHealth] = useState<Record<string, boolean>>({});
    const readyContexts = (servers ?? [])
        .filter((server) => server.status === 'ready' && server.context)
        .map((server) => server.context as string);
    const readyKey = readyContexts.join('|');

    useEffect(() => {
        if (readyContexts.length === 0) return;

        const query = readyContexts
            .map((context) => `contexts[]=${encodeURIComponent(context)}`)
            .join('&');

        fetch(`/servers/health?${query}`, {
            headers: { Accept: 'application/json' },
        })
            .then((res) => (res.ok ? res.json() : {}))
            .then((answers: Record<string, boolean>) => setHealth(answers))
            .catch(() => undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [readyKey]);

    const reachable = (server: Server): boolean | undefined =>
        server.context ? health[server.context] : undefined;

    // "Ready" only ever meant "provisioning finished" — fold the live check
    // into one coherent badge instead of showing both at once, which read as
    // a contradiction (a green "Ready" pill next to an "Unreachable" badge).
    const statusBadge = (server: Server): [string, Tone] =>
        getServerStatusBadge(server, reachable(server));

    return (
        <>
            <Head title="Servers" />
            <header className="mb-5 flex items-center justify-between gap-6">
                <div>
                    <h1 className="text-3xl leading-tight font-semibold tracking-[-0.03em]">
                        Servers
                    </h1>
                    <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
                        {hideProjects
                            ? 'Kubernetes clusters and VPS servers you manage with LaraKube. Host Cluster Apps across managed Kubernetes or lightweight k3s nodes.'
                            : 'Kubernetes clusters and VPS servers you manage with LaraKube. Host Cluster Apps and deploy your projects across managed Kubernetes or lightweight k3s nodes.'}
                    </p>
                </div>
                <div className="flex items-center gap-2.5">
                    <ViewToggle
                        mode={viewMode}
                        onChange={handleViewModeChange}
                    />
                    <Button
                        variant="secondary"
                        disabled={refreshing}
                        onClick={handleRefresh}
                        className="gap-2"
                    >
                        <RotateCw
                            className={cn(
                                'size-4',
                                refreshing && 'animate-spin',
                            )}
                        />
                        <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
                    </Button>
                    <Button
                        variant="secondary"
                        onClick={() => setShowImport(true)}
                        className="gap-2"
                    >
                        <FileUp className="size-4" />
                        <span>Import Kubeconfig</span>
                    </Button>
                    <Link
                        href={create().url}
                        prefetch
                        className={buttonClass('primary')}
                    >
                        <Plus className="size-4" />
                        <span>Create server</span>
                    </Link>
                </div>
            </header>

            <Deferred
                data="servers"
                fallback={
                    <div className="h-56 animate-pulse rounded-xl bg-card ring-1 ring-border" />
                }
            >
                {servers === null ? (
                    <p className="text-sm text-muted-foreground">
                        Couldn't read your servers from the LaraKube CLI. Finish
                        Setup, or update the CLI.
                    </p>
                ) : servers?.length === 0 ? (
                    <EmptyState />
                ) : (
                    <>
                        {viewMode === 'table' ? (
                            /* Table View */
                            <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-border ring-inset">
                                <table className="w-full text-left text-sm">
                                    <thead>
                                        <tr className="text-xs text-muted-foreground">
                                            <th className="py-3 pr-4 pl-5 font-medium whitespace-nowrap">
                                                Name
                                            </th>
                                            <th className="px-4 py-3 font-medium whitespace-nowrap">
                                                Provider
                                            </th>
                                            <th className="px-4 py-3 font-medium">
                                                Domains
                                            </th>
                                            <th className="px-4 py-3 font-medium whitespace-nowrap">
                                                Status
                                            </th>
                                            <th className="px-4 py-3 font-medium whitespace-nowrap">
                                                Quick actions
                                            </th>
                                            <th className="w-10 py-3 pr-4 pl-2 font-medium"></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {servers?.map((server) => {
                                            const [label, tone] =
                                                statusBadge(server);

                                            return (
                                                <tr
                                                    key={server.name}
                                                    className="border-t border-border"
                                                >
                                                    <td className="py-3.5 pr-4 pl-5 font-medium whitespace-nowrap">
                                                        <Link
                                                            href={
                                                                show(
                                                                    server.name,
                                                                ).url
                                                            }
                                                            className="font-semibold hover:underline"
                                                        >
                                                            {server.name}
                                                        </Link>
                                                        <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                                                            {server.ip ? (
                                                                <Redactable
                                                                    value={
                                                                        server.ip
                                                                    }
                                                                    kind="ip"
                                                                />
                                                            ) : (
                                                                serverEndpointLabel(
                                                                    server,
                                                                )
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3.5 whitespace-nowrap text-muted-foreground">
                                                        <div className="flex items-center gap-1.5">
                                                            <ProviderLogo
                                                                provider={
                                                                    server.provider
                                                                }
                                                                size="xs"
                                                            />
                                                            <span>
                                                                {providerLabels[
                                                                    server
                                                                        .provider
                                                                ] ??
                                                                    server.provider}
                                                            </span>
                                                            {server.kind ===
                                                                'managed' && (
                                                                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary">
                                                                    Managed
                                                                </span>
                                                            )}
                                                            {server.kind ===
                                                                'discovered' && (
                                                                <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground">
                                                                    Discovered
                                                                </span>
                                                            )}
                                                            {server.kind ===
                                                                'vps' && (
                                                                <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground">
                                                                    VPS
                                                                </span>
                                                            )}
                                                            {server.isCurrent && (
                                                                <span className="rounded bg-success-soft px-1.5 py-0.5 text-xs font-semibold text-success">
                                                                    Active
                                                                </span>
                                                            )}
                                                        </div>
                                                        {server.region && (
                                                            <div className="mt-0.5 pl-[26px] font-mono text-xs text-muted-foreground">
                                                                {server.region}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="max-w-xs min-w-[160px] px-4 py-3.5">
                                                        {server.domains &&
                                                        server.domains.length >
                                                            0 ? (
                                                            <div className="flex flex-wrap items-center gap-1.5 py-0.5">
                                                                {server.domains.map(
                                                                    (d) => (
                                                                        <span
                                                                            key={
                                                                                d.domain
                                                                            }
                                                                            className="inline-flex items-center gap-1 rounded-md bg-muted/80 px-2 py-0.5 font-mono text-xs font-medium text-foreground ring-1 ring-border/50"
                                                                            title={`${d.domain}${d.dnsProvider ? ` (${d.dnsProvider})` : ''}`}
                                                                        >
                                                                            <Globe className="size-3 shrink-0 text-primary" />
                                                                            <span>
                                                                                {
                                                                                    d.domain
                                                                                }
                                                                            </span>
                                                                        </span>
                                                                    ),
                                                                )}
                                                            </div>
                                                        ) : (
                                                            <span className="text-sm text-muted-foreground">
                                                                —
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3.5 whitespace-nowrap">
                                                        <StatusPill tone={tone}>
                                                            {label}
                                                        </StatusPill>
                                                    </td>
                                                    <td className="px-4 py-3.5 whitespace-nowrap">
                                                        <ServerActions
                                                            server={server}
                                                            reachable={reachable(
                                                                server,
                                                            )}
                                                        />
                                                    </td>
                                                    <td className="py-3.5 pr-4 pl-2 text-right whitespace-nowrap">
                                                        <Link
                                                            href={
                                                                show(
                                                                    server.name,
                                                                ).url
                                                            }
                                                            className="inline-flex p-1 text-muted-foreground transition-colors hover:text-foreground"
                                                            aria-label={`Open ${server.name}`}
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
                        ) : (
                            /* Card Grid View */
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
                                {servers?.map((server) => {
                                    const [label, tone] = statusBadge(server);

                                    return (
                                        <div
                                            key={server.name}
                                            className="group flex flex-col justify-between rounded-xl bg-card p-4 ring-1 ring-border transition-all ring-inset hover:ring-border"
                                        >
                                            <Link
                                                href={show(server.name).url}
                                                className="block"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <span className="truncate text-sm font-semibold text-foreground group-hover:underline">
                                                            {server.name}
                                                        </span>
                                                        <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                                                            {server.ip ? (
                                                                <Redactable
                                                                    value={
                                                                        server.ip
                                                                    }
                                                                    kind="ip"
                                                                />
                                                            ) : (
                                                                serverEndpointLabel(
                                                                    server,
                                                                )
                                                            )}
                                                        </div>
                                                    </div>
                                                    <StatusPill tone={tone}>
                                                        {label}
                                                    </StatusPill>
                                                </div>
                                                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                                    <ProviderLogo
                                                        provider={
                                                            server.provider
                                                        }
                                                        size="xs"
                                                    />
                                                    <span>
                                                        {providerLabels[
                                                            server.provider
                                                        ] ?? server.provider}
                                                    </span>
                                                    {server.region && (
                                                        <span>
                                                            · {server.region}
                                                        </span>
                                                    )}
                                                    {server.kind ===
                                                        'managed' && (
                                                        <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary">
                                                            Managed
                                                        </span>
                                                    )}
                                                    {server.kind ===
                                                        'discovered' && (
                                                        <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground">
                                                            Discovered
                                                        </span>
                                                    )}
                                                    {server.kind === 'vps' && (
                                                        <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold text-muted-foreground">
                                                            VPS
                                                        </span>
                                                    )}
                                                    {server.isCurrent && (
                                                        <span className="rounded bg-success-soft px-1.5 py-0.5 text-xs font-semibold text-success">
                                                            Active
                                                        </span>
                                                    )}
                                                </div>
                                                {server.domains &&
                                                    server.domains.length >
                                                        0 && (
                                                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                                            {server.domains.map(
                                                                (d) => (
                                                                    <span
                                                                        key={
                                                                            d.domain
                                                                        }
                                                                        className="inline-flex items-center gap-1 rounded-md bg-muted/80 px-2 py-0.5 font-mono text-xs font-medium text-foreground ring-1 ring-border/50"
                                                                        title={`${d.domain}${d.dnsProvider ? ` (${d.dnsProvider})` : ''}`}
                                                                    >
                                                                        <Globe className="size-3 shrink-0 text-primary" />
                                                                        <span>
                                                                            {
                                                                                d.domain
                                                                            }
                                                                        </span>
                                                                    </span>
                                                                ),
                                                            )}
                                                        </div>
                                                    )}
                                            </Link>
                                            <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                                                <ServerActions
                                                    server={server}
                                                    reachable={reachable(
                                                        server,
                                                    )}
                                                />
                                                <Link
                                                    href={show(server.name).url}
                                                    className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                                    aria-label={`View ${server.name}`}
                                                >
                                                    <span>View</span>
                                                    <ChevronRight className="size-3.5" />
                                                </Link>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        {leftovers.length > 0 && (
                            <p className="mt-3 rounded-[10px] bg-warning-soft px-3.5 py-2.5 text-sm text-warning">
                                {leftovers
                                    .map((server) => server.name)
                                    .join(', ')}{' '}
                                stopped partway through. Destroy leftovers
                                deletes whatever the provider already created.
                                If that fails, Forget removes it from LaraKube
                                without touching the provider.
                            </p>
                        )}
                    </>
                )}
            </Deferred>

            {showImport && (
                <ImportKubeconfigModal onClose={() => setShowImport(false)} />
            )}
        </>
    );
}

function EmptyState() {
    return (
        <div className="rounded-xl bg-card px-8 py-14 text-center ring-1 ring-border ring-inset">
            <p className="text-lg font-semibold tracking-[-0.015em]">
                No servers yet
            </p>
            <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground">
                Create one to host Cluster Tools and your Laravel apps. It takes
                about 5 minutes.
            </p>
            <Link
                href={create().url}
                prefetch
                className={buttonClass('primary', 'md', 'mt-5')}
            >
                <Plus className="size-4" />
                <span>Create server</span>
            </Link>
        </div>
    );
}

function ImportKubeconfigModal({ onClose }: { onClose: () => void }) {
    const [tab, setTab] = useState<'file' | 'raw'>('file');
    const [filePath, setFilePath] = useState('');
    const [fileName, setFileName] = useState('');
    const [fileSize, setFileSize] = useState<number | null>(null);
    const [rawContent, setRawContent] = useState('');
    const [isDragging, setIsDragging] = useState(false);
    const [isPicking, setIsPicking] = useState(false);
    const [showManual, setShowManual] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    async function triggerNativePicker() {
        setIsPicking(true);
        try {
            const res = await fetch('/context/pick-file', {
                headers: { Accept: 'application/json' },
            });
            if (res.ok) {
                const data = (await res.json()) as { path: string | null };
                if (data.path) {
                    setFilePath(data.path);
                    setFileName(data.path.split('/').pop() || data.path);
                    setFileSize(null);
                    return;
                }
            }
        } catch {
            // Fallback to HTML input
        } finally {
            setIsPicking(false);
        }

        // If native dialog returned null or was unavailable, click file input as fallback
        fileInputRef.current?.click();
    }

    async function handleFile(file: File) {
        setFileName(file.name);
        setFileSize(file.size);

        // In Electron, File objects provide an absolute 'path'
        const electronPath = (file as unknown as { path?: string }).path;
        if (electronPath) {
            setFilePath(electronPath);
        }

        try {
            const text = await file.text();
            setRawContent(text);
        } catch {
            // ignore
        }
    }

    function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        if (file) {
            void handleFile(file);
        }
    }

    function handleDrop(e: React.DragEvent) {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) {
            void handleFile(file);
        }
    }

    function clearSelection() {
        setFilePath('');
        setFileName('');
        setFileSize(null);
        setRawContent('');
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    }

    const hasSelection = Boolean(filePath || fileName || rawContent);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg rounded-xl bg-card p-6 shadow-xl ring-1 ring-border">
                <div className="flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-foreground">
                        Import Kubernetes Context
                    </h3>
                    <div className="flex rounded-lg bg-muted p-0.5 text-xs">
                        <button
                            type="button"
                            onClick={() => setTab('file')}
                            className={`rounded-md px-2.5 py-1 font-medium transition ${
                                tab === 'file'
                                    ? 'bg-card text-foreground shadow-2xs'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Choose File
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab('raw')}
                            className={`rounded-md px-2.5 py-1 font-medium transition ${
                                tab === 'raw'
                                    ? 'bg-card text-foreground shadow-2xs'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Paste YAML
                        </button>
                    </div>
                </div>

                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    Imports and flattens a cluster kubeconfig into your local{' '}
                    <code className="font-mono text-foreground">
                        ~/.kube/config
                    </code>
                    , making it instantly manageable in LaraKube.
                </p>

                <Form
                    action="/context/import"
                    method="post"
                    className="mt-4 space-y-4"
                >
                    {({ processing, errors }) => (
                        <>
                            {/* Hidden file input for web or fallback file picking */}
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".yaml,.yml,.kubeconfig,.conf,.config,text/yaml,text/plain"
                                onChange={handleFileChange}
                                className="hidden"
                            />

                            {tab === 'raw' ? (
                                <label className="block">
                                    <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                        Kubeconfig YAML
                                    </span>
                                    <textarea
                                        name="content"
                                        value={rawContent}
                                        onChange={(e) =>
                                            setRawContent(e.target.value)
                                        }
                                        placeholder={`apiVersion: v1\nclusters:\n  - cluster:\n      server: https://...\n...`}
                                        rows={8}
                                        autoFocus
                                        required
                                        className="w-full rounded-lg border-0 bg-muted/50 p-3 font-mono text-xs ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                                    />
                                    {errors.content && (
                                        <span className="mt-1 block text-xs text-destructive">
                                            {errors.content}
                                        </span>
                                    )}
                                </label>
                            ) : (
                                <div className="space-y-3">
                                    <input
                                        type="hidden"
                                        name="file"
                                        value={filePath}
                                    />
                                    <input
                                        type="hidden"
                                        name="content"
                                        value={rawContent}
                                    />

                                    {hasSelection ? (
                                        <div className="flex items-center justify-between rounded-xl border border-border bg-muted/50 p-3.5 shadow-2xs">
                                            <div className="flex min-w-0 items-center gap-3">
                                                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
                                                    <CheckCircle2 className="size-5" />
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="truncate text-xs font-medium text-foreground">
                                                        {fileName ||
                                                            filePath
                                                                .split('/')
                                                                .pop()}
                                                    </p>
                                                    <p className="truncate font-mono text-xs text-muted-foreground">
                                                        {filePath ||
                                                            (fileSize
                                                                ? `${(fileSize / 1024).toFixed(1)} KB`
                                                                : 'Ready to import')}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-1.5">
                                                <Button
                                                    type="button"
                                                    variant="secondary"
                                                    size="sm"
                                                    onClick={
                                                        triggerNativePicker
                                                    }
                                                    disabled={isPicking}
                                                >
                                                    <FolderOpen className="size-3.5" />
                                                    <span>Change</span>
                                                </Button>
                                                <button
                                                    type="button"
                                                    onClick={clearSelection}
                                                    className="hover:text-danger rounded-lg p-1.5 text-muted-foreground transition"
                                                    title="Clear file"
                                                >
                                                    <X className="size-4" />
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div
                                            onClick={triggerNativePicker}
                                            onDragOver={(e) => {
                                                e.preventDefault();
                                                setIsDragging(true);
                                            }}
                                            onDragLeave={() =>
                                                setIsDragging(false)
                                            }
                                            onDrop={handleDrop}
                                            className={`group relative flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-all ${
                                                isDragging
                                                    ? 'border-primary bg-primary/5'
                                                    : 'border-border hover:border-primary/40 hover:bg-card/50'
                                            }`}
                                        >
                                            <div className="flex size-11 items-center justify-center rounded-xl bg-muted ring-1 ring-border transition-transform group-hover:scale-105">
                                                <UploadCloud className="size-5 text-primary" />
                                            </div>
                                            <p className="mt-2.5 text-xs font-semibold text-foreground">
                                                Choose a kubeconfig file or drag
                                                & drop here
                                            </p>
                                            <p className="mt-1 text-xs text-muted-foreground">
                                                Supports .yaml, .yml,
                                                .kubeconfig, or .conf
                                            </p>
                                            <div className="mt-3.5">
                                                <Button
                                                    type="button"
                                                    variant="secondary"
                                                    size="sm"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        void triggerNativePicker();
                                                    }}
                                                    disabled={isPicking}
                                                >
                                                    <FolderOpen className="size-3.5" />
                                                    <span>
                                                        {isPicking
                                                            ? 'Opening picker…'
                                                            : 'Browse Files…'}
                                                    </span>
                                                </Button>
                                            </div>
                                        </div>
                                    )}

                                    {/* Manual path entry disclosure */}
                                    <div className="pt-1">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setShowManual(!showManual)
                                            }
                                            className="text-xs font-medium text-muted-foreground transition hover:text-foreground"
                                        >
                                            {showManual
                                                ? '— Hide manual file path input'
                                                : '+ Or type / paste absolute path'}
                                        </button>
                                        {showManual && (
                                            <div className="mt-2">
                                                <input
                                                    type="text"
                                                    value={filePath}
                                                    onChange={(e) => {
                                                        setFilePath(
                                                            e.target.value,
                                                        );
                                                        setFileName(
                                                            e.target.value
                                                                .split('/')
                                                                .pop() || '',
                                                        );
                                                    }}
                                                    placeholder="/Users/name/.kube/custom-cluster.yaml"
                                                    className="w-full rounded-lg border-0 bg-muted/50 px-3 py-2 font-mono text-xs ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                                                />
                                            </div>
                                        )}
                                    </div>

                                    {errors.file && (
                                        <span className="mt-1 block text-xs text-destructive">
                                            {errors.file}
                                        </span>
                                    )}
                                </div>
                            )}

                            <div className="flex justify-end gap-2.5 pt-2">
                                <Button variant="secondary" onClick={onClose}>
                                    Cancel
                                </Button>
                                <Button
                                    type="submit"
                                    disabled={
                                        processing ||
                                        (tab === 'raw'
                                            ? rawContent.trim() === ''
                                            : !filePath.trim() &&
                                              !rawContent.trim())
                                    }
                                >
                                    {processing
                                        ? 'Importing…'
                                        : 'Import Context'}
                                </Button>
                            </div>
                        </>
                    )}
                </Form>
            </div>
        </div>
    );
}
