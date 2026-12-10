import { Form, Link } from '@inertiajs/react';
import { useState, useMemo } from 'react';
import {
    Code2,
    Database,
    HardDrive,
    KeyRound,
    RotateCw,
    Search,
    Trash2,
    X,
    Zap,
} from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import ToolLogo from '@/components/tool-logo';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import {
    evict as evictTenant,
    rotate as rotateTenant,
} from '@/routes/servers/plex/tenants';
import type {
    PlexCommonsServicesReport,
    PlexTenant,
    Server,
} from '@/types/larakube';

const ALL_ENGINES_VALUE = '__all__';

const ROTATION_LABEL: Record<string, { label: string; tone: string }> = {
    manual: {
        label: 'Manual (.env)',
        tone: 'text-muted-foreground',
    },
    unreachable: {
        label: 'Unreachable',
        tone: 'text-amber-500',
    },
    managed: {
        label: 'OpenBao-managed',
        tone: 'text-emerald-600 dark:text-emerald-400',
    },
};

function EvictConfirmDialog({
    server,
    tenant,
    onCancel,
}: {
    server: Server;
    tenant: PlexTenant;
    onCancel: () => void;
}) {
    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6 backdrop-blur-xs"
            onClick={onCancel}
        >
            <div
                role="dialog"
                aria-modal="true"
                className="w-full max-w-[440px] rounded-xl bg-card p-7 shadow-2xl ring-1 ring-border"
                onClick={(event) => event.stopPropagation()}
            >
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
                    Evict {tenant.name}?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    Frees its database, S3 bucket, and Valkey index on this
                    Commons. A safety backup is taken first. For the
                    orphaned-tenant case — if the project still exists, use{' '}
                    <code className="font-mono text-xs">plex:leave</code> from
                    it instead.
                </p>
                <div className="mt-6 flex justify-end gap-2.5">
                    <Button variant="secondary" onClick={onCancel}>
                        Cancel
                    </Button>
                    <Form
                        action={
                            evictTenant({
                                server: server.name,
                                tenant: tenant.name,
                            }).url
                        }
                        method="post"
                    >
                        <Button type="submit" variant="danger">
                            <Trash2 className="size-4" />
                            <span>Evict Tenant</span>
                        </Button>
                    </Form>
                </div>
            </div>
        </div>
    );
}

function TenantRow({
    server,
    tenant,
    onQuickConnect,
}: {
    server: Server;
    tenant: PlexTenant;
    onQuickConnect: (tenant: PlexTenant) => void;
}) {
    const [confirmingEvict, setConfirmingEvict] = useState(false);
    const rotation = tenant.rotation
        ? (ROTATION_LABEL[tenant.rotation.state] ?? {
              label: tenant.rotation.state,
              tone: 'text-muted-foreground',
          })
        : null;

    return (
        <div className="flex flex-wrap items-center gap-4 px-4 py-3 transition hover:bg-muted/40">
            <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-mono text-sm font-medium text-foreground">
                        {tenant.name}
                    </span>
                    {rotation && (
                        <Badge variant="outline" className={rotation.tone}>
                            {rotation.label}
                        </Badge>
                    )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {tenant.database && (
                        <span className="inline-flex items-center gap-1.5">
                            <Database className="size-3" />
                            <span className="font-mono text-foreground">
                                {tenant.database}
                            </span>
                            {tenant.databaseService && (
                                <span>({tenant.databaseService})</span>
                            )}
                        </span>
                    )}

                    {tenant.redisIndex !== null &&
                        tenant.redisIndex !== undefined && (
                            <span className="inline-flex items-center gap-1.5">
                                <Zap className="size-3" />
                                <span>
                                    Valkey DB{' '}
                                    <span className="font-mono text-foreground">
                                        {tenant.redisIndex}
                                    </span>
                                </span>
                            </span>
                        )}

                    {tenant.s3Bucket && (
                        <span className="inline-flex items-center gap-1.5">
                            <HardDrive className="size-3" />
                            <span>
                                S3{' '}
                                <span className="font-mono text-foreground">
                                    {tenant.s3Bucket}
                                </span>
                            </span>
                        </span>
                    )}
                </div>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1">
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onQuickConnect(tenant)}
                    className="text-muted-foreground hover:text-foreground"
                    title="View .env connection snippets"
                >
                    <Code2 className="size-3.5" />
                    <span>Connect</span>
                </Button>

                {tenant.database && (
                    <Link
                        href={
                            rotateTenant({
                                server: server.name,
                                tenant: tenant.name,
                            }).url
                        }
                        method="post"
                        as="button"
                        className={buttonClass(
                            'ghost',
                            'sm',
                            'text-muted-foreground hover:text-foreground',
                        )}
                        title="Rotate this tenant's database credential"
                    >
                        <RotateCw className="size-3.5" />
                        <span>Rotate</span>
                    </Link>
                )}

                <button
                    type="button"
                    onClick={() => setConfirmingEvict(true)}
                    className={buttonClass(
                        'ghost',
                        'sm',
                        'size-8 px-0 text-muted-foreground hover:text-destructive',
                    )}
                    title="Evict this tenant from the Commons"
                    aria-label="Evict this tenant from the Commons"
                >
                    <Trash2 className="size-3.5" />
                </button>
            </div>

            {confirmingEvict && (
                <EvictConfirmDialog
                    server={server}
                    tenant={tenant}
                    onCancel={() => setConfirmingEvict(false)}
                />
            )}
        </div>
    );
}

export default function PlexTenantHub({
    server,
    toolTenants,
    projectTenants,
    customTenants,
    services,
    activeEngineFilter,
    onSelectEngineFilter,
    onOpenProvisionModal,
    onQuickConnect,
}: {
    server: Server;
    toolTenants: PlexTenant[];
    projectTenants: PlexTenant[];
    customTenants: PlexTenant[];
    services?: PlexCommonsServicesReport | null;
    activeEngineFilter: string | null;
    onSelectEngineFilter: (driver: string | null) => void;
    onOpenProvisionModal: () => void;
    onQuickConnect: (tenant: PlexTenant) => void;
}) {
    const [search, setSearch] = useState('');
    const [scopeTab, setScopeTab] = useState<
        'all' | 'tools' | 'projects' | 'custom'
    >('all');

    // Group tool tenants by tool brand name
    const allTenants = useMemo(() => {
        return [...toolTenants, ...projectTenants, ...customTenants];
    }, [toolTenants, projectTenants, customTenants]);

    // Available engines from services report for filter chips
    const activeEngines = useMemo(() => {
        const options = services?.categories.flatMap((c) => c.options) ?? [];
        return options.filter((o) => o.enabled);
    }, [services]);

    // Filter tenants based on tab, engine filter, and search
    const filteredTenants = useMemo(() => {
        let list: PlexTenant[] = [];
        if (scopeTab === 'all') {
            list = allTenants;
        } else if (scopeTab === 'tools') {
            list = toolTenants;
        } else if (scopeTab === 'projects') {
            list = projectTenants;
        } else if (scopeTab === 'custom') {
            list = customTenants;
        }

        if (activeEngineFilter) {
            const filter = activeEngineFilter.toLowerCase();
            list = list.filter((t) => {
                if (
                    filter.includes('postgres') ||
                    filter.includes('mysql') ||
                    filter.includes('mariadb') ||
                    filter.includes('mongo')
                ) {
                    return (
                        Boolean(t.database) &&
                        (!t.databaseService ||
                            t.databaseService.toLowerCase() === filter)
                    );
                }
                if (filter.includes('redis')) {
                    return t.redisIndex !== null && t.redisIndex !== undefined;
                }
                if (
                    filter.includes('seaweed') ||
                    filter.includes('garage') ||
                    filter.includes('s3')
                ) {
                    return Boolean(t.s3Bucket);
                }
                return true;
            });
        }

        if (search.trim()) {
            const q = search.toLowerCase().trim();
            list = list.filter((t) => {
                return (
                    t.name.toLowerCase().includes(q) ||
                    (t.database && t.database.toLowerCase().includes(q)) ||
                    (t.s3Bucket && t.s3Bucket.toLowerCase().includes(q)) ||
                    (t.clusterTool?.name &&
                        t.clusterTool.name.toLowerCase().includes(q)) ||
                    (t.clusterTool?.tool &&
                        t.clusterTool.tool.toLowerCase().includes(q))
                );
            });
        }

        return list;
    }, [
        allTenants,
        toolTenants,
        projectTenants,
        customTenants,
        scopeTab,
        activeEngineFilter,
        search,
    ]);

    // Group filtered tool tenants by tool brand
    const toolGroups = useMemo(() => {
        const groups = new Map<
            string,
            { tool: PlexTenant['clusterTool']; tenants: PlexTenant[] }
        >();
        const filteredToolList = filteredTenants.filter((t) =>
            toolTenants.some((tt) => tt.name === t.name),
        );

        for (const tenant of filteredToolList) {
            const key = tenant.clusterTool?.tool ?? tenant.name;
            const group = groups.get(key);
            if (group) {
                group.tenants.push(tenant);
            } else {
                groups.set(key, {
                    tool: tenant.clusterTool,
                    tenants: [tenant],
                });
            }
        }
        return groups;
    }, [filteredTenants, toolTenants]);

    const nonToolFiltered = useMemo(() => {
        return filteredTenants.filter(
            (t) => !toolTenants.some((tt) => tt.name === t.name),
        );
    }, [filteredTenants, toolTenants]);

    return (
        <div>
            {/* Header: Title, Total Count, and Actions */}
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-lg font-semibold tracking-tight text-foreground">
                            Connected Tenants & Ecosystem
                        </h2>
                        <Badge variant="secondary">
                            {filteredTenants.length}
                            {filteredTenants.length !== allTenants.length &&
                                ` of ${allTenants.length}`}
                        </Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Applications, cluster tools, and custom pods sharing
                        this Commons infrastructure.
                    </p>
                </div>

                <Button
                    variant="secondary"
                    size="sm"
                    onClick={onOpenProvisionModal}
                    className="shrink-0"
                >
                    <KeyRound className="size-3.5" />
                    <span>Provision Custom Tenant</span>
                </Button>
            </div>

            {/* Toolbar: Live Search, Engine Filter, and Scope Filter */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                {/* Live Search */}
                <div className="relative w-full sm:w-80">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search by tenant name, tool, database, or bucket..."
                        className="pr-8 pl-9"
                    />
                    {search && (
                        <button
                            type="button"
                            onClick={() => setSearch('')}
                            className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        >
                            <X className="size-3.5" />
                        </button>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {/* Engine Filter */}
                    {activeEngines.length > 0 && (
                        <ToggleGroup
                            type="single"
                            variant="outline"
                            size="sm"
                            aria-label="Filter by engine"
                            value={activeEngineFilter ?? ALL_ENGINES_VALUE}
                            onValueChange={(value) =>
                                onSelectEngineFilter(
                                    value && value !== ALL_ENGINES_VALUE
                                        ? value
                                        : null,
                                )
                            }
                        >
                            <ToggleGroupItem value={ALL_ENGINES_VALUE}>
                                All Engines
                            </ToggleGroupItem>
                            {activeEngines.map((opt) => (
                                <ToggleGroupItem
                                    key={opt.driver}
                                    value={opt.driver}
                                >
                                    {opt.label}
                                </ToggleGroupItem>
                            ))}
                        </ToggleGroup>
                    )}

                    {/* Scope Filter */}
                    <ToggleGroup
                        type="single"
                        variant="outline"
                        size="sm"
                        aria-label="Filter by type"
                        value={scopeTab}
                        onValueChange={(value) => {
                            if (value) {
                                setScopeTab(value as typeof scopeTab);
                            }
                        }}
                    >
                        <ToggleGroupItem value="all">
                            All ({allTenants.length})
                        </ToggleGroupItem>
                        <ToggleGroupItem value="tools">
                            Cluster Tools ({toolTenants.length})
                        </ToggleGroupItem>
                        <ToggleGroupItem value="projects">
                            Project Apps ({projectTenants.length})
                        </ToggleGroupItem>
                        <ToggleGroupItem value="custom">
                            Custom ({customTenants.length})
                        </ToggleGroupItem>
                    </ToggleGroup>
                </div>
            </div>

            {/* Tenant Groups */}
            <div className="mt-5">
                {filteredTenants.length === 0 ? (
                    <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                        <p className="font-medium text-foreground">
                            No tenants match your filters
                        </p>
                        <p className="mt-1">
                            Try adjusting your search terms or clearing the
                            selected engine filter.
                        </p>
                        {(search ||
                            activeEngineFilter ||
                            scopeTab !== 'all') && (
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                    setSearch('');
                                    onSelectEngineFilter(null);
                                    setScopeTab('all');
                                }}
                                className="mt-4"
                            >
                                <RotateCw className="size-3.5" />
                                <span>Reset All Filters</span>
                            </Button>
                        )}
                    </div>
                ) : (
                    <div className="space-y-4">
                        {/* 1. Grouped Cluster Tools */}
                        {[...toolGroups.entries()].map(([key, group]) => (
                            <div
                                key={key}
                                className="overflow-hidden rounded-xl border bg-card"
                            >
                                <div className="flex items-center gap-3 px-4 py-3">
                                    <ToolLogo
                                        tool={
                                            group.tool ?? {
                                                tool: key,
                                            }
                                        }
                                        size="sm"
                                    />
                                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                        <span className="truncate font-medium text-foreground">
                                            {group.tool?.name ?? key}
                                        </span>
                                        {group.tool?.tagline && (
                                            <span className="text-sm text-muted-foreground">
                                                {group.tool.tagline}
                                            </span>
                                        )}
                                        <span className="text-xs text-muted-foreground">
                                            ({group.tenants.length}{' '}
                                            {group.tenants.length === 1
                                                ? 'tenant'
                                                : 'tenants'}
                                            )
                                        </span>
                                    </div>
                                </div>

                                <div className="divide-y border-t">
                                    {group.tenants.map((tenant) => (
                                        <TenantRow
                                            key={tenant.name}
                                            server={server}
                                            tenant={tenant}
                                            onQuickConnect={onQuickConnect}
                                        />
                                    ))}
                                </div>
                            </div>
                        ))}

                        {/* 2. Standalone Project & Custom Tenants */}
                        {nonToolFiltered.length > 0 && (
                            <div className="overflow-hidden rounded-xl border bg-card">
                                {toolGroups.size > 0 && (
                                    <div className="px-4 py-3">
                                        <h3 className="text-sm font-medium text-muted-foreground">
                                            Project & Custom Tenants (
                                            {nonToolFiltered.length})
                                        </h3>
                                    </div>
                                )}
                                <div
                                    className={cn(
                                        'divide-y',
                                        toolGroups.size > 0 && 'border-t',
                                    )}
                                >
                                    {nonToolFiltered.map((tenant) => (
                                        <TenantRow
                                            key={tenant.name}
                                            server={server}
                                            tenant={tenant}
                                            onQuickConnect={onQuickConnect}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
