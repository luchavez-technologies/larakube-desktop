import { Deferred, Form, Head, Link, router, usePage } from '@inertiajs/react';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
    Activity,
    ArrowRight,
    ExternalLink,
    FolderGit2,
    Globe,
    HardDrive,
    Store,
    Plus,
    Maximize2,
    RotateCw,
    ShieldCheck,
    SquareTerminal,
    Trash2,
    UploadCloud,
    UserPlus,
    Users,
    Wrench,
    X,
    XCircle,
} from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import Card from '@/components/card';
import ConfirmModal from '@/components/confirm-modal';
import CopyButton from '@/components/copy-button';
import DnsTlsFields, {
    dnsProviderLabel,
    type DnsTlsProvider,
    type DnsTlsValues,
} from '@/components/dns-tls-fields';
import {
    DestroyServerDialog,
    RepairServerDialog,
    ResizeServerDialog,
    RestartServerDialog,
} from '@/components/server-dialogs';
import DiagnoseCard from '@/components/diagnose-card';
import LeftoversCard, {
    type LeftoversReport,
} from '@/components/leftovers-card';
import DomainStatusPills from '@/components/domain-status-pills';
import { ListRow, TwoLine } from '@/components/list-row';
import PageHeader from '@/components/page-header';
import ProviderLogo from '@/components/provider-logo';
import Redactable from '@/components/redactable';
import SelectMenu from '@/components/select-menu';
import StatusPill, { type Tone } from '@/components/status-pill';
import ToolLogo from '@/components/tool-logo';
import RadialGauge from '@/components/metrics/radial-gauge';
import { getServerStatusBadge } from '@/lib/servers';
import { ExternalLinkButton } from '@/lib/open-external';
import { sendJson } from '@/lib/http';
import { useRightDrawerOpen } from '@/lib/right-drawer-open';
import { cn } from '@/lib/utils';
import {
    create as projectsCreate,
    index as projectsIndex,
    show as showProject,
} from '@/routes/projects';
import { dns, index, terminal, tls } from '@/routes/servers';
import { index as toolsIndex } from '@/routes/servers/tools';
import PlexCommonsCard, { CheckingRow } from '@/components/plex-commons-card';
import { providerLabels, toolName, toolTagline } from '@/types/larakube';
import type {
    ClusterTool,
    ClusterUser,
    DiagnoseReport,
    NodeMetrics,
    PlexStatus,
    Project,
    Provider,
    Server,
} from '@/types/larakube';
import { useServerDataReload } from '@/lib/native-events';
import AutoRefreshToggle, {
    useAutoRefresh,
    useAutoRefreshSetting,
} from '@/components/auto-refresh-toggle';
import { formatMemoryBytes, type CapacityAssessment } from '@/lib/capacity';

type DnsGroup = {
    group: string;
    zones: string[];
    ready: boolean;
    provider?: string;
};
type TlsReport = {
    challenge: 'dns' | 'http' | 'local';
    provider?: string;
    zones?: string[];
    cannotRenew?: string[];
    unusedCertificates?: string[];
};
type Dialog =
    | 'destroy'
    | 'domain'
    | 'ssl'
    | 'grantAccess'
    | 'repair'
    | 'resize'
    | 'restart'
    | null;

const SERVER_TABS = [
    { key: 'overview', label: 'Overview' },
    { key: 'workloads', label: 'Projects & Apps' },
    { key: 'storage', label: 'Storage' },
    { key: 'settings', label: 'Settings' },
] as const;

type ServerTab = (typeof SERVER_TABS)[number]['key'];

export default function ShowServer({
    server,
    projects,
    lastVerifiedTools,
    tools: verifiedTools,
    dns: dnsGroups,
    tls: tlsReport,
    plex,
    clusterUsers,
    nodeMetrics,
    capacity,
    reachable,
    diagnosis,
    leftovers,
    providers,
    k9sInstalled,
    hasLocalTofuState = false,
    hasRemoteTofuState = false,
    r2StateConfigured = false,
    r2Bucket = null,
    r2DashboardUrl = null,
}: {
    server: Server;
    projects?: Project[];
    lastVerifiedTools?: ClusterTool[] | null;
    tools?: ClusterTool[] | null;
    dns?: DnsGroup[] | null;
    tls?: TlsReport | null;
    plex?: PlexStatus | null;
    clusterUsers?: ClusterUser[] | null;
    nodeMetrics?: NodeMetrics | null;
    capacity?: CapacityAssessment | null;
    /** The live kubectl reachability check — optimistically true until it loads, so a healthy cluster never flashes a warning. */
    reachable?: boolean;
    diagnosis?: DiagnoseReport | null;
    leftovers?: LeftoversReport | null;
    providers?: Provider[] | null;
    k9sInstalled: boolean;
    hasLocalTofuState?: boolean;
    hasRemoteTofuState?: boolean;
    r2StateConfigured?: boolean;
    r2Bucket?: string | null;
    r2DashboardUrl?: string | null;
}) {
    const [activeTab, setActiveTab] = useState<ServerTab>(() => {
        if (typeof window === 'undefined') return 'overview';
        const raw = new URLSearchParams(window.location.search).get('tab');
        return SERVER_TABS.some((t) => t.key === raw)
            ? (raw as ServerTab)
            : 'overview';
    });

    const handleSelectTab = (next: ServerTab) => {
        setActiveTab(next);
        if (typeof window !== 'undefined') {
            const urlObj = new URL(window.location.href);
            urlObj.searchParams.set('tab', next);
            window.history.replaceState({}, '', urlObj.toString());
        }
    };
    const { url, errors, hideProjects } = usePage<{
        hideProjects?: boolean;
    }>().props;
    const [openingTerminal, setOpeningTerminal] = useState<
        'kubectl' | 'ssh' | null
    >(null);

    const handleOpenTerminal = (type: 'kubectl' | 'ssh') => {
        setOpeningTerminal(type);
        router.post(
            terminal(server.name).url,
            { type },
            {
                preserveScroll: true,
                preserveState: true,
                only: ['errors'],
                onFinish: () => {
                    setOpeningTerminal(null);
                },
            },
        );
    };

    const [dialog, setDialog] = useState<Dialog>(() => {
        // "?step=domain|ssl" opens that dialog, e.g. from a finished create run; "?step=resize" comes
        // from Quick Launch's "won't fit" panel.
        const step = new URLSearchParams(
            typeof url === 'string' ? (url.split('?')[1] ?? '') : '',
        ).get('step');
        if (server.status !== 'ready') {
            return null;
        }
        if (step === 'domain' || step === 'ssl') {
            return step;
        }
        return step === 'resize' && server.kind === 'vps' ? 'resize' : null;
    });
    const [revokingUser, setRevokingUser] = useState<ClusterUser | null>(null);
    const ready = server.status === 'ready';
    const unreachable = ready && reachable === false;
    const [label, tone]: [string, Tone] = getServerStatusBadge(
        server,
        reachable,
    );

    const allTools = verifiedTools ?? lastVerifiedTools;
    const installedTools = allTools
        ? allTools.filter((t) => t.installed)
        : null;

    useServerDataReload(server.name, {
        tools: ['tools', 'lastVerifiedTools'],
        'external-dns': ['dns'],
        tls: ['tls'],
        plex: ['plex'],
        'cluster-users': ['clusterUsers'],
        capacity: ['capacity'],
    });

    const hasUnreadyDns = dnsGroups?.some((g) => !g.ready) ?? false;
    useEffect(() => {
        if (!hasUnreadyDns) return;

        const interval = setInterval(() => {
            router.reload({ only: ['dns'] });
        }, 4000);

        return () => clearInterval(interval);
    }, [hasUnreadyDns]);

    return (
        <>
            <Head title={server.name} />
            <Link
                href={index().url}
                preserveScroll
                className="mb-3 inline-block text-xs text-muted-foreground hover:text-foreground"
            >
                ← Servers
            </Link>
            <PageHeader
                title={server.name}
                badge={<StatusPill tone={tone}>{label}</StatusPill>}
                meta={[
                    <span
                        key="provider"
                        className="inline-flex items-center gap-1.5"
                    >
                        <ProviderLogo provider={server.provider} size="xs" />
                        <span>
                            {providerLabels[server.provider] ?? server.provider}
                        </span>
                    </span>,
                    server.account && (
                        <span
                            key="account"
                            className="inline-flex items-center gap-1.5"
                        >
                            <Users className="size-3 text-muted-foreground" />
                            <Redactable value={server.account} kind="account" />
                        </span>
                    ),
                    server.region && <span key="region">{server.region}</span>,
                    server.ip && (
                        <span key="ip">
                            <Redactable value={server.ip} kind="ip" />
                        </span>
                    ),
                    <span key="kind">
                        {server.kind === 'vps'
                            ? 'single-node k3s'
                            : server.kind === 'managed'
                              ? 'managed Kubernetes'
                              : server.kind}
                    </span>,
                ].filter(Boolean)}
            />

            {!ready && (
                <Card tone="warn" className="mb-4">
                    <p className="text-sm font-semibold text-warning">
                        This server never finished setting up
                    </p>
                    <p className="mt-1 text-sm leading-relaxed">
                        Anything the provider already created is tracked by
                        LaraKube. Destroy it to stop billing, then create the
                        server again.
                    </p>
                </Card>
            )}

            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-border">
                <div
                    role="tablist"
                    aria-label={`${server.name} sections`}
                    className="flex gap-1"
                >
                    {SERVER_TABS.map((item) => (
                        <button
                            key={item.key}
                            type="button"
                            role="tab"
                            aria-selected={activeTab === item.key}
                            onClick={() => handleSelectTab(item.key)}
                            className={cn(
                                '-mb-px cursor-pointer border-b-2 px-3 py-2.5 text-sm font-medium transition',
                                activeTab === item.key
                                    ? 'border-primary text-foreground'
                                    : 'border-transparent text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            </div>

            {(activeTab === 'overview' || activeTab === 'workloads') && (
                <div className="grid grid-cols-[minmax(0,1fr)_360px] gap-4.5">
                    {activeTab === 'overview' && (
                        <div className="flex flex-col gap-4.5">
                            {server.kind === 'vps' &&
                                (unreachable || ready) && (
                                    <Deferred
                                        data="diagnosis"
                                        fallback={
                                            <Card label="Diagnose">
                                                <CheckingRow title="Checking cluster health…" />
                                            </Card>
                                        }
                                    >
                                        <DiagnoseCard
                                            diagnosis={diagnosis}
                                            unreachable={unreachable}
                                            onRepair={() => setDialog('repair')}
                                            onResize={() => setDialog('resize')}
                                        />
                                    </Deferred>
                                )}

                            {ready && (
                                <Deferred
                                    data="nodeMetrics"
                                    fallback={
                                        <Card label="Cluster Hardware & Capacity">
                                            <CheckingRow title="Checking cluster hardware metrics…" />
                                        </Card>
                                    }
                                >
                                    <NodeMetricsCard
                                        metrics={nodeMetrics}
                                        capacity={capacity}
                                    />
                                </Deferred>
                            )}

                            <Card label="Domain & SSL">
                                <Deferred
                                    data="dns"
                                    fallback={
                                        <CheckingRow title="Connect a domain" />
                                    }
                                >
                                    <DomainRow
                                        server={server}
                                        groups={dnsGroups}
                                        disabled={!ready}
                                        onSetUp={() => setDialog('domain')}
                                    />
                                </Deferred>
                                <Deferred
                                    data="tls"
                                    fallback={
                                        <CheckingRow title="Automatic SSL certificates" />
                                    }
                                >
                                    <SslRow
                                        server={server}
                                        report={tlsReport}
                                        disabled={!ready}
                                        onEnable={() => setDialog('ssl')}
                                    />
                                </Deferred>
                            </Card>
                        </div>
                    )}

                    {activeTab === 'workloads' && (
                        <div className="col-span-full flex max-w-4xl flex-col gap-4.5">
                            {ready && (
                                <Deferred
                                    data="leftovers"
                                    fallback={
                                        <Card label="Leftovers">
                                            <CheckingRow title="Checking for leftovers…" />
                                        </Card>
                                    }
                                >
                                    <LeftoversCard
                                        serverName={server.name}
                                        report={leftovers}
                                    />
                                </Deferred>
                            )}
                            {!hideProjects && (
                                <Card
                                    label={`Hosted Projects${projects && projects.length > 0 ? ` · ${projects.length}` : ''}`}
                                    action={
                                        ready ? (
                                            <Link
                                                href={projectsIndex().url}
                                                className={buttonClass(
                                                    'ghost',
                                                    'sm',
                                                )}
                                            >
                                                View all
                                            </Link>
                                        ) : null
                                    }
                                >
                                    {!projects || projects.length === 0 ? (
                                        <div className="py-6 text-center">
                                            <FolderGit2 className="mx-auto mb-2 size-8 text-muted-foreground" />
                                            <p className="text-sm font-medium text-foreground">
                                                No projects hosted on this
                                                server yet
                                            </p>
                                            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                                                Deploy an app from your
                                                workspace or create a new one
                                                and link it to {server.name}.
                                            </p>
                                            {ready && (
                                                <div className="mt-4 flex items-center justify-center gap-2.5">
                                                    <Link
                                                        href={
                                                            projectsIndex().url
                                                        }
                                                        className={buttonClass(
                                                            'secondary',
                                                            'sm',
                                                        )}
                                                    >
                                                        <FolderGit2 className="size-3.5" />
                                                        <span>
                                                            Browse Projects
                                                        </span>
                                                    </Link>
                                                    <Link
                                                        href={
                                                            projectsCreate().url
                                                        }
                                                        className={buttonClass(
                                                            'primary',
                                                            'sm',
                                                        )}
                                                    >
                                                        <Plus className="size-3.5" />
                                                        <span>New Project</span>
                                                    </Link>
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="divide-y divide-border">
                                            {projects.map((project) => {
                                                const matchingEnvs =
                                                    Object.values(
                                                        project.environments ??
                                                            {},
                                                    ).filter(
                                                        (env) =>
                                                            (server.ip &&
                                                                env.serverIp ===
                                                                    server.ip) ||
                                                            (server.context &&
                                                                env.serverContext ===
                                                                    server.context),
                                                    );

                                                return (
                                                    <div
                                                        key={project.id}
                                                        className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-2">
                                                                <Link
                                                                    href={
                                                                        showProject(
                                                                            project.id,
                                                                        ).url
                                                                    }
                                                                    className="truncate text-sm font-semibold hover:underline"
                                                                >
                                                                    {
                                                                        project.name
                                                                    }
                                                                </Link>
                                                                <span className="rounded bg-muted/50 px-2 py-0.5 text-xs font-medium text-muted-foreground capitalize">
                                                                    {project.framework ??
                                                                        'laravel'}
                                                                </span>
                                                                {matchingEnvs.map(
                                                                    (env) => (
                                                                        <span
                                                                            key={
                                                                                env.name
                                                                            }
                                                                            className="rounded bg-muted/50 px-1.5 py-0.5 font-mono text-xs text-muted-foreground"
                                                                        >
                                                                            {
                                                                                env.name
                                                                            }
                                                                        </span>
                                                                    ),
                                                                )}
                                                            </div>
                                                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                                                {project.webHost ? (
                                                                    <>
                                                                        <span className="font-mono text-foreground">
                                                                            {
                                                                                project.webHost
                                                                            }
                                                                        </span>
                                                                        <DomainStatusPills
                                                                            host={
                                                                                project.webHost
                                                                            }
                                                                        />
                                                                    </>
                                                                ) : (
                                                                    <span>
                                                                        No web
                                                                        host
                                                                        configured
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <Link
                                                            href={
                                                                showProject(
                                                                    project.id,
                                                                ).url
                                                            }
                                                            className={buttonClass(
                                                                'secondary',
                                                                'sm',
                                                            )}
                                                        >
                                                            <span>Manage</span>
                                                            <ArrowRight className="size-3.5" />
                                                        </Link>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </Card>
                            )}

                            <Card
                                label={`Apps${installedTools && installedTools.length > 0 ? ` · ${installedTools.length}` : ''}`}
                                action={
                                    ready ? (
                                        <Link
                                            href={toolsIndex(server.name).url}
                                            className={buttonClass(
                                                'ghost',
                                                'sm',
                                            )}
                                        >
                                            <Store className="size-3.5" />
                                            <span>Browse apps</span>
                                        </Link>
                                    ) : null
                                }
                            >
                                {allTools == null || installedTools == null ? (
                                    <CheckingRow title="Checking cluster tools…" />
                                ) : installedTools.length === 0 ? (
                                    <div className="py-6 text-center">
                                        <Wrench className="mx-auto mb-2 size-8 text-muted-foreground" />
                                        <p className="text-sm font-medium text-foreground">
                                            No cluster tools installed yet
                                        </p>
                                        <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                                            Equip your server with Stalwart
                                            Mail, Authentik SSO, NetBird VPN,
                                            Vaultwarden, GlitchTip, and more in
                                            one click.
                                        </p>
                                        {ready && (
                                            <div className="mt-4 flex justify-center">
                                                <Link
                                                    href={
                                                        toolsIndex(server.name)
                                                            .url
                                                    }
                                                    className={buttonClass(
                                                        'primary',
                                                        'sm',
                                                    )}
                                                >
                                                    <Plus className="size-3.5" />
                                                    <span>
                                                        Browse tools catalog
                                                    </span>
                                                </Link>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="divide-y divide-border">
                                        {installedTools.map((tool) => {
                                            const url =
                                                tool.url?.split(' ')[0] ?? null;
                                            const name = toolName(tool);
                                            const tagline = toolTagline(tool);
                                            const href = toolsIndex(
                                                server.name,
                                                {
                                                    query: {
                                                        manage: tool.tool,
                                                        ...(tool.host
                                                            ? {
                                                                  domain: tool.host,
                                                              }
                                                            : {}),
                                                    },
                                                },
                                            ).url;

                                            return (
                                                <div
                                                    key={`${tool.tool}-${tool.host || 'default'}`}
                                                    className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                                                >
                                                    <div className="flex min-w-0 items-center gap-3">
                                                        <ToolLogo
                                                            tool={tool}
                                                            size="md"
                                                        />
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2">
                                                                <Link
                                                                    href={href}
                                                                    className="truncate text-sm font-semibold hover:underline"
                                                                >
                                                                    {name}
                                                                </Link>
                                                                {tagline && (
                                                                    <span className="max-w-[200px] truncate rounded bg-muted/50 px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                                                                        {
                                                                            tagline
                                                                        }
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="flex flex-wrap items-center gap-2 truncate text-xs text-muted-foreground">
                                                                {tool.host ? (
                                                                    <>
                                                                        <span className="font-mono text-foreground">
                                                                            {
                                                                                tool.host
                                                                            }
                                                                        </span>
                                                                        <DomainStatusPills
                                                                            host={
                                                                                tool.host
                                                                            }
                                                                        />
                                                                    </>
                                                                ) : (
                                                                    tool.label
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="flex shrink-0 items-center gap-2">
                                                        {url && (
                                                            <ExternalLinkButton
                                                                url={url}
                                                                className={buttonClass(
                                                                    'secondary',
                                                                    'sm',
                                                                )}
                                                            >
                                                                <span>
                                                                    Open
                                                                </span>
                                                                <ExternalLink className="size-3" />
                                                            </ExternalLinkButton>
                                                        )}
                                                        <Link
                                                            href={href}
                                                            className={buttonClass(
                                                                'ghost',
                                                                'sm',
                                                            )}
                                                        >
                                                            Details
                                                        </Link>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </Card>
                        </div>
                    )}

                    {activeTab === 'overview' && (
                        <div className="flex flex-col gap-4.5">
                            {ready && (
                                <Card label="Connection">
                                    {errors?.terminal && (
                                        <p className="border-b border-border px-4 py-2 text-xs text-destructive">
                                            {errors.terminal}
                                        </p>
                                    )}
                                    {server.context && (
                                        <ListRow
                                            stack
                                            action={
                                                <div className="flex items-center gap-1.5">
                                                    <CopyButton
                                                        value={server.context}
                                                    />
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        disabled={
                                                            !k9sInstalled ||
                                                            openingTerminal !==
                                                                null
                                                        }
                                                        title={
                                                            k9sInstalled
                                                                ? 'Open k9s for this context in a terminal'
                                                                : 'Install k9s from Setup to use this'
                                                        }
                                                        onClick={() =>
                                                            handleOpenTerminal(
                                                                'kubectl',
                                                            )
                                                        }
                                                    >
                                                        <SquareTerminal
                                                            className={cn(
                                                                'size-3.5',
                                                                openingTerminal ===
                                                                    'kubectl' &&
                                                                    'animate-spin',
                                                            )}
                                                        />
                                                        <span>
                                                            {openingTerminal ===
                                                            'kubectl'
                                                                ? 'Opening…'
                                                                : 'Open in Terminal'}
                                                        </span>
                                                    </Button>
                                                </div>
                                            }
                                        >
                                            <TwoLine
                                                title="kubectl context"
                                                detail={
                                                    <Redactable
                                                        value={server.context}
                                                        kind="account"
                                                    />
                                                }
                                                mono
                                                truncate={false}
                                            />
                                        </ListRow>
                                    )}
                                    {server.kind === 'vps' ? (
                                        <>
                                            <ListRow
                                                stack
                                                action={
                                                    <div className="flex items-center gap-1.5">
                                                        <CopyButton
                                                            value={`ssh ${server.name}`}
                                                        />
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            disabled={
                                                                openingTerminal !==
                                                                null
                                                            }
                                                            title="Open an SSH session in a terminal"
                                                            onClick={() =>
                                                                handleOpenTerminal(
                                                                    'ssh',
                                                                )
                                                            }
                                                        >
                                                            <SquareTerminal
                                                                className={cn(
                                                                    'size-3.5',
                                                                    openingTerminal ===
                                                                        'ssh' &&
                                                                        'animate-spin',
                                                                )}
                                                            />
                                                            <span>
                                                                {openingTerminal ===
                                                                'ssh'
                                                                    ? 'Opening…'
                                                                    : 'Open in Terminal'}
                                                            </span>
                                                        </Button>
                                                    </div>
                                                }
                                            >
                                                <TwoLine
                                                    title="SSH"
                                                    detail={`ssh ${server.name}`}
                                                    mono
                                                    truncate={false}
                                                />
                                            </ListRow>
                                            {Boolean(
                                                server.port &&
                                                server.port !== 22,
                                            ) && (
                                                <ListRow
                                                    action={
                                                        server.ip ? (
                                                            <CopyButton
                                                                value={`ssh -p ${server.port} larakube@${server.ip}`}
                                                            />
                                                        ) : undefined
                                                    }
                                                >
                                                    <TwoLine
                                                        title="SSH Port"
                                                        detail={
                                                            server.ip
                                                                ? `Port ${server.port} (direct: ssh -p ${server.port} larakube@${server.ip})`
                                                                : `Port ${server.port}`
                                                        }
                                                        mono
                                                    />
                                                </ListRow>
                                            )}
                                            <ListRow>
                                                <TwoLine
                                                    title="Login user"
                                                    detail="larakube (root login disabled)"
                                                    mono
                                                />
                                            </ListRow>
                                        </>
                                    ) : (
                                        <ListRow>
                                            <TwoLine
                                                title="Access mode"
                                                detail={
                                                    server.kind === 'managed'
                                                        ? 'Managed API (IAM / kubectl)'
                                                        : 'Kubernetes API (kubectl)'
                                                }
                                            />
                                        </ListRow>
                                    )}
                                </Card>
                            )}
                        </div>
                    )}
                </div>
            )}

            {activeTab === 'storage' && (
                <div className="flex max-w-4xl flex-col gap-4.5">
                    <Deferred
                        data="plex"
                        fallback={
                            <Card label="Plex Commons">
                                <CheckingRow title="Checking Plex Commons…" />
                            </Card>
                        }
                    >
                        <PlexCommonsCard
                            server={server}
                            plex={plex}
                            disabled={!ready}
                        />
                    </Deferred>
                </div>
            )}

            {activeTab === 'settings' && (
                <div className="grid grid-cols-[minmax(0,1fr)_360px] gap-4.5">
                    <div className="flex flex-col gap-4.5">
                        <Deferred
                            data="clusterUsers"
                            fallback={
                                <Card label="Team Access & RBAC">
                                    <CheckingRow title="Checking team access…" />
                                </Card>
                            }
                        >
                            <TeamAccessCard
                                users={clusterUsers}
                                disabled={!ready}
                                onGrant={() => setDialog('grantAccess')}
                                onRevoke={(user) => setRevokingUser(user)}
                            />
                        </Deferred>

                        {(hasLocalTofuState || hasRemoteTofuState) && (
                            <TofuR2StateCard
                                serverName={server.name}
                                hasLocalTofuState={hasLocalTofuState}
                                hasRemoteTofuState={hasRemoteTofuState}
                                r2StateConfigured={r2StateConfigured}
                                r2Bucket={r2Bucket}
                                r2DashboardUrl={r2DashboardUrl}
                            />
                        )}
                    </div>

                    <div className="flex flex-col gap-4.5">
                        {server.kind === 'vps' &&
                            ready && (
                                // Rare maintenance that takes everything on the server offline: here, each with
                                // its cost spelled out, rather than next to the title where it reads as routine.
                                <Card label="Operations">
                                    <div className="divide-y divide-border">
                                        <OperationRow
                                            title="Restart server"
                                            detail="Reboots the server. Every app and project on it is offline for 1–2 minutes, then comes back on its own."
                                            icon={
                                                <RotateCw className="size-3.5" />
                                            }
                                            action="Restart"
                                            onClick={() => setDialog('restart')}
                                        />
                                        <OperationRow
                                            title="Resize server"
                                            detail={`Changes CPU and RAM through ${providerLabels[server.provider] ?? server.provider}. The provider usually reboots the server to apply it, and your bill changes with the size.`}
                                            icon={
                                                <Maximize2 className="size-3.5" />
                                            }
                                            action="Resize"
                                            onClick={() => setDialog('resize')}
                                        />
                                    </div>
                                </Card>
                            )}
                        <Card label="Danger zone" tone="danger">
                            <p className="mt-1 mb-3 text-sm leading-relaxed text-muted-foreground">
                                {ready
                                    ? 'Destroying deletes the server, its firewall rules and everything on it. Billing stops.'
                                    : 'Removes whatever the unfinished setup created so you stop being billed.'}
                            </p>
                            <Button
                                variant="danger"
                                onClick={() => setDialog('destroy')}
                            >
                                <Trash2 className="size-4" />
                                <span>
                                    {ready
                                        ? 'Destroy server'
                                        : 'Destroy leftovers'}
                                </span>
                            </Button>
                        </Card>
                    </div>
                </div>
            )}

            {dialog === 'destroy' && (
                <DestroyServerDialog
                    server={server}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog === 'repair' && (
                <RepairServerDialog
                    server={server}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog === 'restart' && (
                <RestartServerDialog
                    server={server}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog === 'resize' && (
                <ResizeServerDialog
                    server={server}
                    providers={providers}
                    onClose={() => setDialog(null)}
                />
            )}
            {(dialog === 'domain' || dialog === 'ssl') && (
                <ConfigureDnsTlsDialog
                    server={server}
                    dnsGroups={dnsGroups}
                    tlsReport={tlsReport}
                    initialMode={dialog}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog === 'grantAccess' && (
                <GrantAccessDialog
                    server={server}
                    onClose={() => setDialog(null)}
                />
            )}
            {revokingUser && (
                <RevokeAccessDialog
                    server={server}
                    user={revokingUser}
                    onClose={() => setRevokingUser(null)}
                />
            )}
        </>
    );
}

function OperationRow({
    title,
    detail,
    icon,
    action,
    onClick,
}: {
    title: string;
    detail: string;
    icon: ReactNode;
    action: string;
    onClick: () => void;
}) {
    return (
        <div className="flex items-start justify-between gap-4 py-3 first:pt-1 last:pb-1">
            <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {detail}
                </p>
            </div>
            <Button
                variant="secondary"
                size="sm"
                onClick={onClick}
                className="shrink-0 text-warning ring-warning/40 hover:bg-warning-soft"
            >
                {icon}
                <span>{action}</span>
            </Button>
        </div>
    );
}

function NodeMetricsCard({
    metrics,
    capacity,
}: {
    metrics?: NodeMetrics | null;
    capacity?: CapacityAssessment | null;
}) {
    const [autoRefresh, setAutoRefresh] = useAutoRefreshSetting(
        'node-metrics',
        10,
    );
    // `kubectl top` only: cheap, cached server-side for 5s. The memory breakdown below comes from the
    // capacity check, which its own job refreshes every 5 minutes.
    const reloadMetrics = useCallback(
        () => router.reload({ only: ['nodeMetrics'] }),
        [],
    );
    useAutoRefresh(autoRefresh, reloadMetrics);

    if (!metrics) {
        return null;
    }

    if (!metrics.available) {
        return (
            <Card label="Cluster Hardware & Capacity">
                <div className="flex items-center gap-3 py-2 text-muted-foreground">
                    <Activity className="size-5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                        <p className="text-xs font-medium text-foreground">
                            Hardware telemetry warming up
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Metrics Server collects hardware utilization data
                            every 60 seconds. Telemetry will appear
                            automatically once ready.
                        </p>
                    </div>
                </div>
            </Card>
        );
    }

    return (
        <Card
            label="Cluster Hardware & Capacity"
            action={
                <div className="flex items-center gap-2.5">
                    <span className="text-xs text-muted-foreground">
                        Updated{' '}
                        {new Date(metrics.updatedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                        })}
                    </span>
                    <AutoRefreshToggle
                        value={autoRefresh}
                        onChange={setAutoRefresh}
                        title="Auto-refresh CPU and RAM"
                    />
                </div>
            }
        >
            <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="flex flex-col items-center justify-center p-2">
                    <RadialGauge
                        value={metrics.cpuPercent}
                        label="Node CPU"
                        subtext={
                            metrics.nodes.length > 1
                                ? `${metrics.nodes.length} nodes avg`
                                : (metrics.nodes[0]?.cpu ?? null)
                        }
                        size="md"
                        tone="auto"
                    />
                </div>

                <div className="flex flex-col items-center justify-center p-2">
                    <RadialGauge
                        value={metrics.memoryPercent}
                        label="Node RAM"
                        subtext={
                            metrics.nodes.length > 1
                                ? `${metrics.nodes.length} nodes avg`
                                : (metrics.nodes[0]?.memory ?? null)
                        }
                        size="md"
                        tone="auto"
                    />
                </div>

                <div className="flex flex-col items-center justify-center p-2 text-center">
                    <div className="flex size-[92px] flex-col items-center justify-center rounded-full border border-border bg-card/50">
                        <HardDrive className="size-6 text-primary" />
                        <span className="mt-1 font-mono text-xs font-semibold text-foreground">
                            {metrics.pvcCapacity ?? 'RWO'}
                        </span>
                    </div>
                    <p className="mt-2 text-xs font-medium text-foreground">
                        Persistent Storage
                    </p>
                    <p className="text-xs text-muted-foreground">
                        {metrics.pvcCount} attached{' '}
                        {metrics.pvcCount === 1 ? 'volume' : 'volumes'}
                    </p>
                </div>
            </div>

            {capacity && <MemoryBreakdownBar capacity={capacity} />}

            {metrics.nodes.length > 1 && (
                <div className="mt-3 divide-y divide-border rounded-lg border border-border bg-card/40 p-2.5">
                    <p className="mb-2 text-xs font-medium text-muted-foreground">
                        Per-Node Allocation
                    </p>
                    {metrics.nodes.map((node) => (
                        <div
                            key={node.name}
                            className="flex items-center justify-between py-1.5 text-xs"
                        >
                            <span className="max-w-[200px] truncate font-mono font-medium text-foreground">
                                {node.name}
                            </span>
                            <div className="flex items-center gap-4 font-mono text-xs text-muted-foreground">
                                <span>
                                    CPU:{' '}
                                    <strong className="text-foreground">
                                        {node.cpu}
                                    </strong>{' '}
                                    ({node.cpuPercent}%)
                                </span>
                                <span>
                                    RAM:{' '}
                                    <strong className="text-foreground">
                                        {node.memory}
                                    </strong>{' '}
                                    ({node.memoryPercent}%)
                                </span>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </Card>
    );
}

function MemoryBreakdownBar({ capacity }: { capacity: CapacityAssessment }) {
    const total = Math.max(1, capacity.node.allocatable_memory_bytes);
    const systemBytes = capacity.breakdown.system.memory_bytes;
    const platformBytes = capacity.breakdown.platform.memory_bytes;
    const appsBytes = capacity.breakdown.apps.reduce(
        (sum, app) => sum + app.memory_bytes,
        0,
    );
    const freeBytes = capacity.breakdown.free.memory_bytes;
    const reserveBytes = systemBytes + platformBytes;
    // Free is counted after the safety margin, so the margin is its own slice; without it the bar stops short.
    const marginBytes = Math.max(
        0,
        total - systemBytes - platformBytes - appsBytes - freeBytes,
    );
    const marginPercent = Math.round(capacity.node.margin_fraction * 100);

    const segments = [
        {
            key: 'system',
            label: 'System',
            bytes: systemBytes,
            color: 'bg-slate-500',
            title: `System (k3s + OS): ${formatMemoryBytes(systemBytes)}`,
        },
        {
            key: 'platform',
            label: 'Platform',
            bytes: platformBytes,
            color: 'bg-sky-500',
            title: `Platform (Traefik, DNS, Secrets, Plex): ${formatMemoryBytes(platformBytes)}`,
        },
        {
            key: 'apps',
            label: 'Apps',
            bytes: appsBytes,
            color: 'bg-violet-500',
            title:
                capacity.breakdown.apps.length > 0
                    ? capacity.breakdown.apps
                          .map(
                              (a) =>
                                  `${a.label}${a.paused ? ' (paused)' : ''}: ${formatMemoryBytes(a.memory_bytes)}`,
                          )
                          .join('\n')
                    : 'Apps: 0 MB',
        },
        {
            key: 'free',
            label: 'Free',
            bytes: freeBytes,
            color: 'bg-emerald-500/70',
            title: `Free (after ${marginPercent}% safety margin): ${formatMemoryBytes(freeBytes)}`,
        },
        ...(marginBytes > 0
            ? [
                  {
                      key: 'margin',
                      label: 'Margin',
                      bytes: marginBytes,
                      color: 'bg-amber-400/50',
                      title: `Safety margin (${marginPercent}%), kept free so nothing is placed on a full node: ${formatMemoryBytes(marginBytes)}`,
                  },
              ]
            : []),
    ];

    return (
        <div className="mt-3 rounded-lg border border-border bg-card/40 p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">
                    Memory Breakdown ({formatMemoryBytes(total)} allocatable)
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                    basis: {capacity.node.basis}
                </span>
            </div>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-card">
                {segments.map((seg) => {
                    const pct = Math.max(0, (seg.bytes / total) * 100);
                    if (pct <= 0) return null;

                    return (
                        <div
                            key={seg.key}
                            title={seg.title}
                            className={cn('h-full transition-all', seg.color)}
                            style={{ width: `${pct}%` }}
                        />
                    );
                })}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {segments.map((seg) => (
                    <span
                        key={seg.key}
                        title={seg.title}
                        className="inline-flex items-center gap-1.5"
                    >
                        <span
                            className={cn(
                                'inline-block size-2 rounded-full',
                                seg.color,
                            )}
                        />
                        <span>{seg.label}:</span>
                        <span className="font-medium text-foreground">
                            {formatMemoryBytes(seg.bytes)}
                        </span>
                    </span>
                ))}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
                k3s and the OS reserve ~{formatMemoryBytes(reserveBytes)} before
                any app runs
            </p>
        </div>
    );
}

function DomainRow({
    server,
    groups,
    disabled,
    onSetUp,
}: {
    server: Server;
    groups?: DnsGroup[] | null;
    disabled: boolean;
    onSetUp: () => void;
}) {
    const [disconnecting, setDisconnecting] = useState<string | null>(null);
    const [groupToDisconnect, setGroupToDisconnect] = useState<DnsGroup | null>(
        null,
    );

    const handleDisconnect = (group: DnsGroup) => {
        setGroupToDisconnect(group);
    };

    const confirmDisconnect = () => {
        if (!groupToDisconnect) return;
        const target = groupToDisconnect;
        setGroupToDisconnect(null);
        setDisconnecting(target.group);
        router.delete(`/servers/${server.name}/dns`, {
            data: { group: target.group },
            onFinish: () => setDisconnecting(null),
        });
    };

    if (!groups || groups.length === 0) {
        return (
            <ListRow
                action={
                    <>
                        {groups === null && (
                            <StatusPill tone="muted">Couldn't check</StatusPill>
                        )}
                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={disabled}
                            onClick={onSetUp}
                        >
                            <Plus className="size-3.5" />
                            <span>Set up</span>
                        </Button>
                    </>
                }
            >
                <TwoLine
                    title="Connect a domain"
                    detail="Create DNS records for your tools and apps automatically with Cloudflare, Route 53, or Google Cloud DNS."
                />
            </ListRow>
        );
    }

    const zoneCount = groups.reduce(
        (total, group) => total + group.zones.length,
        0,
    );
    const providerLabel = dnsProviderLabel(groups[0]?.provider);

    return (
        <div className="border-t border-border py-2.5 first-of-type:border-t-0">
            <div className="flex items-center justify-between gap-4">
                <TwoLine
                    title="Connect a domain"
                    detail={
                        groups.length === 1
                            ? `Managing ${zoneCount} ${zoneCount === 1 ? 'domain' : 'domains'} through ${providerLabel}.`
                            : `Managing ${zoneCount} domains through ${groups.length} accounts, each with its own ExternalDNS.`
                    }
                />
                <div className="flex shrink-0 items-center gap-2.5">
                    <StatusPill tone="ok">Connected</StatusPill>
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        onClick={onSetUp}
                    >
                        <Plus className="size-3.5" />
                        <span>Add domain</span>
                    </Button>
                </div>
            </div>
            <ul className="mt-2.5 space-y-1.5">
                {groups.map((group) => (
                    <li
                        key={group.group}
                        className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2"
                    >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-foreground">
                                {group.zones.join(', ')}
                            </span>
                            <span className="rounded bg-border/60 px-1.5 py-0.5 text-xs text-muted-foreground">
                                {dnsProviderLabel(group.provider)}
                            </span>
                            {group.group &&
                                group.group !==
                                    group.zones[0]?.replace(/\./g, '-') && (
                                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                                        group: {group.group}
                                    </span>
                                )}
                        </div>
                        <div className="flex items-center gap-2">
                            {!group.ready && (
                                <StatusPill
                                    tone="warn"
                                    title="ExternalDNS pod is starting up in the cluster"
                                >
                                    Starting up…
                                </StatusPill>
                            )}
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={
                                    disabled || disconnecting === group.group
                                }
                                onClick={() => handleDisconnect(group)}
                                title={`Disconnect ${group.group}`}
                                className="text-muted-foreground hover:text-red-500"
                            >
                                <Trash2 className="size-3.5" />
                                <span className="sr-only">
                                    Disconnect {group.group}
                                </span>
                            </Button>
                        </div>
                    </li>
                ))}
            </ul>
            <ConfirmModal
                isOpen={groupToDisconnect !== null}
                onClose={() => setGroupToDisconnect(null)}
                onConfirm={confirmDisconnect}
                title={`Disconnect "${groupToDisconnect?.group ?? ''}"?`}
                description={
                    <>
                        DNS reconciliation on <strong>{server.name}</strong>{' '}
                        will stop for:{' '}
                        <span className="font-mono text-foreground">
                            {groupToDisconnect?.zones.join(', ')}
                        </span>
                        .
                    </>
                }
                notice="Existing DNS records at your provider will not be deleted."
                confirmLabel="Disconnect Domain"
                tone="danger"
                icon={<Trash2 className="size-5" />}
                confirmIcon={<Trash2 className="size-3.5" />}
            />
        </div>
    );
}

function SslRow({
    server,
    report,
    disabled,
    onEnable,
}: {
    server: Server;
    report?: TlsReport | null;
    disabled: boolean;
    onEnable: () => void;
}) {
    const blocked = report?.cannotRenew ?? [];
    const unused = report?.unusedCertificates ?? [];
    const enabled = report?.challenge === 'dns';
    const providerLabel = dnsProviderLabel(report?.provider);
    const [pruning, setPruning] = useState(false);
    const [confirmPruneOpen, setConfirmPruneOpen] = useState(false);

    const handlePrune = () => {
        setConfirmPruneOpen(true);
    };

    const confirmPrune = () => {
        setConfirmPruneOpen(false);
        setPruning(true);
        router.post(
            `/servers/${server.name}/tls/prune`,
            {},
            {
                onFinish: () => setPruning(false),
            },
        );
    };

    return (
        <div className="border-t border-border py-2.5">
            <div className="flex items-center justify-between gap-4">
                <TwoLine
                    title="Automatic SSL certificates"
                    detail={
                        enabled
                            ? `Renewing through ${providerLabel} DNS for ${report?.zones?.join(', ') || 'all managed zones'}.`
                            : "Issue Let's Encrypt certificates through DNS-01 challenge (Cloudflare, Route 53, or Google Cloud DNS), even behind a proxy or for wildcard domains."
                    }
                />
                <div className="flex shrink-0 items-center gap-2.5">
                    {report === null && (
                        <StatusPill tone="muted">Couldn't check</StatusPill>
                    )}
                    {enabled ? (
                        <>
                            <StatusPill
                                tone={blocked.length > 0 ? 'warn' : 'ok'}
                            >
                                {blocked.length > 0
                                    ? 'Needs attention'
                                    : 'Enabled'}
                            </StatusPill>
                            <Button
                                variant="ghost"
                                size="sm"
                                disabled={disabled}
                                onClick={onEnable}
                            >
                                <RotateCw className="size-3.5" />
                                <span>Change</span>
                            </Button>
                        </>
                    ) : (
                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={disabled}
                            onClick={onEnable}
                        >
                            <ShieldCheck className="size-3.5" />
                            <span>Enable</span>
                        </Button>
                    )}
                </div>
            </div>
            {blocked.length > 0 && (
                <p className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
                    These can't renew because they're outside {providerLabel}'s
                    managed domains: {blocked.join(', ')}.
                </p>
            )}
            {unused.length > 0 && (
                <div className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                    <span>
                        Unused certificate{unused.length > 1 ? 's' : ''} in
                        Traefik:{' '}
                        <span className="font-mono text-foreground">
                            {unused.join(', ')}
                        </span>
                    </span>
                    <Button
                        variant="secondary"
                        size="sm"
                        disabled={disabled || pruning}
                        onClick={handlePrune}
                    >
                        <Trash2 className="size-3.5" />
                        <span>{pruning ? 'Pruning…' : 'Prune'}</span>
                    </Button>
                </div>
            )}
            <ConfirmModal
                isOpen={confirmPruneOpen}
                onClose={() => setConfirmPruneOpen(false)}
                onConfirm={confirmPrune}
                title={`Prune ${unused.length} unused certificate${unused.length === 1 ? '' : 's'}?`}
                description={
                    <>
                        Unused certificates to remove from Traefik on{' '}
                        <strong>{server.name}</strong>:{' '}
                        <span className="font-mono text-foreground">
                            {unused.join(', ')}
                        </span>
                    </>
                }
                notice="Traefik will restart briefly while the certificate store is updated."
                confirmLabel="Prune Certificates"
                tone="warn"
                icon={<Trash2 className="size-5" />}
                confirmIcon={<Trash2 className="size-3.5" />}
            />
        </div>
    );
}

function ConfigureDnsTlsDialog({
    server,
    dnsGroups,
    tlsReport,
    initialMode,
    onClose,
}: {
    server: Server;
    dnsGroups?: DnsGroup[] | null;
    tlsReport?: TlsReport | null;
    initialMode: 'domain' | 'ssl';
    onClose: () => void;
}) {
    const hasDnsGroups = Boolean(dnsGroups && dnsGroups.length > 0);
    const firstGroup = dnsGroups?.[0];
    const activeDnsProvider =
        (firstGroup?.provider as DnsTlsProvider) || undefined;
    const isTlsEnabled = tlsReport?.challenge === 'dns';

    // Lock to existing cluster DNS provider if ExternalDNS is already installed
    const defaultProvider: DnsTlsProvider =
        activeDnsProvider ||
        (server.provider === 'aws'
            ? 'route53'
            : server.provider === 'gcp'
              ? 'google'
              : 'cloudflare');

    const [slidIn, setSlidIn] = useState(false);

    useRightDrawerOpen(true);

    useEffect(() => {
        const frame = requestAnimationFrame(() => setSlidIn(true));
        return () => cancelAnimationFrame(frame);
    }, []);

    function handleClose() {
        setSlidIn(false);
        setTimeout(onClose, 250);
    }

    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === 'Escape') {
                handleClose();
            }
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const [mode, setMode] = useState<'domain' | 'ssl'>(initialMode);
    const [reuseStored, setReuseStored] = useState(
        hasDnsGroups && initialMode === 'ssl',
    );
    const [selectedGroup, setSelectedGroup] = useState(firstGroup?.group ?? '');
    const [cloudflareVerified, setCloudflareVerified] = useState<
        boolean | null
    >(null);

    const [values, setValues] = useState<DnsTlsValues>({
        dns_provider: defaultProvider,
        enable_dns: !hasDnsGroups || mode === 'domain',
        enable_tls: true,
        cloudflare_token: '',
        dns_aws_access_key_id: '',
        dns_aws_secret_access_key: '',
        dns_aws_region: server.region || 'us-east-1',
        dns_gcp_project_id: '',
        dns_gcp_credentials: '',
        group: '',
    });

    const handleFieldChange = <K extends keyof DnsTlsValues>(
        field: K,
        val: DnsTlsValues[K],
    ) => {
        setValues((prev) => ({ ...prev, [field]: val }));
    };

    // If reusing stored credentials, or if mode is SSL only (and not enabling DNS), submit to tls(server.name).
    // Otherwise, submit to dns(server.name), which will chain tls:init if values.enable_tls is true.
    const isSslOnly =
        (hasDnsGroups && mode === 'ssl') ||
        (!hasDnsGroups && !values.enable_dns && values.enable_tls);
    const formAction = isSslOnly ? tls(server.name) : dns(server.name);

    const isSubmittable = (() => {
        if (hasDnsGroups && mode === 'ssl' && reuseStored) {
            return true;
        }
        if (!hasDnsGroups && !values.enable_dns && !values.enable_tls) {
            return false;
        }
        const effectiveProvider =
            hasDnsGroups && activeDnsProvider
                ? activeDnsProvider
                : values.dns_provider;

        if (effectiveProvider === 'cloudflare') {
            if (isSslOnly && hasDnsGroups) return true;
            if (cloudflareVerified === false) return false;
            return values.cloudflare_token.trim() !== '';
        }
        if (effectiveProvider === 'route53') {
            return (
                values.dns_aws_access_key_id.trim() !== '' &&
                values.dns_aws_secret_access_key.trim() !== ''
            );
        }
        if (effectiveProvider === 'google') {
            return (
                values.dns_gcp_project_id.trim() !== '' &&
                values.dns_gcp_credentials.trim() !== ''
            );
        }
        return false;
    })();

    return (
        <div
            className={cn(
                'fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs transition-opacity duration-300',
                slidIn ? 'opacity-100' : 'pointer-events-none opacity-0',
            )}
            onClick={handleClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                className={cn(
                    'flex h-full w-full max-w-xl flex-col overflow-hidden bg-card shadow-2xl ring-1 ring-border transition-transform duration-300 ease-out md:max-w-2xl',
                    slidIn ? 'translate-x-0' : 'translate-x-full',
                )}
                onClick={(event) => event.stopPropagation()}
            >
                <Form
                    action={formAction}
                    className="flex min-h-0 flex-1 flex-col overflow-hidden"
                >
                    {({ errors, processing }) => (
                        <>
                            {/* Header */}
                            <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
                                <div className="flex items-center gap-3">
                                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                                        {mode === 'ssl' ||
                                        (!hasDnsGroups && values.enable_tls) ? (
                                            <ShieldCheck className="size-5" />
                                        ) : (
                                            <Globe className="size-5" />
                                        )}
                                    </div>
                                    <div>
                                        <h3 className="text-base font-semibold text-foreground">
                                            {!hasDnsGroups
                                                ? 'Configure Domain & SSL'
                                                : mode === 'ssl'
                                                  ? isTlsEnabled
                                                      ? 'Update SSL certificates'
                                                      : 'Automatic SSL certificates'
                                                  : 'Connect a domain'}
                                        </h3>
                                        <p className="text-xs text-muted-foreground">
                                            {server.name}
                                            {server.ip ? ` (${server.ip})` : ''}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleClose}
                                    className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                    aria-label="Close"
                                >
                                    <X className="size-4" />
                                </button>
                            </div>

                            {/* Mode Sub-Tabs (if DNS groups already configured) */}
                            {hasDnsGroups && (
                                <div className="flex shrink-0 border-b border-border px-6">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setMode('ssl');
                                            setReuseStored(true);
                                        }}
                                        className={cn(
                                            'border-b-2 px-3 py-2.5 text-xs font-medium transition',
                                            mode === 'ssl'
                                                ? 'border-primary text-primary'
                                                : 'border-transparent text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        SSL Certificates
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setMode('domain')}
                                        className={cn(
                                            'border-b-2 px-3 py-2.5 text-xs font-medium transition',
                                            mode === 'domain'
                                                ? 'border-primary text-primary'
                                                : 'border-transparent text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        Add Domain Group
                                    </button>
                                </div>
                            )}

                            {/* Scrollable Body */}
                            <div className="flex-1 [scrollbar-width:thin] space-y-4 overflow-y-auto p-6">
                                <p className="text-sm leading-relaxed text-muted-foreground">
                                    {!hasDnsGroups
                                        ? `LaraKube automates DNS records on ${server.name} and issues Let's Encrypt certificates using DNS-01 challenges against your authoritative DNS provider.`
                                        : mode === 'ssl'
                                          ? `Traefik on ${server.name} proves domain ownership through DNS-01 challenge instead of HTTP, so certificates keep renewing even for wildcard domains or proxied traffic.`
                                          : `LaraKube installs ExternalDNS on ${server.name}. From then on, every tool and app you install gets its DNS record created automatically.`}
                                </p>

                                {hasDnsGroups && mode === 'ssl' && (
                                    <div className="space-y-2 rounded-xl bg-muted/50 p-3.5">
                                        <span className="block text-xs font-medium text-muted-foreground">
                                            Credentials Source
                                        </span>
                                        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-foreground">
                                            <input
                                                type="radio"
                                                name="reuse_option"
                                                checked={reuseStored}
                                                onChange={() =>
                                                    setReuseStored(true)
                                                }
                                                className="mt-0.5 text-primary focus:ring-primary"
                                            />
                                            <div>
                                                <span className="font-medium">
                                                    Reuse stored credentials
                                                    from ExternalDNS
                                                </span>
                                                <p className="text-muted-foreground">
                                                    Uses the{' '}
                                                    {dnsProviderLabel(
                                                        activeDnsProvider,
                                                    )}{' '}
                                                    credentials already stored
                                                    on this cluster.
                                                </p>
                                            </div>
                                        </label>
                                        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-foreground">
                                            <input
                                                type="radio"
                                                name="reuse_option"
                                                checked={!reuseStored}
                                                onChange={() =>
                                                    setReuseStored(false)
                                                }
                                                className="mt-0.5 text-primary focus:ring-primary"
                                            />
                                            <div>
                                                <span className="font-medium">
                                                    Provide separate or updated
                                                    credentials
                                                </span>
                                                <p className="text-muted-foreground">
                                                    Provide fresh credentials
                                                    for{' '}
                                                    {dnsProviderLabel(
                                                        activeDnsProvider,
                                                    )}
                                                    .
                                                </p>
                                            </div>
                                        </label>
                                    </div>
                                )}

                                {hasDnsGroups &&
                                mode === 'ssl' &&
                                reuseStored ? (
                                    <>
                                        <input
                                            type="hidden"
                                            name="reuse_stored"
                                            value="1"
                                        />
                                        <input
                                            type="hidden"
                                            name="dns_provider"
                                            value={
                                                firstGroup?.provider ||
                                                'cloudflare'
                                            }
                                        />
                                        {dnsGroups && dnsGroups.length > 1 && (
                                            <div className="block">
                                                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                                    Select ExternalDNS Group
                                                </label>
                                                <SelectMenu
                                                    value={selectedGroup}
                                                    onChange={(val) =>
                                                        setSelectedGroup(val)
                                                    }
                                                    accent="servers"
                                                    options={dnsGroups.map(
                                                        (g) => ({
                                                            value: g.group,
                                                            label: `${g.group} (${g.zones.join(', ')})`,
                                                        }),
                                                    )}
                                                />
                                                <input
                                                    type="hidden"
                                                    name="group"
                                                    value={selectedGroup}
                                                />
                                            </div>
                                        )}
                                        {dnsGroups &&
                                            dnsGroups.length === 1 && (
                                                <input
                                                    type="hidden"
                                                    name="group"
                                                    value={
                                                        firstGroup?.group ?? ''
                                                    }
                                                />
                                            )}
                                    </>
                                ) : (
                                    <>
                                        <input
                                            type="hidden"
                                            name="reuse_stored"
                                            value="0"
                                        />
                                        <DnsTlsFields
                                            values={values}
                                            onChange={handleFieldChange}
                                            errors={errors}
                                            serverProvider={server.provider}
                                            serverRegion={server.region}
                                            lockedProvider={
                                                hasDnsGroups
                                                    ? activeDnsProvider
                                                    : undefined
                                            }
                                            showToggles={!hasDnsGroups}
                                            showGroupField={true}
                                            onCloudflareVerified={
                                                setCloudflareVerified
                                            }
                                        />
                                        {hasDnsGroups && mode === 'domain' && (
                                            <div className="rounded-lg bg-card/40 p-2.5 ring-1 ring-border/50">
                                                <input
                                                    type="hidden"
                                                    name="enable_tls"
                                                    value={
                                                        values.enable_tls
                                                            ? '1'
                                                            : '0'
                                                    }
                                                />
                                                <label className="flex cursor-pointer items-center gap-2 text-foreground">
                                                    <input
                                                        type="checkbox"
                                                        checked={
                                                            values.enable_tls
                                                        }
                                                        onChange={(e) =>
                                                            handleFieldChange(
                                                                'enable_tls',
                                                                e.target
                                                                    .checked,
                                                            )
                                                        }
                                                        className="rounded border-border text-primary focus:ring-primary"
                                                    />
                                                    <span className="text-xs">
                                                        Also update automatic
                                                        SSL certificates with
                                                        these credentials
                                                    </span>
                                                </label>
                                            </div>
                                        )}
                                    </>
                                )}

                                <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                                    Credentials travel securely over the run
                                    environment and are stored inside your
                                    cluster as Kubernetes secrets. They are
                                    never saved in this app.
                                </p>
                            </div>

                            {/* Footer */}
                            <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
                                <Button
                                    variant="secondary"
                                    onClick={handleClose}
                                >
                                    <X className="size-3.5" />
                                    <span>Cancel</span>
                                </Button>
                                <Button
                                    type="submit"
                                    disabled={processing || !isSubmittable}
                                >
                                    {mode === 'ssl' ||
                                    (!hasDnsGroups && values.enable_tls) ? (
                                        <ShieldCheck className="size-3.5" />
                                    ) : (
                                        <Globe className="size-3.5" />
                                    )}
                                    <span>
                                        {processing
                                            ? 'Starting…'
                                            : !hasDnsGroups
                                              ? values.enable_dns &&
                                                values.enable_tls
                                                  ? 'Configure DNS & SSL'
                                                  : values.enable_dns
                                                    ? 'Connect Domain'
                                                    : isTlsEnabled
                                                      ? 'Update SSL'
                                                      : 'Enable SSL'
                                              : mode === 'ssl'
                                                ? isTlsEnabled
                                                    ? 'Update SSL'
                                                    : 'Enable SSL'
                                                : 'Connect Domain'}
                                    </span>
                                </Button>
                            </div>
                        </>
                    )}
                </Form>
            </div>
        </div>
    );
}

function TeamAccessCard({
    users,
    disabled,
    onGrant,
    onRevoke,
}: {
    users?: ClusterUser[] | null;
    disabled?: boolean;
    onGrant: () => void;
    onRevoke: (user: ClusterUser) => void;
}) {
    if (users === undefined) {
        return (
            <Card label="Team Access & RBAC">
                <CheckingRow title="Checking team access…" />
            </Card>
        );
    }

    const userList = users ?? [];

    return (
        <Card
            label={`Team Access & RBAC${userList.length > 0 ? ` · ${userList.length}` : ''}`}
            action={
                <Button
                    variant="secondary"
                    size="sm"
                    disabled={disabled}
                    onClick={onGrant}
                    className="gap-1.5"
                >
                    <UserPlus className="size-3.5" />
                    <span>Grant Access</span>
                </Button>
            }
        >
            {userList.length === 0 ? (
                <div className="py-5 text-center">
                    <ShieldCheck className="mx-auto mb-2 size-7 text-muted-foreground" />
                    <p className="text-sm font-medium text-foreground">
                        No collaborators granted access yet
                    </p>
                    <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                        Generate scoped, secure kubeconfig files for your
                        teammates with edit, read, or admin permissions.
                    </p>
                    <div className="mt-3.5 flex justify-center">
                        <Button
                            variant="secondary"
                            size="sm"
                            disabled={disabled}
                            onClick={onGrant}
                            className="gap-1.5"
                        >
                            <UserPlus className="size-3.5" />
                            <span>Grant Teammate Access</span>
                        </Button>
                    </div>
                </div>
            ) : (
                <div className="divide-y divide-border">
                    {userList.map((user) => {
                        const hasDistinctPerson = Boolean(
                            user.person &&
                            user.person.trim() !== '' &&
                            user.person !== user.name,
                        );
                        const roleLabel = user.isCluster
                            ? user.role || 'cluster-admin'
                            : user.role || 'edit';

                        return (
                            <div
                                key={`${user.namespace}-${user.name}`}
                                className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
                            >
                                <div className="flex min-w-0 items-center gap-2.5">
                                    <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                                        <ShieldCheck className="size-4" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex min-w-0 items-center gap-1.5">
                                            <span className="truncate text-xs font-semibold text-foreground">
                                                {hasDistinctPerson
                                                    ? user.person
                                                    : user.name}
                                            </span>
                                            {hasDistinctPerson && (
                                                <span className="shrink-0 rounded bg-muted/50 px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                                                    @{user.name}
                                                </span>
                                            )}
                                            <span
                                                className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-xs font-medium whitespace-nowrap ${
                                                    user.isCluster
                                                        ? 'bg-primary/10 text-primary ring-1 ring-primary/20'
                                                        : 'bg-border/60 text-muted-foreground'
                                                }`}
                                            >
                                                {roleLabel}
                                            </span>
                                        </div>
                                        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                                            {user.isCluster
                                                ? 'Cluster-wide (all namespaces)'
                                                : `namespaces: ${user.scope || (user.namespaces && user.namespaces.length ? user.namespaces.join(', ') : 'all')}`}
                                        </p>
                                    </div>
                                </div>
                                <Button
                                    variant="danger"
                                    size="sm"
                                    onClick={() => onRevoke(user)}
                                    className="shrink-0 gap-1"
                                    title="Revoke access"
                                >
                                    <Trash2 className="size-3" />
                                    <span>Revoke</span>
                                </Button>
                            </div>
                        );
                    })}
                </div>
            )}
        </Card>
    );
}

function RevokeAccessDialog({
    server,
    user,
    onClose,
}: {
    server: Server;
    user: ClusterUser;
    onClose: () => void;
}) {
    const displayName =
        user.person && user.person !== user.name
            ? `${user.person} (${user.name})`
            : user.name;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6 backdrop-blur-xs"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                className="w-full max-w-[460px] rounded-xl bg-card p-7 shadow-2xl ring-1 ring-border"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                        <Trash2 className="size-5" />
                    </div>
                    <div>
                        <h2 className="text-lg font-semibold tracking-[-0.02em] text-foreground">
                            Revoke access for {user.name}?
                        </h2>
                        <p className="text-xs text-muted-foreground">
                            Off-board teammate from {server.name}
                        </p>
                    </div>
                </div>

                <p className="mt-3.5 text-xs leading-relaxed text-muted-foreground">
                    This deletes the ServiceAccount and RoleBindings for{' '}
                    <span className="font-semibold text-foreground">
                        {displayName}
                    </span>
                    , and invalidates their active kubeconfig credentials on{' '}
                    <span className="font-medium text-foreground">
                        {server.name}
                    </span>
                    . They will immediately lose access to cluster resources.
                </p>

                <div className="mt-4 rounded-xl border border-border bg-muted/60 p-3 text-xs">
                    <div className="flex items-center justify-between">
                        <span className="font-medium text-foreground">
                            {user.person || user.name}
                        </span>
                        <span
                            className={`rounded px-1.5 py-0.5 font-mono text-xs font-medium ${
                                user.isCluster
                                    ? 'bg-primary/10 text-primary ring-1 ring-primary/20'
                                    : 'bg-border/60 text-muted-foreground'
                            }`}
                        >
                            {user.isCluster
                                ? user.role || 'cluster-admin'
                                : user.role || 'edit'}
                        </span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                        {user.isCluster
                            ? 'Scope: Cluster-wide (all namespaces)'
                            : `Namespaces: ${user.scope || (user.namespaces && user.namespaces.length ? user.namespaces.join(', ') : 'all')}`}
                    </p>
                </div>

                <Form
                    action={`/servers/${server.name}/access/revoke`}
                    method="post"
                    className="mt-6 flex justify-end gap-2.5"
                >
                    {({ processing }) => (
                        <>
                            <input
                                type="hidden"
                                name="name"
                                value={user.name}
                            />
                            <Button
                                variant="secondary"
                                onClick={onClose}
                                disabled={processing}
                                className="gap-1.5"
                            >
                                <XCircle className="size-3.5" />
                                <span>Cancel</span>
                            </Button>
                            <Button
                                type="submit"
                                variant="dangerFill"
                                disabled={processing}
                                className="gap-1.5"
                            >
                                <Trash2 className="size-3.5" />
                                <span>
                                    {processing ? 'Revoking…' : 'Revoke access'}
                                </span>
                            </Button>
                        </>
                    )}
                </Form>
            </div>
        </div>
    );
}

function GrantAccessDialog({
    server,
    onClose,
}: {
    server: Server;
    onClose: () => void;
}) {
    const [name, setName] = useState('');
    const [role, setRole] = useState<'edit' | 'read' | 'admin'>('edit');
    const [scope, setScope] = useState('production');
    const [isCluster, setIsCluster] = useState(false);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-xl bg-card p-6 shadow-xl ring-1 ring-border">
                <h3 className="text-lg font-semibold text-foreground">
                    Grant Teammate Access
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Mints a scoped ServiceAccount, RoleBinding, and standalone
                    kubeconfig for a collaborator on{' '}
                    <span className="font-medium text-foreground">
                        {server.name}
                    </span>
                    .
                </p>

                <Form
                    action={`/servers/${server.name}/access/grant`}
                    method="post"
                    className="mt-5 space-y-4"
                >
                    {({ processing, errors }) => (
                        <>
                            <label className="block">
                                <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                    Teammate Identifier
                                </span>
                                <input
                                    name="name"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="e.g. alice, bob-dev"
                                    autoFocus
                                    required
                                    className="w-full rounded-lg border-0 px-3 py-2 font-mono text-sm ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                                />
                                {errors.name && (
                                    <span className="mt-1 block text-xs text-destructive">
                                        {errors.name}
                                    </span>
                                )}
                            </label>

                            <div>
                                <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                    Permission Role
                                </span>
                                <div className="grid grid-cols-3 gap-2">
                                    {[
                                        [
                                            'edit',
                                            'Edit',
                                            'Deploy, restart, scale',
                                        ],
                                        ['read', 'Read', 'Logs & status only'],
                                        ['admin', 'Admin', 'Namespace admin'],
                                    ].map(([r, title, desc]) => (
                                        <button
                                            key={r}
                                            type="button"
                                            onClick={() => setRole(r as any)}
                                            className={`rounded-lg p-2.5 text-left ring-1 transition ${
                                                role === r
                                                    ? 'bg-muted text-foreground ring-primary'
                                                    : 'bg-muted/50 text-muted-foreground ring-border hover:text-foreground'
                                            }`}
                                        >
                                            <input
                                                type="radio"
                                                name="role"
                                                value={r}
                                                checked={role === r}
                                                onChange={() =>
                                                    setRole(r as any)
                                                }
                                                className="sr-only"
                                            />
                                            <p className="text-xs font-semibold">
                                                {title}
                                            </p>
                                            <p className="mt-0.5 text-xs leading-tight opacity-80">
                                                {desc}
                                            </p>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="flex cursor-pointer items-center gap-2">
                                    <input
                                        type="checkbox"
                                        name="cluster"
                                        value="1"
                                        checked={isCluster}
                                        onChange={(e) =>
                                            setIsCluster(e.target.checked)
                                        }
                                        className="rounded border-border text-primary focus:ring-primary"
                                    />
                                    <span className="text-xs font-medium text-foreground">
                                        Cluster-wide access (all namespaces)
                                    </span>
                                </label>
                            </div>

                            {!isCluster && (
                                <label className="block">
                                    <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                        Scoped Namespaces (comma-separated)
                                    </span>
                                    <input
                                        name="scope"
                                        value={scope}
                                        onChange={(e) =>
                                            setScope(e.target.value)
                                        }
                                        placeholder="e.g. production, staging"
                                        className="w-full rounded-lg border-0 px-3 py-2 font-mono text-sm ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                                    />
                                </label>
                            )}

                            <div className="flex justify-end gap-2.5 pt-2">
                                <Button
                                    variant="secondary"
                                    onClick={onClose}
                                    className="gap-1.5"
                                >
                                    <XCircle className="size-3.5" />
                                    <span>Cancel</span>
                                </Button>
                                <Button
                                    type="submit"
                                    disabled={processing || name.trim() === ''}
                                    className="gap-1.5"
                                >
                                    <UserPlus className="size-3.5" />
                                    <span>
                                        {processing
                                            ? 'Minting…'
                                            : 'Mint & Grant Access'}
                                    </span>
                                </Button>
                            </div>
                        </>
                    )}
                </Form>
            </div>
        </div>
    );
}

function TofuR2StateCard({
    serverName,
    hasLocalTofuState,
    hasRemoteTofuState,
    r2StateConfigured,
    r2Bucket,
    r2DashboardUrl,
}: {
    serverName: string;
    hasLocalTofuState: boolean;
    hasRemoteTofuState: boolean;
    r2StateConfigured: boolean;
    r2Bucket: string | null;
    r2DashboardUrl: string | null;
}) {
    const [token, setToken] = useState('');
    const [connecting, setConnecting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleConnectAndMigrate = async () => {
        const trimmed = token.trim();
        if (!trimmed) {
            setError('Paste a Cloudflare API token first.');
            return;
        }

        setConnecting(true);
        setError(null);
        try {
            const res = await sendJson<{
                configured: boolean;
                reason?: string;
            }>('/cloudflare/configure-r2', 'POST', { token: trimmed });

            if (!res.ok || !res.data.configured) {
                setError(
                    res.data.reason ||
                        'Could not configure Cloudflare R2 remote state.',
                );
                return;
            }

            router.post(`/servers/${serverName}/migrate-state`);
        } catch {
            setError('Failed to connect Cloudflare R2.');
        } finally {
            setConnecting(false);
        }
    };

    return (
        <Card label="OpenTofu Remote State (Cloudflare R2)">
            {hasRemoteTofuState && !hasLocalTofuState ? (
                <div className="mt-1 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <StatusPill tone="ok">Connected · R2</StatusPill>
                            {r2Bucket && (
                                <span className="font-mono text-xs text-muted-foreground">
                                    {r2Bucket}
                                </span>
                            )}
                        </div>
                        {r2DashboardUrl && (
                            <ExternalLinkButton
                                url={r2DashboardUrl}
                                showIcon
                                className={buttonClass('secondary', 'sm')}
                            >
                                Open in Cloudflare R2
                            </ExternalLinkButton>
                        )}
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-1.5 ring-1 ring-border/60">
                        <code className="truncate font-mono text-xs text-muted-foreground">
                            tofu-state/{serverName}/terraform.tfstate
                        </code>
                        <CopyButton
                            value={`tofu-state/${serverName}/terraform.tfstate`}
                            label="Copy"
                        />
                    </div>
                </div>
            ) : (
                <>
                    <p className="mt-1 mb-3 text-sm leading-relaxed text-muted-foreground">
                        This cluster currently stores its encrypted OpenTofu
                        state locally on this machine. Migrate it to Cloudflare
                        R2 so you can recover or manage the server from another
                        computer.
                    </p>
                    {r2StateConfigured ? (
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() =>
                                router.post(
                                    `/servers/${serverName}/migrate-state`,
                                )
                            }
                        >
                            <UploadCloud className="size-4" />
                            <span>Migrate State to R2</span>
                        </Button>
                    ) : (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                                <span>
                                    Requires a Cloudflare token with{' '}
                                    <strong>
                                        Account → Workers R2 Storage → Edit
                                    </strong>
                                    .
                                </span>
                                <ExternalLinkButton
                                    url="https://dash.cloudflare.com/profile/api-tokens"
                                    showIcon
                                    className="inline-flex cursor-pointer items-center gap-1 font-medium text-primary hover:underline"
                                >
                                    Cloudflare API Tokens
                                </ExternalLinkButton>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <input
                                    type="password"
                                    value={token}
                                    onChange={(e) => {
                                        setToken(e.target.value);
                                        setError(null);
                                    }}
                                    placeholder="Paste Cloudflare API token"
                                    autoComplete="off"
                                    className="min-w-[240px] flex-1 rounded-lg border-0 bg-muted/50 px-3 py-2 font-mono text-xs ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                                />
                                <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={connecting || token.trim() === ''}
                                    onClick={() =>
                                        void handleConnectAndMigrate()
                                    }
                                >
                                    {connecting ? (
                                        <RotateCw className="size-4 animate-spin" />
                                    ) : (
                                        <UploadCloud className="size-4" />
                                    )}
                                    <span>
                                        {connecting
                                            ? 'Connecting R2…'
                                            : 'Connect R2 & Migrate State'}
                                    </span>
                                </Button>
                            </div>
                            {error && (
                                <p className="text-xs text-destructive">
                                    {error}
                                </p>
                            )}
                        </div>
                    )}
                </>
            )}
        </Card>
    );
}
