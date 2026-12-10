import { Form, Head, Link, router, usePage, usePoll } from '@inertiajs/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
    RotateCw,
    ExternalLink,
    Search,
    ArrowDownToLine,
    ArrowUpCircle,
    ChevronLeft,
    ChevronRight,
    Plus,
    ArrowRight,
    Settings2,
    Sparkles,
    XCircle,
    Download,
    Pause,
    Play,
    Clock,
    CheckCircle2,
} from 'lucide-react';
import PageHeader from '@/components/page-header';
import Button, { buttonClass } from '@/components/button';
import StatusPill from '@/components/status-pill';
import {
    ToolLaunchProgress,
    useToolLaunch,
    type LaunchedRun,
    type LaunchedTool,
} from '@/components/tool-launch-progress';
import ExperimentalBadge from '@/components/experimental-badge';
import FrameworkFields, { defaultAnswers } from '@/components/framework-fields';
import CustomEnvFields, {
    excludeCustomEnvFields,
} from '@/components/custom-env-fields';
import HostPicker from '@/components/host-picker';
import DomainStatusPills from '@/components/domain-status-pills';
import { ExternalLinkButton } from '@/lib/open-external';
import ImageRef from '@/components/image-ref';
import QrCodePopover from '@/components/qr-code-popover';
import ToolLogo from '@/components/tool-logo';
import CommonsCapabilityPills from '@/components/commons-capability-pills';
import ViewToggle, { type ViewMode } from '@/components/view-toggle';
import ManageToolDrawer from '@/components/manage-tool-drawer';
import { useRightDrawerOpen } from '@/lib/right-drawer-open';
import { cn } from '@/lib/utils';
import { open } from '@/routes';
import { show as showRun } from '@/routes/runs';
import { show as showServer } from '@/routes/servers';
import {
    index as toolsIndex,
    refresh,
    show as showTool,
    store,
    pause as pauseTool,
    resume as resumeTool,
    update as updateTool,
    updateAll as updateAllTools,
} from '@/routes/servers/tools';
import { isLocalServer as isLocalServerCheck } from '@/lib/servers';
import {
    estimateToolFit,
    formatMemoryBytes,
    type CapacityAssessment,
} from '@/lib/capacity';
import { useServerDataReload } from '@/lib/native-events';
import {
    describeTool,
    toolName,
    toolTagline,
    toolCategories,
    categoryLabel,
    toolStack,
} from '@/types/larakube';
import type {
    ClusterTool,
    NewAppAnswers,
    Server,
    ServerDomain,
    Untested,
} from '@/types/larakube';

type PaginatedCatalog = {
    data: ClusterTool[];
    meta: {
        current_page: number;
        last_page: number;
        per_page: number;
        total: number;
    };
};

type CatalogFacets = {
    all: number;
    official: number;
    community: number;
    categories: Record<string, number>;
};

type Props = {
    server: Server;
    servers: Server[];
    registered?: ClusterTool[] | null;
    lastVerified: ClusterTool[] | null;
    checkedAt: string | null;
    tools?: ClusterTool[] | null;
    catalog?: PaginatedCatalog | null;
    facets?: CatalogFacets | null;
    filters?: {
        q?: string;
        category?: string;
        source?: string;
        scope?: string;
        page?: number;
        per_page?: number;
    };
    toolsSyncing: boolean;
    installing: Record<string, number>;
    /** What's happening to installed apps right now (see ClusterToolController::toolActivity()). */
    toolActivity?: ToolActivity;
    domains?: ServerDomain[] | null;
    activeCommonsServices?: string[] | null;
};

type Filter = 'all' | 'installed' | 'available' | 'updates';

type ActivityState =
    | 'queued'
    | 'updating'
    | 'updated'
    | 'failed'
    | 'removing'
    | 'pausing'
    | 'resuming';

type ToolActivity = {
    /** The running Update all's run id, if any. */
    all: number | null;
    /** By host, or `tool:<slug>` for a single-instance tool. */
    apps: Record<string, Exclude<ActivityState, 'queued'>>;
};

/**
 * Whether Update / Update all would act on this app. A paused app is left out:
 * updating it would start it again, so it waits until it's resumed.
 */
function needsUpdate(tool: ClusterTool): boolean {
    return (
        !(tool.paused ?? false) &&
        (tool.update?.status === 'outdated' ||
            tool.update?.status === 'unstamped')
    );
}

function matches(
    tool: ClusterTool,
    query: string,
    categoryFilter: string,
): boolean {
    const cats = toolCategories(tool);
    if (categoryFilter !== 'all') {
        if (!cats.includes(categoryFilter)) {
            return false;
        }
    }

    const needle = query.trim().toLowerCase();

    return (
        needle === '' ||
        `${toolName(tool)} ${toolTagline(tool)} ${tool.label} ${tool.host ?? ''} ${cats.join(' ')}`
            .toLowerCase()
            .includes(needle)
    );
}

/** The base domain most installed tools already share, e.g. sso.example.com → example.com. */
function suggestedDomain(tools: ClusterTool[]): string {
    const counts = new Map<string, number>();
    for (const tool of tools) {
        const host = tool.installed ? tool.host : null;
        if (!host || host.split('.').length < 3) continue;
        const base = host.split('.').slice(1).join('.');
        counts.set(base, (counts.get(base) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

function detailUrl(server: Server, tool: ClusterTool): string {
    return showTool(
        { server: server.name, tool: tool.tool },
        tool.host ? { query: { domain: tool.host } } : undefined,
    ).url;
}

const CATEGORY_FILTERS = [
    { value: 'all', label: 'All' },
    { value: 'database', label: 'Database' },
    { value: 'backend', label: 'Backend' },
    { value: 'auth', label: 'Auth' },
    { value: 'security', label: 'Security' },
    { value: 'communication', label: 'Communication' },
    { value: 'observability', label: 'Observability' },
    { value: 'productivity', label: 'Productivity' },
    { value: 'devops', label: 'DevOps' },
    { value: 'analytics', label: 'Analytics' },
    { value: 'storage', label: 'Storage' },
] as const;

/** Whether the CLI says this tool can run as more than one instance. */
const isMultiInstance = (tool: ClusterTool): boolean =>
    tool.multiInstance === true;

export default function ToolsIndex({
    server,
    registered,
    lastVerified,
    checkedAt,
    tools: verifiedTools,
    catalog,
    facets,
    filters: serverFilters,
    toolsSyncing,
    installing,
    toolActivity = { all: null, apps: {} },
    domains,
    activeCommonsServices,
}: Props) {
    // The live check can take half a minute, so draw the last verified list
    // (or, the first time, the registry) and swap in the new one when it lands.
    const verifying = verifiedTools === undefined;
    const tools = verifiedTools ?? lastVerified ?? registered;
    // A check that lands during this visit is newer than the checkedAt prop.
    const [seenTools, setSeenTools] = useState(verifiedTools);
    const [landedAt, setLandedAt] = useState<string | null>(null);

    if (seenTools !== verifiedTools) {
        setSeenTools(verifiedTools);

        if (seenTools === undefined && verifiedTools) {
            setLandedAt(new Date().toISOString());
        }
    }
    // Refresh button: `refreshing` covers the moment between the click and the
    // redirect landing; `toolsSyncing` (from the server) covers the
    // background job after that, so the button + spinner stay visible for
    // the whole re-sync instead of just the initial request. Reset on a
    // server switch — this page component is reused across ServerSwitcher
    // navigations, so a stale `refreshing` from server A must not leave the
    // button disabled on server B.
    const [refreshing, setRefreshing] = useState(false);
    useEffect(() => {
        setRefreshing(false);
    }, [server.name]);
    const isSyncing = refreshing || toolsSyncing;

    const { start: startPoll, stop: stopPoll } = usePoll(
        2000,
        { only: ['tools', 'toolsSyncing', 'checkedAt', 'lastVerified'] },
        { autoStart: toolsSyncing },
    );
    useEffect(() => {
        if (toolsSyncing) {
            startPoll();
        } else {
            stopPoll();
        }
    }, [toolsSyncing, startPoll, stopPoll]);

    const [updatingAll, setUpdatingAll] = useState(false);

    // Reload the moment this server's apps are re-synced (e.g. right after an
    // update), instead of the run's reload racing the sync job (ADR 0021).
    useServerDataReload(server.name, {
        tools: [
            'tools',
            'lastVerified',
            'checkedAt',
            'toolsSyncing',
            'toolActivity',
        ],
    });

    const activityRunning =
        toolActivity.all !== null || Object.keys(toolActivity.apps).length > 0;
    const { start: startActivityPoll, stop: stopActivityPoll } = usePoll(
        2000,
        { only: ['toolActivity'] },
        { autoStart: activityRunning },
    );
    useEffect(() => {
        if (activityRunning) {
            startActivityPoll();
        } else {
            stopActivityPoll();
        }
    }, [activityRunning, startActivityPoll, stopActivityPoll]);

    function activityFor(tool: ClusterTool): ActivityState | undefined {
        return (
            toolActivity.apps[tool.host ?? ''] ??
            toolActivity.apps[`tool:${tool.tool}`] ??
            (toolActivity.all !== null && needsUpdate(tool)
                ? 'queued'
                : undefined)
        );
    }

    function handleUpdateAll() {
        setUpdatingAll(true);
        router.post(
            updateAllTools(server.name).url,
            {},
            { preserveScroll: true, onFinish: () => setUpdatingAll(false) },
        );
    }

    function handleRefresh() {
        setRefreshing(true);
        router.post(
            refresh(server.name).url,
            {},
            { preserveScroll: true, onFinish: () => setRefreshing(false) },
        );
    }

    const [installingTool, setInstallingTool] = useState<ClusterTool | null>(
        null,
    );
    const [managingTool, setManagingTool] = useState<ClusterTool | null>(null);
    const [isNewInstance, setIsNewInstance] = useState(false);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const manageSlug = params.get('manage') || params.get('tool');
        if (manageSlug && tools) {
            const found =
                tools.find((t) => t.tool === manageSlug && t.installed) ??
                tools.find((t) => t.tool === manageSlug);
            if (found && found.installed) {
                setManagingTool(found);
            }
        }

        const installSlug = params.get('install');
        if (installSlug && tools) {
            const target = tools.find(
                (t) => t.tool === installSlug && !t.installed,
            );
            if (target) {
                setInstallingTool(target);
            }
            // Dropped so a reload doesn't reopen the form.
            params.delete('install');
            const query = params.toString();
            window.history.replaceState(
                window.history.state,
                '',
                `${window.location.pathname}${query ? `?${query}` : ''}`,
            );
        }
    }, [tools]);

    const handleAddInstance = (tool: ClusterTool) => {
        setInstallingTool(tool);
        setIsNewInstance(true);
    };
    const [viewMode, setViewMode] = useState<ViewMode>('cards');

    useEffect(() => {
        const saved = localStorage.getItem('larakube_view_mode_tools');
        if (saved === 'cards' || saved === 'table') {
            setViewMode(saved);
        }
    }, []);

    const handleViewModeChange = (mode: ViewMode) => {
        setViewMode(mode);
        localStorage.setItem('larakube_view_mode_tools', mode);
    };

    const [filter, setFilter] = useState<Filter>(() =>
        serverFilters?.scope === 'installed' ||
        serverFilters?.scope === 'available'
            ? serverFilters.scope
            : 'all',
    );
    const [selectedCategory, setSelectedCategory] = useState<string>(
        serverFilters?.category || 'all',
    );
    const [selectedSource, setSelectedSource] = useState<
        'all' | 'official' | 'community'
    >(() =>
        serverFilters?.source === 'official' ||
        serverFilters?.source === 'community'
            ? serverFilters.source
            : 'all',
    );
    const [query, setQuery] = useState(serverFilters?.q ?? '');
    const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(
        null,
    );

    const requestCatalogPage = (overrides: {
        q?: string;
        category?: string;
        source?: string;
        scope?: string;
        page?: number;
        per_page?: number;
    }) => {
        if (!catalog) {
            return;
        }
        const nextScope = overrides.scope ?? filter;
        const params: Record<string, string | number> = {
            q: overrides.q ?? query,
            category: overrides.category ?? selectedCategory,
            source: overrides.source ?? selectedSource,
            // Updates is a view of the installed list, so it pages like Installed.
            scope:
                nextScope === 'available'
                    ? 'explore'
                    : nextScope === 'updates'
                      ? 'installed'
                      : nextScope,
            page: overrides.page ?? 1,
            per_page: overrides.per_page ?? (viewMode === 'table' ? 30 : 18),
        };
        router.get(toolsIndex(server.name).url, params, {
            only: ['catalog', 'facets', 'filters'],
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    };

    const handleQueryChange = (nextQuery: string) => {
        setQuery(nextQuery);
        if (!catalog) {
            return;
        }
        if (searchDebounceRef.current) {
            clearTimeout(searchDebounceRef.current);
        }
        searchDebounceRef.current = setTimeout(() => {
            requestCatalogPage({ q: nextQuery, page: 1 });
        }, 250);
    };

    const handleCategorySelect = (nextCat: string) => {
        setSelectedCategory(nextCat);
        requestCatalogPage({ category: nextCat, page: 1 });
    };

    const handleSourceSelect = (
        nextSource: 'all' | 'official' | 'community',
    ) => {
        setSelectedSource(nextSource);
        requestCatalogPage({ source: nextSource, page: 1 });
    };

    const handleFilterSelect = (nextFilter: Filter) => {
        setFilter(nextFilter);
        requestCatalogPage({ scope: nextFilter, page: 1 });
    };
    const rawInstalledAll = useMemo(
        () => tools?.filter((tool) => tool.installed) ?? [],
        [tools],
    );

    // Filter out leaked subcomponent instances, ghost duplicate unshipped tools,
    // and deduplicate single-instance tools.
    const installedAll = useMemo(() => {
        const toolInstances = new Map<string, string[]>();
        for (const t of rawInstalledAll) {
            const list = toolInstances.get(t.tool) ?? [];
            if (t.instance) list.push(t.instance);
            toolInstances.set(t.tool, list);
        }

        const filtered: ClusterTool[] = [];
        const seenSingleTools = new Set<string>();
        const subcomponentKeys = [
            'client-',
            'dashboard-',
            'relay-',
            'signal-',
            'runner-',
            'worker-',
        ];

        for (const t of rawInstalledAll) {
            // 1. Ghost unshipped duplicate check: if forgejo is present, skip gitea
            if (
                t.tool === 'gitea' &&
                rawInstalledAll.some((x) => x.tool === 'forgejo')
            ) {
                continue;
            }

            // 2. Subcomponent instance leak check:
            // e.g. 'client-vpn-luchtech-dev' when 'vpn-luchtech-dev' is also an instance of this tool
            if (t.instance) {
                const instancesForTool = toolInstances.get(t.tool) ?? [];
                let isLeak = false;
                for (const pfx of subcomponentKeys) {
                    if (t.instance.startsWith(pfx)) {
                        const base = t.instance.slice(pfx.length);
                        if (instancesForTool.includes(base)) {
                            isLeak = true;
                            break;
                        }
                    }
                }
                if (isLeak) continue;
            }

            // 3. Single-instance tools: only allow one entry per tool (preferring entries with host/url)
            if (!isMultiInstance(t)) {
                if (seenSingleTools.has(t.tool)) {
                    continue;
                }
                const candidates = rawInstalledAll.filter(
                    (x) => x.tool === t.tool,
                );
                if (candidates.length > 1) {
                    const best =
                        candidates.find((x) => Boolean(x.host && x.url)) ??
                        candidates[0];
                    if (t !== best) {
                        continue;
                    }
                }
                seenSingleTools.add(t.tool);
            } else {
                // 4. Multi-instance tools: filter out ghost rows that lack both instance and host
                // when other named/hosted instances of this tool exist
                if (!t.instance && !t.host) {
                    const hasValidSibling = rawInstalledAll.some(
                        (x) =>
                            x.tool === t.tool && Boolean(x.instance || x.host),
                    );
                    if (hasValidSibling) {
                        continue;
                    }
                }
            }

            filtered.push(t);
        }

        return filtered;
    }, [rawInstalledAll]);

    const installedSlugs = new Set(installedAll.map((tool) => tool.tool));
    const availableAll =
        tools?.filter(
            (tool) => !tool.installed && !installedSlugs.has(tool.tool),
        ) ?? [];
    const installed = installedAll.filter(
        (tool) =>
            matches(tool, query, selectedCategory) &&
            (filter !== 'updates' || needsUpdate(tool)),
    );
    const updatesAvailable = installedAll.filter(needsUpdate).length;
    const batchStates = installedAll
        .map(activityFor)
        .filter((state): state is ActivityState =>
            ['queued', 'updating', 'updated', 'failed'].includes(state ?? ''),
        );
    const batchTotal = batchStates.length;
    const batchDone = batchStates.filter(
        (state) => state === 'updated' || state === 'failed',
    ).length;

    // The tab only exists while something needs updating, so once the last
    // update lands, fall back to the full installed list.
    useEffect(() => {
        if (filter === 'updates' && updatesAvailable === 0) {
            setFilter('installed');
        }
    }, [filter, updatesAvailable]);
    const available = useMemo(() => {
        if (catalog) {
            return catalog.data.filter(
                (tool) => !tool.installed && !installedSlugs.has(tool.tool),
            );
        }

        return availableAll.filter((tool) =>
            matches(tool, query, selectedCategory),
        );
    }, [catalog, availableAll, query, selectedCategory]);
    const availableCount = catalog ? catalog.meta.total : available.length;
    const exploreTabCount = facets
        ? Math.max(0, facets.all - installedAll.length)
        : availableAll.length;
    const totalAppsCount = facets
        ? facets.all
        : installedAll.length + availableAll.length;

    return (
        <>
            <Head title="Apps" />
            <PageHeader
                title="Apps"
                subtitle="Ready-to-run apps for your server, installed in one click with HTTPS."
                actions={
                    <>
                        <ViewToggle
                            mode={viewMode}
                            onChange={handleViewModeChange}
                        />
                        <Link
                            href={showServer(server.name).url}
                            className={buttonClass('secondary')}
                            title={`Open ${server.name} in Servers`}
                        >
                            <ExternalLink className="size-3.5" />
                            <span>Open server</span>
                        </Link>
                        {(updatesAvailable > 0 ||
                            toolActivity.all !== null) && (
                            <button
                                type="button"
                                onClick={handleUpdateAll}
                                disabled={
                                    updatingAll ||
                                    toolActivity.all !== null ||
                                    isSyncing
                                }
                                className={buttonClass('primary')}
                                title={`Re-apply ${updatesAvailable} app${updatesAvailable === 1 ? '' : 's'} with this CLI build, one after another. Data and settings are kept.`}
                            >
                                <ArrowUpCircle className="size-3.5" />
                                <span>
                                    {updatingAll
                                        ? 'Starting…'
                                        : toolActivity.all !== null
                                          ? `Updating ${batchDone} of ${batchTotal}…`
                                          : `Update all (${updatesAvailable})`}
                                </span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={handleRefresh}
                            disabled={isSyncing}
                            className={buttonClass('secondary')}
                            title={
                                isSyncing
                                    ? 'Checking the cluster for changes…'
                                    : 'Check the cluster for changes'
                            }
                        >
                            <RotateCw
                                className={`size-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                            />
                            <span>{isSyncing ? 'Syncing…' : 'Refresh'}</span>
                        </button>
                    </>
                }
            />

            {tools === undefined ? (
                <Loading server={server.name} />
            ) : tools ? (
                <>
                    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-3">
                            <div className="relative">
                                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                                <input
                                    type="search"
                                    value={query}
                                    onChange={(event) =>
                                        handleQueryChange(event.target.value)
                                    }
                                    placeholder="Search 30+ apps (wiki, s3, chat, analytics…)"
                                    className="h-9.5 w-72 rounded-xl border-0 bg-card pr-3 pl-9 text-sm ring-1 ring-border transition outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-primary"
                                />
                            </div>
                            <div
                                className="flex h-9.5 items-center rounded-xl bg-muted/70 p-1 ring-1 ring-border/50"
                                role="tablist"
                            >
                                {(
                                    [
                                        ['all', 'All Apps', totalAppsCount],
                                        [
                                            'available',
                                            'Explore',
                                            exploreTabCount,
                                        ],
                                        [
                                            'installed',
                                            'Installed',
                                            installedAll.length,
                                        ],
                                        ...(updatesAvailable > 0
                                            ? ([
                                                  [
                                                      'updates',
                                                      'Updates',
                                                      updatesAvailable,
                                                  ],
                                              ] as const)
                                            : []),
                                    ] as ReadonlyArray<
                                        readonly [Filter, string, number]
                                    >
                                ).map(([value, label, count]) => (
                                    <button
                                        key={value}
                                        type="button"
                                        role="tab"
                                        aria-selected={filter === value}
                                        onClick={() =>
                                            handleFilterSelect(value)
                                        }
                                        className={
                                            filter === value
                                                ? 'flex h-7.5 items-center gap-1.5 rounded-lg bg-card px-3 text-sm font-medium text-foreground shadow-xs ring-1 ring-border/50 transition'
                                                : 'flex h-7.5 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition hover:text-foreground'
                                        }
                                    >
                                        <span>{label}</span>{' '}
                                        <span
                                            className={`text-xs ${filter === value ? 'font-semibold text-primary' : 'text-muted-foreground'}`}
                                        >
                                            {count}
                                        </span>
                                    </button>
                                ))}
                            </div>
                            {facets && facets.community > 0 && (
                                <div className="flex h-9.5 items-center rounded-xl bg-muted/70 p-1 ring-1 ring-border/50">
                                    {(
                                        [
                                            ['all', 'All Sources', facets.all],
                                            [
                                                'official',
                                                'Official',
                                                facets.official,
                                            ],
                                            [
                                                'community',
                                                'Community',
                                                facets.community,
                                            ],
                                        ] as const
                                    ).map(([src, label, count]) => (
                                        <button
                                            key={src}
                                            type="button"
                                            onClick={() =>
                                                handleSourceSelect(src)
                                            }
                                            className={
                                                selectedSource === src
                                                    ? 'flex h-7.5 items-center gap-1.5 rounded-lg bg-card px-2.5 text-xs font-medium text-foreground shadow-xs ring-1 ring-border/50 transition'
                                                    : 'flex h-7.5 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition hover:text-foreground'
                                            }
                                        >
                                            <span>{label}</span>
                                            <span className="text-xs text-muted-foreground">
                                                {count}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div className="flex items-center gap-3">
                            <VerifyStatus
                                server={server.name}
                                verifying={verifying}
                                failed={verifiedTools === null}
                                hasLastCheck={lastVerified !== null}
                                checkedAt={landedAt ?? checkedAt}
                            />
                        </div>
                    </div>

                    <div className="mb-6 flex flex-wrap items-center gap-1.5 overflow-x-auto pb-1">
                        {CATEGORY_FILTERS.map((cat) => {
                            const count = facets
                                ? cat.value === 'all'
                                    ? facets.all
                                    : (facets.categories[cat.value] ?? 0)
                                : cat.value === 'all'
                                  ? (tools?.length ?? 0)
                                  : (tools?.filter((t) =>
                                        toolCategories(t).includes(cat.value),
                                    ).length ?? 0);
                            const isActive = selectedCategory === cat.value;

                            return (
                                <button
                                    key={cat.value}
                                    type="button"
                                    onClick={() =>
                                        handleCategorySelect(cat.value)
                                    }
                                    className={`flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                                        isActive
                                            ? 'bg-primary text-primary-foreground shadow-xs'
                                            : 'bg-muted/60 text-muted-foreground ring-1 ring-border/50 hover:bg-muted hover:text-foreground'
                                    }`}
                                >
                                    <span>{cat.label}</span>
                                    <span
                                        className={`text-xs ${
                                            isActive
                                                ? 'text-white/80'
                                                : 'text-muted-foreground'
                                        }`}
                                    >
                                        {count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                    {viewMode === 'cards' ? (
                        <>
                            {filter !== 'available' && (
                                <Section
                                    title={
                                        filter === 'updates'
                                            ? `Needs an update on ${server.name}`
                                            : `Installed on ${server.name}`
                                    }
                                    count={installed.length}
                                >
                                    {installed.map((tool) => (
                                        <InstalledCard
                                            key={`${tool.tool}-${tool.host || 'default'}`}
                                            server={server}
                                            tool={tool}
                                            activity={activityFor(tool)}
                                            activeCommonsServices={
                                                activeCommonsServices ?? []
                                            }
                                            onManage={setManagingTool}
                                            onCategoryClick={
                                                handleCategorySelect
                                            }
                                        />
                                    ))}
                                </Section>
                            )}
                            {filter !== 'installed' && filter !== 'updates' && (
                                <Section
                                    title="Available"
                                    count={availableCount}
                                >
                                    {available.map((tool) => (
                                        <AvailableCard
                                            key={tool.tool}
                                            tool={tool}
                                            activeCommonsServices={
                                                activeCommonsServices ?? []
                                            }
                                            runId={installing[tool.tool]}
                                            disabled={verifying}
                                            onInstall={() => {
                                                setIsNewInstance(false);
                                                setInstallingTool(tool);
                                            }}
                                            onCategoryClick={
                                                handleCategorySelect
                                            }
                                        />
                                    ))}
                                </Section>
                            )}
                        </>
                    ) : (
                        <div className="space-y-7">
                            {filter !== 'available' && (
                                <section>
                                    <h2 className="mb-3 text-sm font-medium text-muted-foreground">
                                        Installed on {server.name}{' '}
                                        <span className="font-normal text-muted-foreground">
                                            · {installed.length}
                                        </span>
                                    </h2>
                                    {installed.length === 0 ? (
                                        <p className="rounded-xl bg-card px-5 py-5 text-sm text-muted-foreground ring-1 ring-border ring-inset">
                                            Nothing here.
                                        </p>
                                    ) : (
                                        <div className="overflow-hidden rounded-xl bg-card px-5.5 ring-1 ring-border ring-inset">
                                            <table className="w-full text-left text-sm">
                                                <thead>
                                                    <tr className="text-xs text-muted-foreground">
                                                        <th className="py-3 font-medium">
                                                            Tool
                                                        </th>
                                                        <th className="py-3 font-medium">
                                                            Components & Stack
                                                        </th>
                                                        <th className="py-3 font-medium">
                                                            Categories
                                                        </th>
                                                        <th className="py-3 font-medium">
                                                            Address
                                                        </th>
                                                        <th className="py-3 font-medium">
                                                            Status
                                                        </th>
                                                        <th className="py-3 text-right font-medium"></th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {installed.map((tool) => {
                                                        const tagline =
                                                            toolTagline(tool);
                                                        const name =
                                                            toolName(tool);
                                                        const cats =
                                                            toolCategories(
                                                                tool,
                                                            );
                                                        const stack =
                                                            toolStack(tool);
                                                        const url =
                                                            tool.url?.split(
                                                                ' ',
                                                            )[0] ?? null;

                                                        return (
                                                            <tr
                                                                key={`${tool.tool}-${tool.host || 'default'}`}
                                                                className="border-t border-border transition-colors hover:bg-muted/30"
                                                            >
                                                                <td className="py-3.5 font-medium">
                                                                    <div className="flex items-center gap-3">
                                                                        <ToolLogo
                                                                            tool={
                                                                                tool
                                                                            }
                                                                            size="md"
                                                                        />
                                                                        <div className="flex min-w-0 flex-col">
                                                                            <div className="flex items-center gap-1.5">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() =>
                                                                                        setManagingTool(
                                                                                            tool,
                                                                                        )
                                                                                    }
                                                                                    className="cursor-pointer text-left font-semibold text-foreground hover:underline"
                                                                                >
                                                                                    {
                                                                                        name
                                                                                    }
                                                                                </button>
                                                                            </div>
                                                                            <span className="max-w-[220px] truncate text-xs text-muted-foreground">
                                                                                {
                                                                                    tagline
                                                                                }
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                </td>
                                                                <td className="py-3.5 text-xs text-muted-foreground">
                                                                    {stack.length >
                                                                    0 ? (
                                                                        <div className="flex flex-wrap items-center gap-1 font-mono text-xs text-foreground/80">
                                                                            {stack.map(
                                                                                (
                                                                                    item,
                                                                                    idx,
                                                                                ) => (
                                                                                    <span
                                                                                        key={
                                                                                            item
                                                                                        }
                                                                                        className="inline-flex items-center"
                                                                                    >
                                                                                        <span>
                                                                                            {
                                                                                                item
                                                                                            }
                                                                                        </span>
                                                                                        {idx <
                                                                                            stack.length -
                                                                                                1 && (
                                                                                            <span className="mx-1 text-muted-foreground/60">
                                                                                                ·
                                                                                            </span>
                                                                                        )}
                                                                                    </span>
                                                                                ),
                                                                            )}
                                                                        </div>
                                                                    ) : (
                                                                        <span className="text-muted-foreground">
                                                                            —
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td className="py-3.5">
                                                                    <div className="flex flex-wrap gap-1">
                                                                        {cats
                                                                            .slice(
                                                                                0,
                                                                                2,
                                                                            )
                                                                            .map(
                                                                                (
                                                                                    cat,
                                                                                ) => (
                                                                                    <button
                                                                                        key={
                                                                                            cat
                                                                                        }
                                                                                        type="button"
                                                                                        onClick={() =>
                                                                                            handleCategorySelect(
                                                                                                cat,
                                                                                            )
                                                                                        }
                                                                                        className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground capitalize transition hover:bg-primary/15 hover:text-primary"
                                                                                    >
                                                                                        {categoryLabel(
                                                                                            cat,
                                                                                        )}
                                                                                    </button>
                                                                                ),
                                                                            )}
                                                                        {cats.length >
                                                                            2 && (
                                                                            <span className="self-center text-xs text-muted-foreground">
                                                                                +
                                                                                {cats.length -
                                                                                    2}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                                <td className="py-3.5 font-mono text-xs text-muted-foreground">
                                                                    {tool.host ? (
                                                                        <div className="flex flex-wrap items-center gap-2">
                                                                            {url ? (
                                                                                <Link
                                                                                    href={
                                                                                        open()
                                                                                            .url
                                                                                    }
                                                                                    method="post"
                                                                                    data={{
                                                                                        url,
                                                                                    }}
                                                                                    as="button"
                                                                                    className="inline-flex items-center gap-1 text-left hover:text-foreground hover:underline"
                                                                                    title="Open in browser"
                                                                                >
                                                                                    <span className="max-w-[180px] truncate">
                                                                                        {
                                                                                            tool.host
                                                                                        }
                                                                                    </span>
                                                                                    <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                                                                                </Link>
                                                                            ) : (
                                                                                <span className="max-w-[180px] truncate">
                                                                                    {
                                                                                        tool.host
                                                                                    }
                                                                                </span>
                                                                            )}
                                                                            <DomainStatusPills
                                                                                host={
                                                                                    tool.host
                                                                                }
                                                                            />
                                                                        </div>
                                                                    ) : (
                                                                        <span className="text-muted-foreground">
                                                                            No
                                                                            public
                                                                            address
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td className="py-3.5">
                                                                    <StatusPill tone="ok">
                                                                        Installed
                                                                    </StatusPill>
                                                                </td>
                                                                <td className="py-3.5 text-right">
                                                                    <div className="flex items-center justify-end gap-3">
                                                                        {isMultiInstance(
                                                                            tool,
                                                                        ) && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    handleAddInstance(
                                                                                        tool,
                                                                                    )
                                                                                }
                                                                                className="inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-foreground"
                                                                                title="Deploy an additional instance"
                                                                            >
                                                                                <Plus className="size-3" />
                                                                                <span>
                                                                                    Deploy
                                                                                    Another
                                                                                </span>
                                                                            </button>
                                                                        )}
                                                                        <button
                                                                            type="button"
                                                                            onClick={() =>
                                                                                setManagingTool(
                                                                                    tool,
                                                                                )
                                                                            }
                                                                            className="inline-flex cursor-pointer items-center gap-1 text-sm font-medium text-primary hover:underline"
                                                                            aria-label={`Manage ${name}`}
                                                                        >
                                                                            <span>
                                                                                Manage
                                                                            </span>
                                                                            <ArrowRight className="size-3.5" />
                                                                        </button>
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </section>
                            )}

                            {filter !== 'installed' && filter !== 'updates' && (
                                <section>
                                    <h2 className="mb-3 text-sm font-medium text-muted-foreground">
                                        Available{' '}
                                        <span className="font-normal text-muted-foreground">
                                            · {available.length}
                                        </span>
                                    </h2>
                                    {available.length === 0 ? (
                                        <p className="rounded-xl bg-card px-5 py-5 text-sm text-muted-foreground ring-1 ring-border ring-inset">
                                            Nothing here.
                                        </p>
                                    ) : (
                                        <div className="overflow-hidden rounded-xl bg-card px-5.5 ring-1 ring-border ring-inset">
                                            <table className="w-full text-left text-sm">
                                                <thead>
                                                    <tr className="text-xs text-muted-foreground">
                                                        <th className="py-3 font-medium">
                                                            Tool
                                                        </th>
                                                        <th className="py-3 font-medium">
                                                            What it is & Stack
                                                        </th>
                                                        <th className="py-3 font-medium">
                                                            Categories
                                                        </th>
                                                        <th className="py-3 text-right font-medium">
                                                            Action
                                                        </th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {available.map((tool) => {
                                                        const { summary } =
                                                            describeTool(
                                                                tool.label,
                                                            );
                                                        const tagline =
                                                            toolTagline(tool);
                                                        const name =
                                                            toolName(tool);
                                                        const cats =
                                                            toolCategories(
                                                                tool,
                                                            );
                                                        const stack =
                                                            toolStack(tool);
                                                        const runId =
                                                            installing[
                                                                tool.tool
                                                            ];

                                                        return (
                                                            <tr
                                                                key={tool.tool}
                                                                className="border-t border-border transition-colors hover:bg-muted/30"
                                                            >
                                                                <td className="py-3.5 font-medium">
                                                                    <div className="flex items-center gap-3">
                                                                        <ToolLogo
                                                                            tool={
                                                                                tool
                                                                            }
                                                                            size="md"
                                                                        />
                                                                        <span className="font-semibold text-foreground">
                                                                            {
                                                                                name
                                                                            }
                                                                        </span>
                                                                    </div>
                                                                </td>
                                                                <td className="max-w-sm py-3.5 text-xs text-muted-foreground">
                                                                    <div>
                                                                        {tagline ||
                                                                            summary ||
                                                                            '—'}
                                                                    </div>
                                                                    {stack.length >
                                                                        0 && (
                                                                        <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-xs text-foreground/70">
                                                                            <span className="font-sans text-xs text-muted-foreground">
                                                                                Stack:
                                                                            </span>
                                                                            {stack.map(
                                                                                (
                                                                                    item,
                                                                                    idx,
                                                                                ) => (
                                                                                    <span
                                                                                        key={
                                                                                            item
                                                                                        }
                                                                                        className="inline-flex items-center"
                                                                                    >
                                                                                        <span>
                                                                                            {
                                                                                                item
                                                                                            }
                                                                                        </span>
                                                                                        {idx <
                                                                                            stack.length -
                                                                                                1 && (
                                                                                            <span className="mx-1 text-muted-foreground/60">
                                                                                                ·
                                                                                            </span>
                                                                                        )}
                                                                                    </span>
                                                                                ),
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td className="py-3.5">
                                                                    <div className="flex flex-wrap gap-1">
                                                                        {cats
                                                                            .slice(
                                                                                0,
                                                                                2,
                                                                            )
                                                                            .map(
                                                                                (
                                                                                    cat,
                                                                                ) => (
                                                                                    <button
                                                                                        key={
                                                                                            cat
                                                                                        }
                                                                                        type="button"
                                                                                        onClick={() =>
                                                                                            handleCategorySelect(
                                                                                                cat,
                                                                                            )
                                                                                        }
                                                                                        className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground capitalize transition hover:bg-primary/15 hover:text-primary"
                                                                                    >
                                                                                        {categoryLabel(
                                                                                            cat,
                                                                                        )}
                                                                                    </button>
                                                                                ),
                                                                            )}
                                                                        {cats.length >
                                                                            2 && (
                                                                            <span className="self-center text-xs text-muted-foreground">
                                                                                +
                                                                                {cats.length -
                                                                                    2}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                                <td className="py-3.5 text-right">
                                                                    {runId !==
                                                                    undefined ? (
                                                                        <Link
                                                                            href={
                                                                                showRun(
                                                                                    runId,
                                                                                )
                                                                                    .url
                                                                            }
                                                                            className="inline-flex"
                                                                        >
                                                                            <StatusPill tone="busy">
                                                                                Installing…
                                                                            </StatusPill>
                                                                        </Link>
                                                                    ) : (
                                                                        <button
                                                                            type="button"
                                                                            disabled={
                                                                                verifying
                                                                            }
                                                                            title={
                                                                                verifying
                                                                                    ? 'Available after verifying the server'
                                                                                    : undefined
                                                                            }
                                                                            onClick={() => {
                                                                                setIsNewInstance(
                                                                                    false,
                                                                                );
                                                                                setInstallingTool(
                                                                                    tool,
                                                                                );
                                                                            }}
                                                                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-3 text-xs font-semibold text-primary shadow-2xs transition-all duration-150 hover:border-primary hover:bg-primary hover:text-primary-foreground hover:shadow-xs disabled:pointer-events-none disabled:opacity-50"
                                                                        >
                                                                            <ArrowDownToLine className="size-3.5" />
                                                                            <span>
                                                                                Install
                                                                            </span>
                                                                        </button>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </section>
                            )}
                        </div>
                    )}
                    {filter !== 'installed' &&
                        filter !== 'updates' &&
                        catalog &&
                        catalog.meta.last_page > 1 && (
                            <div className="mt-6 flex items-center justify-between border-t border-border/60 pt-4 text-xs text-muted-foreground">
                                <span>
                                    Page {catalog.meta.current_page} of{' '}
                                    {catalog.meta.last_page} ·{' '}
                                    {catalog.meta.total} apps
                                </span>
                                <div className="flex items-center gap-2">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        disabled={
                                            catalog.meta.current_page <= 1
                                        }
                                        onClick={() =>
                                            requestCatalogPage({
                                                page:
                                                    catalog.meta.current_page -
                                                    1,
                                            })
                                        }
                                    >
                                        <ChevronLeft className="size-3.5" />
                                        <span>Previous</span>
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        disabled={
                                            catalog.meta.current_page >=
                                            catalog.meta.last_page
                                        }
                                        onClick={() =>
                                            requestCatalogPage({
                                                page:
                                                    catalog.meta.current_page +
                                                    1,
                                            })
                                        }
                                    >
                                        <span>Next</span>
                                        <ChevronRight className="size-3.5" />
                                    </Button>
                                </div>
                            </div>
                        )}
                </>
            ) : (
                <p className="text-sm text-muted-foreground">
                    Couldn't read Cluster Apps from {server.name}. Check that
                    the server is reachable, then Refresh.
                </p>
            )}

            {/* Not gated on `tools`: it reloads after Install, and unmounting the
                drawer then would drop the install it is following. */}
            {installingTool && (
                <InstallDialog
                    server={server}
                    tool={installingTool}
                    tools={tools ?? []}
                    domains={domains}
                    activeCommonsServices={activeCommonsServices ?? []}
                    isNewInstance={isNewInstance}
                    onClose={() => {
                        setInstallingTool(null);
                        setIsNewInstance(false);
                    }}
                />
            )}

            {managingTool && (
                <ManageToolDrawer
                    server={server}
                    tool={managingTool}
                    domains={domains}
                    serverIp={server.ip}
                    onClose={() => setManagingTool(null)}
                    onDeployAnother={handleAddInstance}
                />
            )}
        </>
    );
}

function Section({
    title,
    count,
    children,
}: {
    title: string;
    count: number;
    children: React.ReactNode;
}) {
    return (
        <section className="mb-9">
            <h2 className="mb-3.5 text-sm font-medium text-muted-foreground">
                {title}{' '}
                <span className="font-normal text-muted-foreground">
                    · {count}
                </span>
            </h2>
            {count === 0 ? (
                <p className="rounded-xl bg-card px-5 py-6 text-sm text-muted-foreground ring-1 ring-border">
                    Nothing here.
                </p>
            ) : (
                <div className="grid grid-cols-1 gap-4.5 md:grid-cols-2 lg:grid-cols-3">
                    {children}
                </div>
            )}
        </section>
    );
}

/** Until the live check lands, the list comes from the registry and may be incomplete. */
function VerifyStatus({
    server,
    verifying,
    failed,
    hasLastCheck,
    checkedAt,
}: {
    server: string;
    verifying: boolean;
    failed: boolean;
    hasLastCheck: boolean;
    checkedAt: string | null;
}) {
    // Re-checking a list we already have is quiet; only a first check, with
    // nothing verified yet, gets the pill.
    if (verifying && hasLastCheck) {
        return (
            <span className="text-xs text-muted-foreground">
                Checking for changes…
            </span>
        );
    }

    if (verifying) {
        return (
            <StatusPill tone="busy">{`Verifying with ${server}…`}</StatusPill>
        );
    }

    if (failed) {
        return (
            <StatusPill tone="warn">
                {hasLastCheck
                    ? "Couldn't check, showing the last check"
                    : "Couldn't verify, showing the registry"}
            </StatusPill>
        );
    }

    return <CheckedAgo checkedAt={checkedAt} />;
}

/** "Checked 12 min ago", ticking while the page is open. */
function CheckedAgo({ checkedAt }: { checkedAt: string | null }) {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 30_000);

        return () => window.clearInterval(timer);
    }, []);

    if (checkedAt === null) {
        return (
            <span className="text-xs text-muted-foreground">
                Checked just now
            </span>
        );
    }

    const minutes = Math.floor((now - new Date(checkedAt).getTime()) / 60_000);

    return (
        <span className="text-xs text-muted-foreground">
            {minutes < 1 ? 'Checked just now' : `Checked ${minutes} min ago`}
        </span>
    );
}

function InstalledCard({
    server,
    tool,
    activity,
    activeCommonsServices,
    onManage,
    onCategoryClick,
}: {
    server: Server;
    tool: ClusterTool;
    /** A run acting on this app right now (Update, Update all, Remove, Pause, Resume). */
    activity?: ActivityState;
    activeCommonsServices?: string[];
    onManage?: (tool: ClusterTool) => void;
    onCategoryClick?: (category: string) => void;
}) {
    const { untested } = usePage<{ untested: Untested }>().props;
    const url = tool.url?.split(' ')[0] ?? null;
    const href = detailUrl(server, tool);
    const name = toolName(tool);
    const tagline = toolTagline(tool);
    const cats = toolCategories(tool);
    const paused = tool.paused ?? false;
    const [togglingPause, setTogglingPause] = useState(false);

    const updateStatus = tool.update?.status ?? null;
    const containers = tool.update?.containers ?? [];
    const primaryContainer =
        containers.find((container) => container.primary) ?? containers[0];
    const updatePending =
        updateStatus === 'outdated' || updateStatus === 'unstamped';
    // An update waits while the app is paused; applying it would start it again.
    const updateAvailable = updatePending && !paused;
    const [startingUpdate, setStartingUpdate] = useState(false);
    // Covers the whole run, not just the request: the run HUD shows the log,
    // and the card stays in this state until the run ends and the page reloads.
    const updating = startingUpdate || activity === 'updating';
    const busy =
        updating ||
        activity === 'queued' ||
        activity === 'removing' ||
        activity === 'pausing' ||
        activity === 'resuming';
    const retry = activity === 'failed';

    function handleUpdate() {
        if (!tool.host) {
            return;
        }
        setStartingUpdate(true);
        router.post(
            updateTool({ server: server.name, tool: tool.tool }).url,
            { domain: tool.host },
            { preserveScroll: true, onFinish: () => setStartingUpdate(false) },
        );
    }

    function handleTogglePause() {
        if (!tool.host) {
            return;
        }
        setTogglingPause(true);
        const action = paused ? resumeTool : pauseTool;
        router.post(
            action({ server: server.name, tool: tool.tool }).url,
            { domain: tool.host },
            { preserveScroll: true, onFinish: () => setTogglingPause(false) },
        );
    }

    return (
        <article className="group relative flex flex-col justify-between rounded-xl bg-card p-5 shadow-2xs ring-1 ring-border transition-all duration-150 hover:shadow-md hover:ring-border/80">
            <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3.5">
                        <ToolLogo tool={tool} size="lg" />
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                {onManage ? (
                                    <button
                                        type="button"
                                        onClick={() => onManage(tool)}
                                        className="cursor-pointer truncate text-left text-base font-semibold text-foreground hover:underline"
                                    >
                                        {name}
                                    </button>
                                ) : (
                                    <Link
                                        href={href}
                                        className="truncate text-base font-semibold text-foreground hover:underline"
                                    >
                                        {name}
                                    </Link>
                                )}
                                {untested.tools.includes(tool.tool) && (
                                    <ExperimentalBadge />
                                )}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {tagline}
                            </p>
                            {cats.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1">
                                    {cats.map((cat) => (
                                        <button
                                            key={cat}
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                onCategoryClick?.(cat);
                                            }}
                                            className="inline-flex items-center rounded-md bg-muted/80 px-1.5 py-0.5 text-xs font-medium text-muted-foreground capitalize ring-1 ring-border/40 transition hover:bg-primary/15 hover:text-primary hover:ring-primary/30"
                                        >
                                            {categoryLabel(cat)}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                    {activity === 'removing' ||
                    activity === 'pausing' ||
                    activity === 'resuming' ? (
                        <StatusPill tone="warn">
                            {activity === 'removing'
                                ? 'Removing…'
                                : activity === 'pausing'
                                  ? 'Pausing…'
                                  : 'Resuming…'}
                        </StatusPill>
                    ) : paused ? (
                        <StatusPill tone="warn">
                            <Pause className="size-3" />
                            Paused
                        </StatusPill>
                    ) : (
                        <StatusPill tone="ok">Installed</StatusPill>
                    )}
                </div>

                <div className="space-y-2 rounded-xl bg-muted/50 px-3.5 py-2.5 text-xs ring-1 ring-border/60">
                    <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs text-muted-foreground select-all">
                            {tool.host
                                ? `https://${tool.host}`
                                : 'No public ingress address'}
                        </span>
                        {url && (
                            <div className="ml-2 flex shrink-0 items-center gap-1.5">
                                <QrCodePopover
                                    url={url}
                                    title={name}
                                    description={`Scan to open ${name} on your phone`}
                                />
                                <ExternalLinkButton
                                    url={url}
                                    className="inline-flex cursor-pointer items-center gap-1 font-medium text-primary hover:underline"
                                    title="Open in default browser"
                                >
                                    <span>Visit</span>
                                    <ExternalLink className="size-3" />
                                </ExternalLinkButton>
                            </div>
                        )}
                    </div>
                    {tool.host && (
                        <DomainStatusPills
                            host={tool.host}
                            showDetail
                            className="w-full border-t border-border/50 pt-2"
                        />
                    )}
                    {primaryContainer && (
                        <div className="flex items-center gap-2 border-t border-border/50 pt-2">
                            <ImageRef
                                container={primaryContainer}
                                className="flex-1"
                            />
                            {containers.length > 1 && onManage && (
                                <button
                                    type="button"
                                    onClick={() => onManage(tool)}
                                    className="shrink-0 cursor-pointer text-xs font-medium text-primary hover:underline"
                                    title="See every container and its image in Manage"
                                >
                                    +{containers.length - 1} more
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {tool.commonsCapabilities && (
                    <CommonsCapabilityPills
                        capabilities={tool.commonsCapabilities}
                        activeCommonsServices={activeCommonsServices}
                        instanceCommons={tool.commons}
                        instanceWiring={{ sso: tool.sso, mail: tool.mail }}
                        compact
                    />
                )}
            </div>

            <div className="mt-4 flex items-center justify-end gap-1.5 border-t border-border/60 pt-3.5 text-xs">
                <button
                    type="button"
                    disabled={
                        (!updateAvailable && !retry) ||
                        busy ||
                        activity === 'updated' ||
                        !tool.host
                    }
                    onClick={handleUpdate}
                    title={
                        updatePending && paused
                            ? 'Paused, so the update waits: applying it now would start the app again. Resume it first.'
                            : retry
                              ? 'This update failed. The log is in the run panel; click to try again.'
                              : activity === 'queued'
                                ? 'Waiting its turn in Update all.'
                                : updateStatus === 'unstamped'
                                  ? 'Re-apply with this CLI build: new images, manifest changes and labels. Data and settings are kept.'
                                  : updateStatus === 'outdated'
                                    ? 'This CLI build has a newer version of this app. Data and settings are kept.'
                                    : updateStatus === 'current'
                                      ? 'Up to date with this CLI build.'
                                      : 'Checking for updates on the next refresh.'
                    }
                    className={buttonClass(
                        updateAvailable || retry ? 'primary' : 'secondary',
                        'sm',
                        'h-8 px-2.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60',
                    )}
                >
                    {activity === 'queued' ? (
                        <Clock className="size-3.5" />
                    ) : activity === 'updated' ? (
                        <CheckCircle2 className="size-3.5" />
                    ) : retry ? (
                        <RotateCw className="size-3.5" />
                    ) : (
                        <ArrowUpCircle
                            className={`size-3.5 ${updating ? 'animate-pulse' : ''}`}
                        />
                    )}
                    <span>
                        {updating
                            ? 'Updating…'
                            : activity === 'queued'
                              ? 'Queued'
                              : activity === 'updated'
                                ? 'Updated'
                                : retry
                                  ? 'Retry update'
                                  : updateAvailable
                                    ? 'Update'
                                    : updatePending && paused
                                      ? 'Resume to update'
                                      : updateStatus === 'current'
                                        ? 'Up to date'
                                        : 'Not checked yet'}
                    </span>
                </button>
                {tool.host && (
                    <button
                        type="button"
                        disabled={togglingPause || busy}
                        onClick={handleTogglePause}
                        title={
                            paused
                                ? 'Resume — scale back up to its prior pod count'
                                : 'Pause — scale pods to zero to free RAM; data (PVCs, Secrets) is kept'
                        }
                        className={buttonClass(
                            'secondary',
                            'sm',
                            'h-8 px-2.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60',
                        )}
                    >
                        {paused ? (
                            <Play className="size-3.5" />
                        ) : (
                            <Pause className="size-3.5" />
                        )}
                        <span>{paused ? 'Resume' : 'Pause'}</span>
                    </button>
                )}
                {onManage ? (
                    <button
                        type="button"
                        onClick={() => onManage(tool)}
                        className={buttonClass(
                            'secondary',
                            'sm',
                            'h-8 px-2.5 cursor-pointer',
                        )}
                    >
                        <Settings2 className="size-3.5" />
                        <span>Manage</span>
                    </button>
                ) : (
                    <Link
                        href={href}
                        className={buttonClass('secondary', 'sm', 'h-8 px-2.5')}
                    >
                        <Settings2 className="size-3.5" />
                        <span>Manage</span>
                    </Link>
                )}
            </div>
        </article>
    );
}

function AvailableCard({
    tool,
    activeCommonsServices,
    runId,
    disabled,
    onInstall,
    onCategoryClick,
}: {
    tool: ClusterTool;
    activeCommonsServices?: string[];
    runId?: number;
    disabled: boolean;
    onInstall: () => void;
    onCategoryClick?: (category: string) => void;
}) {
    const { untested, capacity } = usePage<{
        untested: Untested;
        capacity?: CapacityAssessment | null;
    }>().props;
    const fit = estimateToolFit(tool.footprint, capacity);
    const { summary } = describeTool(tool.label);
    const name = toolName(tool);
    const tagline = toolTagline(tool);
    const cats = toolCategories(tool);
    const stack = toolStack(tool);
    const canMulti = isMultiInstance(tool);

    return (
        <article className="group relative flex flex-col justify-between rounded-xl bg-card p-5 shadow-2xs ring-1 ring-border transition-all duration-150 hover:shadow-md hover:ring-border/80">
            <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3.5">
                        <ToolLogo tool={tool} size="lg" />
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <h3 className="truncate text-base font-semibold text-foreground">
                                    {name}
                                </h3>
                                {untested.tools.includes(tool.tool) && (
                                    <ExperimentalBadge />
                                )}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {tagline}
                            </p>
                        </div>
                    </div>
                    {canMulti && (
                        <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                            Multi-instance
                        </span>
                    )}
                </div>

                <p className="line-clamp-2 min-h-[32px] text-xs leading-relaxed text-muted-foreground">
                    {summary || tagline}
                </p>

                {tool.footprint && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-muted-foreground">
                            Needs ~
                            {formatMemoryBytes(tool.footprint.memory_bytes)} RAM
                        </span>
                        {fit === 'fits' && (
                            <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-xs font-medium text-emerald-500">
                                Fits
                            </span>
                        )}
                        {fit === 'tight' && (
                            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-xs font-medium text-amber-500">
                                Tight
                            </span>
                        )}
                        {fit === 'wont_fit' && (
                            <span className="rounded bg-rose-500/10 px-1.5 py-0.5 text-xs font-medium text-rose-500">
                                Won&apos;t fit
                            </span>
                        )}
                    </div>
                )}

                {cats.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                        {cats.map((cat) => (
                            <button
                                key={cat}
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onCategoryClick?.(cat);
                                }}
                                className="inline-flex items-center rounded-md bg-muted/80 px-1.5 py-0.5 text-xs font-medium text-muted-foreground capitalize ring-1 ring-border/40 transition hover:bg-primary/15 hover:text-primary hover:ring-primary/30"
                            >
                                {categoryLabel(cat)}
                            </button>
                        ))}
                    </div>
                )}

                {tool.commonsCapabilities && (
                    <CommonsCapabilityPills
                        capabilities={tool.commonsCapabilities}
                        activeCommonsServices={activeCommonsServices}
                        compact
                    />
                )}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3.5 text-xs">
                <div className="min-w-0 pr-2">
                    {stack.length > 0 ? (
                        <div
                            className="flex items-center gap-1.5 truncate font-mono text-xs text-muted-foreground"
                            title={`Stack: ${stack.join(' · ')}`}
                        >
                            <span className="font-sans text-xs font-medium text-muted-foreground">
                                Stack:
                            </span>
                            <span className="truncate">
                                {stack.join(' · ')}
                            </span>
                        </div>
                    ) : (
                        <span className="text-xs text-muted-foreground">
                            Cluster App
                        </span>
                    )}
                </div>
                <div className="shrink-0">
                    {runId !== undefined ? (
                        <Link href={showRun(runId).url} className="inline-flex">
                            <StatusPill tone="busy">Installing…</StatusPill>
                        </Link>
                    ) : (
                        <button
                            type="button"
                            disabled={disabled}
                            title={
                                disabled
                                    ? 'Available after verifying the server'
                                    : undefined
                            }
                            onClick={onInstall}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-3.5 text-xs font-semibold text-primary shadow-2xs transition-all duration-150 hover:border-primary hover:bg-primary hover:text-primary-foreground hover:shadow-xs disabled:pointer-events-none disabled:opacity-50"
                        >
                            <ArrowDownToLine className="size-3.5" />
                            <span>Install</span>
                        </button>
                    )}
                </div>
            </div>
        </article>
    );
}

function defaultSubdomainForTool(
    tool: ClusterTool,
    isMulti: boolean,
    existingTools: ClusterTool[],
): string {
    const servicePrefixes: Record<string, string> = {
        supabase: 'supabase',
        pocketbase: 'pocket',
        directus: 'directus',
        data: 'data',
        sso: 'sso',
        zitadel: 'sso',
        mail: 'mail',
        stalwart: 'mail',
        passwords: 'vault',
        vaultwarden: 'vault',
        notes: 'notes',
        outline: 'notes',
        support: 'support',
        chatwoot: 'support',
        chat: 'chat',
        matrix: 'chat',
        meet: 'meet',
        livekit: 'meet',
        crm: 'crm',
        twenty: 'crm',
        sheets: 'sheet',
        teable: 'sheet',
        flow: 'flow',
        n8n: 'flow',
        windmill: 'flow',
        git: 'git',
        forgejo: 'git',
        design: 'design',
        penpot: 'design',
        analytics: 'analytics',
        umami: 'analytics',
        plausible: 'analytics',
        uptime: 'status',
        kuma: 'status',
        errors: 'errors',
        glitchtip: 'errors',
        drive: 'drive',
        ocis: 'drive',
    };

    const basePrefix = servicePrefixes[tool.tool] ?? tool.tool;

    if (!isMulti) {
        return basePrefix;
    }

    const existingHosts = new Set(
        existingTools
            .filter((t) => t.tool === tool.tool && t.host)
            .map((t) => t.host!.toLowerCase()),
    );

    let candidate = `${basePrefix}2`;
    let counter = 2;
    while ([...existingHosts].some((h) => h.startsWith(candidate + '.'))) {
        counter++;
        candidate = `${basePrefix}${counter}`;
    }

    return candidate;
}

function InstallDialog({
    server,
    tool,
    tools,
    domains,
    activeCommonsServices,
    isNewInstance,
    onClose,
}: {
    server: Server;
    tool: ClusterTool;
    tools: ClusterTool[];
    domains?: ServerDomain[] | null;
    activeCommonsServices?: string[];
    isNewInstance?: boolean;
    onClose: () => void;
}) {
    // Mounting this dialog at all IS it being open — unlike QuickLaunchModal,
    // the parent conditionally renders it rather than passing an isOpen prop.
    useRightDrawerOpen(true);

    const knownDomains = useMemo(() => {
        const map = new Map<string, ServerDomain>();
        if (domains) {
            for (const d of domains) {
                map.set(d.domain, d);
            }
        }
        const suggested = suggestedDomain(tools);
        if (suggested && !map.has(suggested)) {
            map.set(suggested, {
                domain: suggested,
                externalDns: false,
                tls: false,
                inUse: true,
            });
        }
        return Array.from(map.values());
    }, [domains, tools]);

    const isMulti = isNewInstance || tool.installed;

    // Resolved by the shared HostPicker (same widget as Create Environment
    // and Environment Settings) via its onChange callback.
    const [domain, setDomain] = useState('');

    const tagline = toolTagline(tool);
    const name = toolName(tool);

    // After Install, this drawer follows the run in place, as Quick Launch does.
    const launch = useToolLaunch(server.name);
    const closeDrawer = () => {
        if (launch.run?.status === 'succeeded') {
            router.reload();
        }
        onClose();
    };

    // The CLI names the fields a tool's install asks; an older CLI only sends the flag.
    const needsAdminEmail = tool.initFields
        ? tool.initFields.some((field) => field.key === 'adminEmail')
        : Boolean(tool.requiresAdminEmail);

    const defaultAdminEmail = useMemo(() => {
        if (server.account && server.account.includes('@')) {
            return server.account;
        }
        const cleanDomain = domain
            ? domain.replace(/^https?:\/\//, '').split('/')[0]
            : 'example.com';
        return `admin@${cleanDomain}`;
    }, [server.account, domain]);

    const isLocalServer = useMemo(() => isLocalServerCheck(server), [server]);

    // The tool's own choices, as the CLI describes them (an app name, whether
    // to share the Commons, "Proxied", "VPN only"...) — everything except
    // `host`/`account`, which this dialog already asks for itself above.
    // Proxied (Cloudflare) and VPN-only (NetBird) are both meaningless on a
    // local server — its host is a local-TLD domain, never a real DNS zone or
    // an internet-exposed ingress — so drop them entirely rather than offer a
    // toggle that can't work.
    const optionFields = useMemo(
        () =>
            excludeCustomEnvFields(
                (tool.initFields ?? []).filter(
                    (field) =>
                        !['host', 'account'].includes(field.role ?? 'option') &&
                        !(
                            isLocalServer &&
                            ['proxied', 'vpnOnly'].includes(field.key)
                        ),
                ),
            ),
        [tool.initFields, isLocalServer],
    );

    const [options, setOptions] = useState<NewAppAnswers>(() => {
        const answers = defaultAnswers(optionFields);

        // Cloudflare already proxies every Ingress on this zone — deploying
        // straight through DNS-only would be the surprising choice. Computed
        // once, at mount, same as every other initial value here: this
        // dialog remounts fresh each time it opens. HostPicker defaults to
        // the same ExternalDNS zone once it mounts, so this mirrors what it
        // will actually resolve to.
        const matched = knownDomains.find((d) => d.externalDns);

        // Local clusters never offer a `proxied` field at all (see
        // optionFields above) — for cloud servers, default to true only when
        // Cloudflare-managed.
        if (optionFields.some((field) => field.key === 'proxied')) {
            answers.proxied = matched?.dnsProvider === 'cloudflare';
        }

        // On dual-mode tools supporting `--no-plex` (e.g. n8n Postgres vs SQLite),
        // auto-default `--no-plex` when the server has no compatible active Plex database
        // so installing doesn't silently spin up a new DB container unless requested.
        const caps = tool.commonsCapabilities;
        const plexDbs =
            caps?.plexDatabases ??
            (caps?.databases ?? []).filter((d) => d.toLowerCase() !== 'sqlite');
        if (
            optionFields.some((field) => field.key === 'noPlex') &&
            plexDbs.length > 0 &&
            activeCommonsServices !== undefined
        ) {
            const activeSet = new Set(
                (activeCommonsServices ?? []).map((s) => s.toLowerCase()),
            );
            const hasCompatibleDb = plexDbs.some((d) =>
                activeSet.has(d.toLowerCase()),
            );
            if (!hasCompatibleDb) {
                answers.noPlex = true;
            }
        }

        return answers;
    });

    const plexDatabases = useMemo(() => {
        const caps = tool.commonsCapabilities;
        return (
            caps?.plexDatabases ??
            (caps?.databases ?? []).filter((d) => d.toLowerCase() !== 'sqlite')
        );
    }, [tool.commonsCapabilities]);

    const hasCompatiblePlexDb = useMemo(() => {
        if (!activeCommonsServices || plexDatabases.length === 0) {
            return false;
        }
        const activeSet = new Set(
            activeCommonsServices.map((s) => s.toLowerCase()),
        );
        return plexDatabases.some((d) => activeSet.has(d.toLowerCase()));
    }, [activeCommonsServices, plexDatabases]);

    const activeMatches = useMemo(() => {
        if (
            !tool.commonsCapabilities ||
            !activeCommonsServices ||
            activeCommonsServices.length === 0
        ) {
            return [];
        }
        const activeSet = new Set(
            activeCommonsServices.map((s) => s.toLowerCase()),
        );
        const matches: string[] = [];
        const caps = tool.commonsCapabilities;

        const chosenDb =
            typeof options.db === 'string'
                ? options.db.toLowerCase()
                : ((
                      tool.initFields?.find((f) => f.key === 'db')?.default as
                          | string
                          | undefined
                  )?.toLowerCase() ?? null);
        const usesSqlite = chosenDb === 'sqlite';
        const usesNoPlex = options.noPlex === true;

        if (
            !usesSqlite &&
            !usesNoPlex &&
            plexDatabases.some((d) => activeSet.has(d))
        ) {
            const dbName = plexDatabases.find((d) => activeSet.has(d));
            matches.push(
                dbName === 'postgres' || dbName === 'postgresql'
                    ? 'Plex PostgreSQL'
                    : dbName === 'mariadb'
                      ? 'Plex MariaDB'
                      : 'Plex MySQL',
            );
        }
        if (
            !usesSqlite &&
            !usesNoPlex &&
            caps.cache?.some((c) => activeSet.has(c))
        ) {
            matches.push('Valkey');
        }
        if (!usesNoPlex && caps.storage?.some((s) => activeSet.has(s))) {
            matches.push('S3 Storage');
        }
        if (caps.auth?.some((a) => activeSet.has(a))) {
            matches.push('Zitadel SSO');
        }
        if (caps.mail?.some((m) => activeSet.has(m))) {
            matches.push('Stalwart Mail');
        }
        return matches;
    }, [
        tool.commonsCapabilities,
        tool.initFields,
        activeCommonsServices,
        plexDatabases,
        options.db,
        options.noPlex,
    ]);

    const [adminEmail, setAdminEmail] = useState(defaultAdminEmail);
    const [touchedAdminEmail, setTouchedAdminEmail] = useState(false);

    useEffect(() => {
        if (!touchedAdminEmail) {
            setAdminEmail(defaultAdminEmail);
        }
    }, [defaultAdminEmail, touchedAdminEmail]);

    const ssoInstalled =
        tools.some(
            (candidate) =>
                (candidate.tool === 'sso' || candidate.tool === 'zitadel') &&
                candidate.installed,
        ) && tool.sso !== 'N/A';
    const mailInstalled =
        tools.some(
            (candidate) =>
                (candidate.tool === 'mail' || candidate.tool === 'stalwart') &&
                candidate.installed,
        ) && tool.mail !== 'N/A';

    const [slidIn, setSlidIn] = useState(false);

    useEffect(() => {
        const frame = requestAnimationFrame(() => setSlidIn(true));
        return () => cancelAnimationFrame(frame);
    }, []);

    return (
        <div
            className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
            onClick={closeDrawer}
        >
            <div
                role="dialog"
                aria-modal="true"
                className={cn(
                    'flex h-full w-full max-w-[480px] flex-col overflow-hidden bg-card shadow-2xl transition-transform duration-300 ease-out',
                    slidIn ? 'translate-x-0' : 'translate-x-full',
                )}
                onClick={(event) => event.stopPropagation()}
            >
                <div className="px-7 pt-7">
                    <div className="flex items-baseline gap-2">
                        <h2 className="text-xl font-semibold tracking-[-0.02em]">
                            {isMulti ? `Deploy ${name}` : `Install ${name}`}
                        </h2>
                        {tagline && (
                            <span className="text-sm text-muted-foreground">
                                · {tagline}
                            </span>
                        )}
                    </div>
                    <p className="mt-1.5 text-sm text-muted-foreground">
                        {isMulti
                            ? `Deploy an additional, isolated ${name} deployment on ${server.name}.`
                            : `On ${server.name}. It gets its own address under your domain.`}
                    </p>
                </div>
                {launch.run ? (
                    <ToolLaunchProgress
                        run={launch.run}
                        tool={launch.tool}
                        appName={name}
                        credentials={launch.credentials}
                        credentialsLoading={launch.credentialsLoading}
                        onClose={closeDrawer}
                        onRetry={launch.reset}
                        retryLabel="Back to settings"
                    />
                ) : (
                    <Form
                        action={store({ server: server.name, tool: tool.tool })}
                        validationTimeout={250}
                        // The redirect lands back on this page; without this the page
                        // remounts and the drawer, and its progress, disappear.
                        options={{ preserveState: true, preserveScroll: true }}
                        onSuccess={(page) => {
                            const launched = (
                                page.flash as {
                                    launched?: {
                                        run: LaunchedRun;
                                        tool: LaunchedTool;
                                    };
                                }
                            ).launched;
                            if (launched) {
                                launch.start(launched.run, launched.tool);
                            } else {
                                onClose();
                            }
                        }}
                        className="flex h-full flex-col overflow-hidden"
                    >
                        {({ errors, invalid, validate, processing }) => (
                            <>
                                <div className="flex-1 space-y-4 overflow-y-auto px-7 pt-5 pb-7">
                                    {activeMatches.length > 0 && (
                                        <div className="flex items-start gap-3 rounded-xl bg-success-soft p-3 text-xs text-success ring-1 ring-success/30 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30">
                                            <Sparkles className="mt-0.5 size-4 shrink-0 text-success dark:text-emerald-400" />
                                            <div className="space-y-0.5">
                                                <p className="font-semibold text-emerald-950 dark:text-emerald-200">
                                                    Active Commons detected:{' '}
                                                    {activeMatches.join(', ')}
                                                </p>
                                                <p className="leading-relaxed text-emerald-800/90 dark:text-emerald-300/80">
                                                    This server runs shared Plex
                                                    infrastructure. LaraKube
                                                    will connect using shared
                                                    tenant resources with zero
                                                    extra containers.
                                                </p>
                                            </div>
                                        </div>
                                    )}

                                    {options.noPlex === true &&
                                        plexDatabases.length > 0 && (
                                            <div className="flex items-start gap-3 rounded-xl bg-sky-500/10 p-3 text-xs text-sky-900 ring-1 ring-sky-500/30 dark:text-sky-200">
                                                <Sparkles className="mt-0.5 size-4 shrink-0 text-sky-600 dark:text-sky-400" />
                                                <div className="space-y-0.5">
                                                    <p className="font-semibold">
                                                        Standalone mode selected
                                                        (--no-plex)
                                                    </p>
                                                    <p className="leading-relaxed text-sky-800/90 dark:text-sky-300/80">
                                                        {hasCompatiblePlexDb
                                                            ? `Using local storage instead of the server's active ${plexDatabases.join('/')} Plex Commons.`
                                                            : `No compatible Plex database (${plexDatabases.join('/')}) detected on this server — using isolated local SQLite storage. Uncheck below to provision Plex Commons instead.`}
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                    <div>
                                        <HostPicker
                                            name="domain"
                                            value={domain}
                                            onChange={setDomain}
                                            domains={knownDomains}
                                            serverName={server.name}
                                            serverIp={server.ip ?? null}
                                            defaultSubdomain={defaultSubdomainForTool(
                                                tool,
                                                Boolean(isMulti),
                                                tools,
                                            )}
                                            isLocal={isLocalServer}
                                            checkDns
                                            label="Domain / Host Address"
                                        />
                                        {errors.domain && (
                                            <span className="mt-1 block text-xs text-destructive">
                                                {errors.domain}
                                            </span>
                                        )}
                                    </div>
                                    {needsAdminEmail && (
                                        <label className="block">
                                            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                                Admin Email
                                            </span>
                                            <input
                                                type="email"
                                                name="admin_email"
                                                value={adminEmail}
                                                onChange={(event) => {
                                                    setTouchedAdminEmail(true);
                                                    setAdminEmail(
                                                        event.target.value.trim(),
                                                    );
                                                }}
                                                onBlur={() =>
                                                    validate('admin_email')
                                                }
                                                placeholder={`e.g. admin@${domain || 'example.com'}`}
                                                spellCheck={false}
                                                required
                                                className={`w-full rounded-lg border-0 px-3 py-2 font-mono text-sm ring-1 outline-none placeholder:text-muted-foreground focus:ring-2 ${
                                                    invalid('admin_email')
                                                        ? 'ring-destructive focus:ring-destructive'
                                                        : 'ring-border focus:ring-primary'
                                                }`}
                                            />
                                            {errors.admin_email ? (
                                                <span className="mt-1 block text-xs text-destructive">
                                                    {errors.admin_email}
                                                </span>
                                            ) : (
                                                <span className="mt-1 block text-xs text-muted-foreground">
                                                    Primary administrator
                                                    account for {name}.
                                                </span>
                                            )}
                                        </label>
                                    )}
                                    <CustomEnvFields
                                        fields={tool.initFields ?? []}
                                        answers={options}
                                        onChange={setOptions}
                                    />
                                    {optionFields.length > 0 && (
                                        <div className="space-y-4">
                                            <FrameworkFields
                                                fields={optionFields}
                                                answers={options}
                                                errors={
                                                    errors as Record<
                                                        string,
                                                        string
                                                    >
                                                }
                                                errorPrefix="options"
                                                onChange={setOptions}
                                            />
                                        </div>
                                    )}
                                    {Object.entries(options).flatMap(
                                        ([key, value]) =>
                                            (Array.isArray(value)
                                                ? value
                                                : [value]
                                            )
                                                .filter(
                                                    (item) =>
                                                        item !== null &&
                                                        item !== '' &&
                                                        item !== false,
                                                )
                                                .map((item, index) => (
                                                    <input
                                                        key={`${key}-${index}`}
                                                        type="hidden"
                                                        name={
                                                            Array.isArray(value)
                                                                ? `options[${key}][]`
                                                                : `options[${key}]`
                                                        }
                                                        value={
                                                            item === true
                                                                ? '1'
                                                                : String(item)
                                                        }
                                                    />
                                                )),
                                    )}
                                    {ssoInstalled && (
                                        <Checkbox
                                            name="wire_sso"
                                            label="Sign in with SSO (it's installed on this server)"
                                        />
                                    )}
                                    {mailInstalled && (
                                        <Checkbox
                                            name="wire_mail"
                                            label="Send email through Mail (it's installed on this server)"
                                        />
                                    )}
                                    <Checkbox
                                        name="confirm_commons_restart"
                                        label="Allow shared Commons services (e.g. Valkey) to restart if required"
                                    />
                                </div>
                                <div className="flex items-center justify-end gap-2.5 border-t border-border px-7 py-4">
                                    <Button
                                        variant="secondary"
                                        onClick={onClose}
                                    >
                                        <XCircle className="size-4" />
                                        Cancel
                                    </Button>
                                    <Button
                                        type="submit"
                                        disabled={processing || domain === ''}
                                    >
                                        <Download className="size-4" />
                                        {processing
                                            ? 'Starting…'
                                            : isMulti
                                              ? `Deploy ${name}`
                                              : `Install ${name}`}
                                    </Button>
                                </div>
                            </>
                        )}
                    </Form>
                )}
            </div>
        </div>
    );
}

function Checkbox({ name, label }: { name: string; label: string }) {
    return (
        <label className="flex items-center gap-2.5 text-sm">
            <input
                type="checkbox"
                name={name}
                value="1"
                defaultChecked
                className="size-4 accent-primary"
            />
            {label}
        </label>
    );
}

function Loading({ server }: { server: string }) {
    return (
        <div>
            <p className="mb-3 text-sm text-muted-foreground">
                Checking what's installed on {server}. This can take up to a
                minute the first time.
            </p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
                {Array.from({ length: 9 }, (_, index) => (
                    <div
                        key={index}
                        className="h-20 animate-pulse rounded-xl bg-card ring-1 ring-border"
                    />
                ))}
            </div>
        </div>
    );
}
