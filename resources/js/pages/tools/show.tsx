import { Form, Head, Link, usePage } from '@inertiajs/react';
import { useState } from 'react';
import AppConfigurationPanel from '@/components/app-configuration-panel';
import AppLogsPanel from '@/components/app-logs-panel';
import Button, { buttonClass } from '@/components/button';
import BackingServicesCard from '@/components/backing-services-card';
import Card from '@/components/card';
import CopyButton from '@/components/copy-button';
import ImageRef, { PulledDigests } from '@/components/image-ref';
import { ListRow, TwoLine } from '@/components/list-row';
import PageHeader from '@/components/page-header';
import StatusPill from '@/components/status-pill';
import SupabaseFunctionsCard from '@/components/supabase-functions-card';
import SupabaseMcpCard from '@/components/supabase-mcp-card';
import type { Tone } from '@/components/status-pill';
import ToolLogo from '@/components/tool-logo';
import {
    ExternalLink,
    Plug,
    RotateCw,
    Trash2,
    Unlink,
    XCircle,
} from 'lucide-react';
import { useServerDataReload } from '@/lib/native-events';
import { ExternalLinkButton } from '@/lib/open-external';
import { cn } from '@/lib/utils';
import { destroy, index as toolsIndex } from '@/routes/servers/tools';
import {
    toolName,
    toolTagline,
    toolCategories,
    categoryLabel,
} from '@/types/larakube';
import type {
    BackingServices,
    ClusterTool,
    Server,
    Wiring,
} from '@/types/larakube';

const wiringLabels: Record<string, [string, Tone]> = {
    wired: ['Connected', 'ok'],
    unwired: ['Not connected', 'muted'],
    mesh: ['VPN only', 'ok'],
    public: ['Public', 'muted'],
    synced: ['Synced', 'ok'],
    unsynced: ['Not synced', 'muted'],
    OpenBao: ['Rotating', 'ok'],
};

function WiringPill({ value }: { value: Wiring }) {
    const [label, tone] = wiringLabels[value] ?? [value, 'muted'];
    return <StatusPill tone={tone}>{label}</StatusPill>;
}

/**
 * Connections whose wire command is safe to run again on a connected app: it
 * reuses the stored credentials and Zitadel app, and only rewrites the wiring.
 */
const REAPPLIABLE = ['sso', 'mail', 'meet'];

const TABS = [
    { key: 'overview', label: 'Overview' },
    { key: 'configuration', label: 'Configuration' },
    { key: 'logs', label: 'Logs' },
    { key: 'images', label: 'Images' },
    // Only for a tool the CLI sends developer panels for (Edge Functions, MCP).
    { key: 'developer', label: 'Developer' },
] as const;

/** The panels the Developer tab shows, when the CLI sends them for this tool. */
const DEVELOPER_PANELS = ['edge-functions', 'mcp'];

type Tab = (typeof TABS)[number]['key'];

/** The tab named in `?tab=`, so a reload or a shared link opens the same one. */
function initialTab(pageUrl: string): Tab {
    const requested = new URL(pageUrl, 'http://localhost').searchParams.get(
        'tab',
    );

    return TABS.some((tab) => tab.key === requested)
        ? (requested as Tab)
        : 'overview';
}

export default function ShowTool({
    server,
    tool,
    backing,
}: {
    server: Server;
    tool: ClusterTool;
    /** undefined while loading, null when the tool holds nothing on the Commons. */
    backing?: BackingServices | null;
}) {
    const { url: pageUrl } = usePage();
    const [removing, setRemoving] = useState(false);
    const hasDeveloperTab =
        tool.host !== null &&
        tool.host !== undefined &&
        DEVELOPER_PANELS.some((panel) => tool.panels?.includes(panel));
    const tabs = TABS.filter(
        (item) => item.key !== 'developer' || hasDeveloperTab,
    );
    const [tab, setTab] = useState<Tab>(() => {
        const requested = initialTab(pageUrl);

        return requested === 'developer' && !hasDeveloperTab
            ? 'overview'
            : requested;
    });

    useServerDataReload(server.name, { tools: ['tool'] });

    function selectTab(next: Tab) {
        setTab(next);
        const url = new URL(window.location.href);
        url.searchParams.set('tab', next);
        window.history.replaceState(window.history.state, '', url);
    }
    const name = toolName(tool);
    const tagline = toolTagline(tool);
    const cats = toolCategories(tool);
    const url = tool.url?.split(' ')[0] ?? null;
    const integrations = [
        {
            key: 'sso',
            title: 'Single sign-on',
            detail: 'Sign in with your Zitadel SSO account.',
            value: tool.sso,
            wired: tool.sso === 'wired',
        },
        {
            key: 'mail',
            title: 'Email',
            detail: 'Sends mail through your Stalwart mail server.',
            value: tool.mail,
            wired: tool.mail === 'wired',
        },
        {
            key: 'vpn',
            title: 'VPN',
            detail: 'Reachable only over the NetBird team VPN.',
            value: tool.vpn,
            wired: tool.vpn === 'mesh',
        },
        {
            key: 'rotation',
            title: 'Secrets Rotation',
            detail: 'Database credentials rotated in OpenBao.',
            value: tool.rotation ?? tool.sync,
            wired: ['wired', 'OpenBao', 'synced'].includes(
                tool.rotation ?? tool.sync,
            ),
        },
        {
            key: 'meet',
            title: 'LiveKit Meet',
            detail: 'Team video conferencing rooms.',
            value: tool.meet,
            wired: tool.meet === 'wired',
        },
    ].filter(
        (
            item,
        ): item is {
            key: string;
            title: string;
            detail: string;
            value: Wiring;
            wired: boolean;
        } =>
            item.value !== undefined &&
            item.value !== 'N/A' &&
            item.value !== '—',
    );

    return (
        <>
            <Head title={name} />
            <Link
                href={toolsIndex(server.name).url}
                preserveScroll
                className="mb-3 inline-block text-xs text-muted-foreground hover:text-foreground"
            >
                ← Apps on {server.name}
            </Link>
            <PageHeader
                title={
                    <span className="flex items-center gap-3">
                        <ToolLogo tool={tool} size="md" />
                        <span>{name}</span>
                    </span>
                }
                badge={
                    <StatusPill tone={tool.installed ? 'ok' : 'muted'}>
                        {tool.installed ? 'Installed' : 'Not installed'}
                    </StatusPill>
                }
                meta={[
                    tagline,
                    tool.host,
                    `on ${server.name}`,
                    ...cats.map((c) => categoryLabel(c)),
                ]
                    .filter(Boolean)
                    .map((part) => (
                        <span key={part}>{part}</span>
                    ))}
                actions={
                    tool.installed &&
                    url && (
                        <ExternalLinkButton
                            url={url}
                            className={buttonClass('dark', 'md', 'gap-1.5')}
                        >
                            <ExternalLink className="size-3.5" />
                            <span>Open {name}</span>
                        </ExternalLinkButton>
                    )
                }
            />

            {tool.installed && (
                <div
                    role="tablist"
                    aria-label={`${name} sections`}
                    className="mb-5 flex gap-1 border-b border-border"
                >
                    {tabs.map((item) => (
                        <button
                            key={item.key}
                            type="button"
                            role="tab"
                            aria-selected={tab === item.key}
                            onClick={() => selectTab(item.key)}
                            className={cn(
                                '-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm font-medium transition',
                                tab === item.key
                                    ? 'border-foreground text-foreground'
                                    : 'border-transparent text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            )}

            {tool.installed && tab === 'configuration' && (
                <AppConfigurationPanel server={server} tool={tool} />
            )}

            {tool.installed && tab === 'logs' && (
                <AppLogsPanel server={server} tool={tool} />
            )}

            {tool.installed && tab === 'developer' && tool.host && (
                <div className="space-y-5">
                    {tool.panels?.includes('edge-functions') && (
                        <SupabaseFunctionsCard
                            server={server.name}
                            host={tool.host}
                        />
                    )}
                    {tool.panels?.includes('mcp') && (
                        <SupabaseMcpCard
                            server={server.name}
                            host={tool.host}
                        />
                    )}
                </div>
            )}

            {tool.installed && tab === 'images' && (
                <Card
                    label={`Images (${tool.update?.containers?.length ?? 0})`}
                >
                    <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
                        Exactly what runs. Copy an image to look it up on its
                        registry; "Pulled" is the exact build the pods run.
                    </p>
                    <div className="space-y-3">
                        {(tool.update?.containers ?? []).map((container) => (
                            <div
                                key={`${container.component}/${container.container}`}
                                className="rounded-xl bg-muted/50 p-3"
                            >
                                <div className="mb-1 text-xs font-medium text-muted-foreground">
                                    {container.component}
                                    {container.container !==
                                        container.component &&
                                        ` / ${container.container}`}
                                    {container.primary && ' · main'}
                                </div>
                                <ImageRef container={container} />
                                <PulledDigests
                                    digests={container.digests ?? []}
                                />
                            </div>
                        ))}
                    </div>
                </Card>
            )}

            {!tool.installed || tab !== 'overview' ? null : (
                <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
                    <div className="space-y-5">
                        <Card label="Access">
                            {url && (
                                <ListRow action={<CopyButton value={url} />}>
                                    <TwoLine
                                        title="Address"
                                        detail={url}
                                        mono
                                    />
                                </ListRow>
                            )}
                            <ListRow>
                                <TwoLine
                                    title="Namespace"
                                    detail={tool.namespace}
                                    mono
                                />
                            </ListRow>
                            {tool.installedAt && (
                                <ListRow>
                                    <TwoLine
                                        title="Installed"
                                        detail={new Date(
                                            tool.installedAt,
                                        ).toLocaleString()}
                                    />
                                </ListRow>
                            )}
                        </Card>

                        {tool.components && tool.components.length > 1 && (
                            <Card
                                label={`Components & Workloads (${tool.components.length})`}
                            >
                                {tool.components.map((comp) => (
                                    <ListRow
                                        key={comp.key}
                                        action={
                                            <div className="flex items-center gap-2">
                                                <StatusPill
                                                    tone={
                                                        comp.role === 'primary'
                                                            ? 'ok'
                                                            : 'muted'
                                                    }
                                                >
                                                    {comp.role}
                                                </StatusPill>
                                                {comp.backup && (
                                                    <span className="rounded border border-primary/20 bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                                                        Backed up
                                                    </span>
                                                )}
                                            </div>
                                        }
                                    >
                                        <div className="py-0.5">
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-semibold text-foreground">
                                                    {comp.label}
                                                </span>
                                                <span className="font-mono text-xs text-muted-foreground">
                                                    {comp.deployment}
                                                </span>
                                            </div>
                                            {comp.description && (
                                                <p className="mt-0.5 text-xs text-muted-foreground">
                                                    {comp.description}
                                                </p>
                                            )}
                                        </div>
                                    </ListRow>
                                ))}
                            </Card>
                        )}
                        {backing !== null && (
                            <BackingServicesCard
                                label="Backing Services"
                                services={backing}
                                hasCommons
                                footer={
                                    <p className="rounded-xl border border-border bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
                                        {name} keeps its data on this
                                        server&apos;s shared Plex Commons
                                        instead of running its own copies, which
                                        saves CPU and memory. That is chosen
                                        when a tool is installed.
                                    </p>
                                }
                            />
                        )}
                    </div>

                    <div className="space-y-5">
                        {integrations.length > 0 && (
                            <Card label="Integrations">
                                {integrations.map((item) => (
                                    <ListRow
                                        key={item.key}
                                        action={
                                            <div className="flex items-center gap-2">
                                                <WiringPill
                                                    value={item.value}
                                                />
                                                {item.wired &&
                                                    REAPPLIABLE.includes(
                                                        item.key,
                                                    ) && (
                                                        <Form
                                                            action={`/servers/${server.name}/apps/${tool.tool}/wire`}
                                                            method="post"
                                                        >
                                                            <input
                                                                type="hidden"
                                                                name="capability"
                                                                value={item.key}
                                                            />
                                                            <input
                                                                type="hidden"
                                                                name="domain"
                                                                value={
                                                                    tool.host ??
                                                                    ''
                                                                }
                                                            />
                                                            <button
                                                                type="submit"
                                                                className={buttonClass(
                                                                    'ghost',
                                                                    'xs',
                                                                )}
                                                                title={`Re-apply ${item.title} with this CLI build. Keeps its credentials and settings.`}
                                                            >
                                                                <RotateCw className="size-3" />
                                                                <span>
                                                                    Re-apply
                                                                </span>
                                                            </button>
                                                        </Form>
                                                    )}
                                                {item.wired ? (
                                                    <Form
                                                        action={`/servers/${server.name}/apps/${tool.tool}/unwire`}
                                                        method="post"
                                                    >
                                                        <input
                                                            type="hidden"
                                                            name="capability"
                                                            value={item.key}
                                                        />
                                                        <input
                                                            type="hidden"
                                                            name="domain"
                                                            value={
                                                                tool.host ?? ''
                                                            }
                                                        />
                                                        <button
                                                            type="submit"
                                                            className={buttonClass(
                                                                'ghost',
                                                                'xs',
                                                            )}
                                                            title={`Disconnect ${item.title}`}
                                                        >
                                                            <Unlink className="size-3" />
                                                            <span>
                                                                Disconnect
                                                            </span>
                                                        </button>
                                                    </Form>
                                                ) : (
                                                    <Form
                                                        action={`/servers/${server.name}/apps/${tool.tool}/wire`}
                                                        method="post"
                                                    >
                                                        <input
                                                            type="hidden"
                                                            name="capability"
                                                            value={item.key}
                                                        />
                                                        <input
                                                            type="hidden"
                                                            name="domain"
                                                            value={
                                                                tool.host ?? ''
                                                            }
                                                        />
                                                        <button
                                                            type="submit"
                                                            className={buttonClass(
                                                                'secondary',
                                                                'xs',
                                                            )}
                                                            title={`Connect ${item.title}`}
                                                        >
                                                            <Plug className="size-3" />
                                                            <span>Connect</span>
                                                        </button>
                                                    </Form>
                                                )}
                                            </div>
                                        }
                                    >
                                        <TwoLine
                                            title={item.title}
                                            detail={item.detail}
                                        />
                                    </ListRow>
                                ))}
                            </Card>
                        )}
                        <Card label="Danger zone" tone="danger">
                            <p className="mt-1 mb-3 text-sm leading-relaxed text-muted-foreground">
                                Removes {name} and its data from {server.name}.
                                Anything signing in through it loses access.
                            </p>
                            <Button
                                variant="danger"
                                onClick={() => setRemoving(true)}
                            >
                                Remove {name}
                            </Button>
                        </Card>
                    </div>
                </div>
            )}

            {!tool.installed && (
                <Card>
                    <p className="py-2 text-sm text-muted-foreground">
                        {name} isn't installed on {server.name}. Install it from
                        the{' '}
                        <Link
                            href={toolsIndex(server.name).url}
                            className="text-foreground underline"
                        >
                            Apps list
                        </Link>
                        .
                    </p>
                </Card>
            )}

            {removing && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6"
                    onClick={() => setRemoving(false)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="w-full max-w-[460px] rounded-xl bg-card p-7 shadow-2xl"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <h2 className="text-xl font-semibold tracking-[-0.02em]">
                            Remove {name}?
                        </h2>
                        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                            This deletes {name} and its data from {server.name}.
                            It can't be undone.
                        </p>
                        <RemoveForm
                            server={server}
                            tool={tool}
                            onCancel={() => setRemoving(false)}
                        />
                    </div>
                </div>
            )}
        </>
    );
}

function RemoveForm({
    server,
    tool,
    onCancel,
}: {
    server: Server;
    tool: ClusterTool;
    onCancel: () => void;
}) {
    const [typed, setTyped] = useState('');
    const [purge, setPurge] = useState(false);

    return (
        <Form
            action={destroy({ server: server.name, tool: tool.tool })}
            className="mt-4"
            onSuccess={onCancel}
        >
            {({ errors, processing }) => (
                <>
                    {tool.host && (
                        <input type="hidden" name="domain" value={tool.host} />
                    )}
                    <label className="block">
                        <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                            Type {tool.tool} to confirm
                        </span>
                        <input
                            name="confirm"
                            value={typed}
                            onChange={(event) => setTyped(event.target.value)}
                            autoFocus
                            autoComplete="off"
                            spellCheck={false}
                            className="w-full rounded-lg border-0 px-3 py-2 font-mono text-sm ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                        />
                        {errors.confirm && (
                            <span className="mt-1 block text-xs text-destructive">
                                {errors.confirm}
                            </span>
                        )}
                    </label>
                    <label className="mt-4 flex items-start gap-2.5 rounded-lg bg-destructive/10 p-3">
                        <input
                            type="checkbox"
                            name="purge"
                            value="1"
                            checked={purge}
                            onChange={(event) => setPurge(event.target.checked)}
                            className="mt-0.5 accent-primary"
                        />
                        <span className="text-xs leading-relaxed text-foreground">
                            <span className="font-medium">
                                Also destroy its data
                            </span>{' '}
                            — database and uploaded files are permanently
                            deleted, not just the tool itself. This cannot be
                            undone.
                        </span>
                    </label>
                    <div className="mt-5 flex justify-end gap-2.5">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={onCancel}
                        >
                            <XCircle className="size-3.5" />
                            <span>Cancel</span>
                        </Button>
                        <Button
                            type="submit"
                            variant="dangerFill"
                            disabled={typed !== tool.tool || processing}
                        >
                            <Trash2 className="size-3.5" />
                            <span>
                                {processing
                                    ? 'Starting…'
                                    : purge
                                      ? `Remove ${toolName(tool)} & Purge Data`
                                      : `Remove ${toolName(tool)}`}
                            </span>
                        </Button>
                    </div>
                </>
            )}
        </Form>
    );
}
