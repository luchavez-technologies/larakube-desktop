import { useState, useEffect, useCallback } from 'react';
import { Form, Link } from '@inertiajs/react';
import {
    X,
    ExternalLink,
    XCircle,
    Plus,
    Globe,
    Shield,
    Mail,
    Key,
    Server,
    ArrowRightLeft,
    ArrowRight,
} from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import StatusPill from '@/components/status-pill';
import type { Tone } from '@/components/status-pill';
import ToolLogo from '@/components/tool-logo';
import CopyButton from '@/components/copy-button';
import QrCodePopover from '@/components/qr-code-popover';
import HostPicker from '@/components/host-picker';
import { show as showApp } from '@/routes/servers/apps';
import { ExternalLinkButton } from '@/lib/open-external';
import { useRightDrawerOpen } from '@/lib/right-drawer-open';
import { cn } from '@/lib/utils';
import { rebind } from '@/routes/servers/tools';
import {
    toolName,
    toolTagline,
    toolCategories,
    categoryLabel,
} from '@/types/larakube';
import type {
    ClusterTool,
    Server as StackServer,
    ServerDomain,
    Wiring,
} from '@/types/larakube';

const WIRING_LABELS: Record<string, [string, Tone]> = {
    wired: ['Connected', 'ok'],
    unwired: ['Not connected', 'muted'],
    mesh: ['VPN only', 'ok'],
    public: ['Public', 'muted'],
    synced: ['Synced', 'ok'],
    unsynced: ['Not synced', 'muted'],
    OpenBao: ['Rotating', 'ok'],
};

function WiringPill({ value }: { value: Wiring }) {
    const [label, tone] = WIRING_LABELS[value] ?? [value, 'muted'];
    return <StatusPill tone={tone}>{label}</StatusPill>;
}

export type ManageToolDrawerProps = {
    server: StackServer;
    tool: ClusterTool;
    domains?: ServerDomain[] | null;
    serverIp?: string | null;
    onClose: () => void;
    onDeployAnother?: (tool: ClusterTool) => void;
};

export default function ManageToolDrawer({
    server,
    tool,
    domains,
    serverIp,
    onClose,
    onDeployAnother,
}: ManageToolDrawerProps) {
    useRightDrawerOpen(true);

    const [slidIn, setSlidIn] = useState(false);
    const [isRebinding, setIsRebinding] = useState(false);
    const [newHost, setNewHost] = useState('');
    const [wireSso, setWireSso] = useState(tool.sso === 'wired');

    useEffect(() => {
        const frame = requestAnimationFrame(() => setSlidIn(true));
        return () => cancelAnimationFrame(frame);
    }, []);

    const handleKeyDown = useCallback(
        (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        },
        [onClose],
    );

    useEffect(() => {
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [handleKeyDown]);

    const name = toolName(tool);
    const tagline = toolTagline(tool);
    const cats = toolCategories(tool);
    const url =
        tool.url?.split(' ')[0] ?? (tool.host ? `https://${tool.host}` : null);
    const canMulti = tool.multiInstance === true;

    const integrations = (
        [
            [
                'Single sign-on',
                'Sign in with your SSO account.',
                tool.sso,
                Shield,
            ],
            ['Email', 'Sends mail through your Mail server.', tool.mail, Mail],
            ['VPN', 'Reachable only over the team VPN.', tool.vpn, Globe],
            [
                'Secrets',
                'Database password kept in the secrets vault.',
                tool.sync,
                Key,
            ],
        ] as const
    ).filter(([, , value]) => value !== 'N/A' && value !== '—');

    return (
        <div
            className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={`Manage ${name}`}
                className={cn(
                    'flex h-full w-full max-w-[500px] flex-col overflow-hidden bg-card shadow-2xl transition-transform duration-300 ease-out',
                    slidIn ? 'translate-x-0' : 'translate-x-full',
                )}
                onClick={(event) => event.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-start justify-between border-b border-border/60 px-6 py-5">
                    <div className="flex min-w-0 items-start gap-3.5">
                        <ToolLogo tool={tool} size="lg" />
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <h2 className="truncate text-base font-semibold text-foreground">
                                    {name}
                                </h2>
                                <StatusPill
                                    tone={tool.installed ? 'ok' : 'muted'}
                                >
                                    {tool.installed
                                        ? 'Installed'
                                        : 'Not installed'}
                                </StatusPill>
                            </div>
                            {tagline && (
                                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                                    {tagline}
                                </p>
                            )}
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                    <Server className="size-2.5" />
                                    {server.name}
                                </span>
                                {cats.map((cat) => (
                                    <span
                                        key={cat}
                                        className="rounded-md bg-muted/80 px-1.5 py-0.5 text-xs font-medium text-muted-foreground capitalize ring-1 ring-border/40"
                                    >
                                        {categoryLabel(cat)}
                                    </span>
                                ))}
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
                        title="Close panel"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
                    {/* Primary Action Button */}
                    {tool.installed && url && (
                        <div className="flex items-center gap-2">
                            <ExternalLinkButton
                                url={url}
                                className={buttonClass(
                                    'dark',
                                    'md',
                                    'flex-1 justify-center gap-2',
                                )}
                            >
                                <ExternalLink className="size-4" />
                                <span>Open {name}</span>
                            </ExternalLinkButton>
                            <div className="shrink-0 rounded-xl bg-muted p-1 ring-1 ring-border/60">
                                <QrCodePopover
                                    url={url}
                                    title={name}
                                    description={`Scan to open ${name} on your phone`}
                                />
                            </div>
                        </div>
                    )}

                    {/* Access Card */}
                    <div className="rounded-xl bg-card p-4 ring-1 ring-border">
                        <div className="mb-3 flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                                Access
                            </span>
                            {tool.host && (
                                <span className="text-xs text-muted-foreground">
                                    Public Ingress
                                </span>
                            )}
                        </div>
                        <div className="space-y-3 text-xs">
                            {url ? (
                                isRebinding ? (
                                    <div className="space-y-3.5 rounded-xl border border-border bg-muted/60 p-3.5">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-1.5">
                                                <ArrowRightLeft className="size-3.5 text-foreground" />
                                                <span className="text-xs font-semibold text-foreground">
                                                    Change Host
                                                </span>
                                            </div>
                                            <StatusPill tone="ok">
                                                Zero Data Loss
                                            </StatusPill>
                                        </div>

                                        <p className="text-xs leading-relaxed text-muted-foreground">
                                            Re-points Ingress routing and TLS
                                            without recreating databases,
                                            persistent volumes, or deployments.
                                        </p>

                                        <div className="rounded-lg bg-card/80 p-2.5 ring-1 ring-border/50">
                                            <span className="block text-xs font-medium text-muted-foreground">
                                                Current Address
                                            </span>
                                            <span className="block truncate font-mono text-xs text-muted-foreground line-through select-all">
                                                {url}
                                            </span>
                                        </div>

                                        <Form
                                            action={rebind({
                                                server: server.name,
                                                tool: tool.tool,
                                            })}
                                            className="space-y-3.5"
                                        >
                                            {({ errors, processing }) => (
                                                <>
                                                    <input
                                                        type="hidden"
                                                        name="current_host"
                                                        value={tool.host ?? ''}
                                                    />
                                                    {tool.instance && (
                                                        <input
                                                            type="hidden"
                                                            name="instance"
                                                            value={
                                                                tool.instance
                                                            }
                                                        />
                                                    )}
                                                    <input
                                                        type="hidden"
                                                        name="wire_sso"
                                                        value={
                                                            wireSso ? '1' : '0'
                                                        }
                                                    />

                                                    <HostPicker
                                                        name="new_host"
                                                        value={newHost}
                                                        onChange={(
                                                            resolved,
                                                        ) => {
                                                            setNewHost(
                                                                resolved,
                                                            );
                                                        }}
                                                        domains={domains}
                                                        serverName={server.name}
                                                        serverIp={
                                                            serverIp ??
                                                            server.ip
                                                        }
                                                        defaultSubdomain={
                                                            tool.tool
                                                        }
                                                        disabled={processing}
                                                        label="New Host Address"
                                                        showBanners={false}
                                                    />

                                                    {errors.new_host && (
                                                        <p className="text-xs text-destructive">
                                                            {errors.new_host}
                                                        </p>
                                                    )}
                                                    {errors.current_host && (
                                                        <p className="text-xs text-destructive">
                                                            {
                                                                errors.current_host
                                                            }
                                                        </p>
                                                    )}

                                                    {tool.sso === 'wired' && (
                                                        <div className="rounded-xl border border-border/70 bg-muted/40 p-3">
                                                            <label className="flex cursor-pointer items-start gap-2.5">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={
                                                                        wireSso
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        setWireSso(
                                                                            e
                                                                                .target
                                                                                .checked,
                                                                        )
                                                                    }
                                                                    className="mt-0.5 size-4 rounded border-border text-foreground focus:ring-foreground"
                                                                />
                                                                <div className="space-y-0.5">
                                                                    <span className="block text-xs font-medium text-foreground">
                                                                        Automatically
                                                                        update
                                                                        Zitadel
                                                                        SSO
                                                                        callback
                                                                        URI
                                                                    </span>
                                                                    <span className="block text-xs leading-normal text-muted-foreground">
                                                                        Your
                                                                        Zitadel
                                                                        project,
                                                                        roles,
                                                                        and
                                                                        permissions
                                                                        are
                                                                        preserved
                                                                        under
                                                                        the same
                                                                        pinned
                                                                        instance.
                                                                    </span>
                                                                </div>
                                                            </label>
                                                        </div>
                                                    )}

                                                    <div className="flex items-center justify-end gap-2 pt-1">
                                                        <Button
                                                            type="button"
                                                            variant="secondary"
                                                            size="sm"
                                                            onClick={() => {
                                                                setIsRebinding(
                                                                    false,
                                                                );
                                                                setNewHost('');
                                                            }}
                                                            disabled={
                                                                processing
                                                            }
                                                        >
                                                            <X className="size-3.5" />
                                                            <span>Cancel</span>
                                                        </Button>
                                                        <Button
                                                            type="submit"
                                                            variant="dark"
                                                            size="sm"
                                                            disabled={
                                                                !newHost ||
                                                                newHost ===
                                                                    tool.host ||
                                                                processing
                                                            }
                                                        >
                                                            <ArrowRightLeft className="size-3.5" />
                                                            <span>
                                                                {processing
                                                                    ? 'Starting…'
                                                                    : 'Rebind Host'}
                                                            </span>
                                                        </Button>
                                                    </div>
                                                </>
                                            )}
                                        </Form>
                                    </div>
                                ) : (
                                    <>
                                        <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 p-2.5 ring-1 ring-border/50">
                                            <div className="min-w-0 flex-1">
                                                <span className="block text-xs font-medium text-muted-foreground">
                                                    Address
                                                </span>
                                                <span className="block truncate font-mono text-xs text-foreground select-all">
                                                    {url}
                                                </span>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-1">
                                                <CopyButton value={url} />
                                                <ExternalLinkButton
                                                    url={url}
                                                    className="rounded-md p-1.5 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
                                                    title="Open address"
                                                >
                                                    <ExternalLink className="size-3.5" />
                                                </ExternalLinkButton>
                                            </div>
                                        </div>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => {
                                                setIsRebinding(true);
                                                setNewHost('');
                                            }}
                                            className="w-full justify-center gap-1.5"
                                        >
                                            <ArrowRightLeft className="size-3.5" />
                                            <span>Change Host…</span>
                                        </Button>
                                    </>
                                )
                            ) : (
                                <div className="rounded-xl bg-muted/40 p-2.5 text-muted-foreground">
                                    <span className="font-medium text-foreground">
                                        Cluster Service
                                    </span>
                                    <p className="mt-0.5 text-xs">
                                        Runs internally without public ingress
                                        address.
                                    </p>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-3 pt-1">
                                <div className="rounded-xl bg-muted/50 p-2.5">
                                    <span className="block text-xs font-medium text-muted-foreground">
                                        Namespace
                                    </span>
                                    <span className="mt-0.5 block truncate font-mono text-xs text-foreground select-all">
                                        {tool.namespace}
                                    </span>
                                </div>
                                <div className="rounded-xl bg-muted/50 p-2.5">
                                    <span className="block text-xs font-medium text-muted-foreground">
                                        Installed
                                    </span>
                                    <span className="mt-0.5 block truncate text-xs text-foreground">
                                        {tool.installedAt
                                            ? new Date(
                                                  tool.installedAt,
                                              ).toLocaleDateString(undefined, {
                                                  month: 'short',
                                                  day: 'numeric',
                                                  year: 'numeric',
                                              })
                                            : 'Active'}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Integrations Card */}
                    {integrations.length > 0 && (
                        <div className="rounded-xl bg-card p-4 ring-1 ring-border">
                            <span className="mb-3 block text-xs font-medium text-muted-foreground">
                                Integrations
                            </span>
                            <div className="divide-y divide-border/60">
                                {integrations.map(
                                    ([title, detail, value, Icon]) => (
                                        <div
                                            key={title}
                                            className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <div className="flex size-7 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                                    <Icon className="size-3.5" />
                                                </div>
                                                <div>
                                                    <span className="block text-xs font-medium text-foreground">
                                                        {title}
                                                    </span>
                                                    <span className="block text-xs text-muted-foreground">
                                                        {detail}
                                                    </span>
                                                </div>
                                            </div>
                                            <WiringPill value={value} />
                                        </div>
                                    ),
                                )}
                            </div>
                        </div>
                    )}
                    {/* Deploy Another (Multi-instance) */}
                    {canMulti && onDeployAnother && (
                        <div className="rounded-xl border border-border bg-muted/50 p-4">
                            <div className="flex items-center justify-between gap-3">
                                <div>
                                    <h4 className="text-xs font-semibold text-foreground">
                                        Multi-Instance Tool
                                    </h4>
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        You can run multiple isolated instances
                                        of {name} on this server.
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                        onClose();
                                        onDeployAnother(tool);
                                    }}
                                >
                                    <Plus className="size-3.5" />
                                    <span>Deploy Another</span>
                                </Button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-3.5">
                    <Button variant="secondary" size="sm" onClick={onClose}>
                        <XCircle className="size-3.5" />
                        <span>Close</span>
                    </Button>
                    {tool.installed && (
                        <Link
                            href={
                                showApp(
                                    { server: server.name, tool: tool.tool },
                                    {
                                        query: tool.host
                                            ? { domain: tool.host }
                                            : {},
                                    },
                                ).url
                            }
                            className={buttonClass('primary', 'sm', 'gap-1.5')}
                            title={`Configuration, Secrets, logs and images for ${name}`}
                        >
                            <span>Open app page</span>
                            <ArrowRight className="size-3.5" />
                        </Link>
                    )}
                </div>
            </div>
        </div>
    );
}
