import {
    Deferred,
    Form,
    Head,
    Link,
    router,
    useForm,
    usePage,
    usePoll,
} from '@inertiajs/react';
import type { FormEvent, ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
    HardDriveUpload,
    Eye,
    EyeOff,
    Trash2,
    Play,
    ExternalLink,
    Plus,
    ArrowRight,
    Laptop,
    Cloud,
    X,
    XCircle,
    RotateCw,
    Share2,
    Unplug,
    Key,
    ArrowUpCircle,
    Square,
    SquareTerminal,
    PowerOff,
    Save,
    Network,
    HeartPulse,
    Globe,
    Server as ServerIcon,
    Database,
    SlidersHorizontal,
} from 'lucide-react';
import { SiGithub, SiGitlab, SiForgejo } from '@icons-pack/react-simple-icons';
import LiveDot from '@/components/live-dot';
import {
    LiveReloadRow,
    type LiveReloadState,
    reloadedTargets,
    useLiveReload,
} from '@/components/live-reload';
import Button, { buttonClass } from '@/components/button';
import CopyButton from '@/components/copy-button';
import EnvironmentSettingsDrawer, {
    LinkServerForm,
    HostForm,
    CiPipelineForm,
    type EnvironmentSettingsDrawerSection,
    type ReadyServer,
} from '@/components/environment-settings-drawer';
import HostPicker from '@/components/host-picker';
import DomainStatusPills from '@/components/domain-status-pills';
import { useRightDrawerOpen } from '@/lib/right-drawer-open';
import BackingServicesCard from '@/components/backing-services-card';
import ConnectStorageModal from '@/components/connect-storage-modal';
import BackingServicesPicker, {
    eligibleBackingServices,
    promptableHostServices,
} from '@/components/backing-services-picker';
import ProjectConnectCard from '@/components/project-connect-card';
import WorkloadScalingCard from '@/components/workload-scaling-card';
import WorkloadsPodsCard, {
    WorkloadsPodsCardSkeleton,
} from '@/components/workloads-pods-card';
import ProjectFeaturesCard from '@/components/project-features-card';
import EnvironmentSecretsCard from '@/components/environment-secrets-card';
import MergedLogsPanel from '@/components/merged-logs-panel';
import ProjectTerminalCard, {
    type ProjectRun,
} from '@/components/project-terminal-card';
import RecentRunsCard, { type RecentRun } from '@/components/recent-runs-card';
import PhpExtensionsCard from '@/components/php-extensions-card';
import Sparkline from '@/components/metrics/sparkline';
import Card from '@/components/card';
import FrameworkBadge from '@/components/framework-badge';
import ProviderLogo from '@/components/provider-logo';
import Redactable from '@/components/redactable';
import EditorMenu from '@/components/editor-menu';
import FrameworkFields, {
    defaultAnswers,
    reconcile,
} from '@/components/framework-fields';
import PageHeader from '@/components/page-header';
import SelectMenu from '@/components/select-menu';
import StatusPill from '@/components/status-pill';
import { cn } from '@/lib/utils';
import QrCodePopover from '@/components/qr-code-popover';
import { ExternalLinkButton } from '@/lib/open-external';
import {
    deploy,
    destroy,
    down,
    folder as showFolder,
    index,
    init,
    k9s as launchK9s,
    link,
    reload as reloadLifecycle,
    removeEnvironment,
    destroyEnvironment,
    retry,
    start as startLifecycle,
    stop as stopLifecycle,
    tld as setProjectTld,
    up,
} from '@/routes/projects';
import {
    up as previewUpRoute,
    down as previewDownRoute,
} from '@/routes/projects/preview';
import { join as joinPlex, leave as leavePlex } from '@/routes/projects/plex';
import { show as showRun } from '@/routes/runs';
import { create as createServer, show as showServer } from '@/routes/servers';
import { providerLabels } from '@/types/larakube';
import type {
    BackingServices,
    CompanionApp,
    CompanionCredential,
    DeployMetrics,
    HealthMetrics,
    NewAppAnswers,
    NewAppQuestion,
    PodInfo,
    PodMetrics,
    Project,
    ProjectEnvironment,
    RunStatus,
    Server,
    ServerDomain,
} from '@/types/larakube';
import { useRunReload } from '@/lib/native-events';

const STATIC = ['vite', 'astro', 'docusaurus'];

const PROJECT_TABS = [
    { key: 'overview', label: 'Overview', localOnly: false },
    { key: 'logs', label: 'Logs', localOnly: false },
    { key: 'variables', label: 'Environment Variables', localOnly: false },
    { key: 'configuration', label: 'Configuration', localOnly: false },
    { key: 'settings', label: 'Settings', localOnly: false },
] as const;

type ProjectTab = (typeof PROJECT_TABS)[number]['key'];

/** The tab named in `?tab=`, so a reload or a shared link opens the same one. */
function initialProjectTab(pageUrl: string): ProjectTab {
    const requested = new URL(pageUrl, 'http://localhost').searchParams.get(
        'tab',
    );

    return PROJECT_TABS.some((tab) => tab.key === requested)
        ? (requested as ProjectTab)
        : 'overview';
}

/** The environment named in `?env=`, falling back to `local` when absent or unknown. */
function initialProjectEnv(pageUrl: string, project: Project): string {
    const requested = new URL(pageUrl, 'http://localhost').searchParams.get(
        'env',
    );
    if (!requested || requested === 'local') {
        return 'local';
    }

    const hasCloudEnv = Object.values(project.environments ?? {}).some(
        (env) => !env.isLocal && env.name === requested,
    );

    return hasCloudEnv ? requested : 'local';
}

type Editor = { slug: string; label: string; category?: 'editor' | 'agent' };

export function resolveServerProvider(
    serverName?: string | null,
    serverProvider?: string | null,
    readyServers: ReadyServer[] = [],
): string | null {
    if (serverProvider) return serverProvider;
    if (!serverName) return null;
    const found = readyServers.find((s) => s.name === serverName);
    if (found?.provider) return found.provider;
    const lower = serverName.toLowerCase();
    if (lower.includes('gcp') || lower.includes('google')) return 'gcp';
    if (lower.includes('do') || lower.includes('digitalocean')) return 'do';
    if (lower.includes('hetzner')) return 'hetzner';
    if (lower.includes('aws') || lower.includes('amazon')) return 'aws';
    return null;
}

export default function ShowProject({
    project,
    server,
    frameworks,
    phpVersions,
    runs,
    latestRun,
    scaffold,
    editors,
    defaultEditor,
    wizardFrameworks,
    email,
    laravelOptions,
    readyServers,
    backing,
    healthMetrics,
    podMetrics,
    deployMetrics,
    domains,
    companions,
    companionCredentials,
    k9sInstalled = false,
    pods,
}: {
    project: Project;
    server: Server | null;
    frameworks: Record<string, string>;
    phpVersions?: { value: string; label: string }[];
    runs: RecentRun[];
    latestRun: ProjectRun | null;
    scaffold: { id: number; status: RunStatus; canRetry: boolean } | null;
    editors: Editor[];
    defaultEditor?: string;
    wizardFrameworks: string[];
    email: string;
    laravelOptions?: NewAppQuestion[] | null;
    readyServers: ReadyServer[];
    backing?: Record<string, BackingServices | null>;
    healthMetrics?: Record<string, HealthMetrics | null> | null;
    podMetrics?: Record<string, PodMetrics | null>;
    deployMetrics?: Record<string, DeployMetrics | null> | null;
    domains?: Record<string, ServerDomain[]> | null;
    companions?: CompanionApp[] | null;
    companionCredentials?: CompanionCredential[] | null;
    localTld?: string;
    k9sInstalled?: boolean;
    pods?: Record<string, PodInfo[]>;
}) {
    const [k9sModalOpen, setK9sModalOpen] = useState(false);
    const [launchingK9s, setLaunchingK9s] = useState(false);

    const handleOpenK9s = (env: string) => {
        if (!k9sInstalled) {
            setK9sModalOpen(true);
            return;
        }

        setLaunchingK9s(true);
        router.post(
            launchK9s(project.id).url,
            { environment: env },
            {
                preserveScroll: true,
                preserveState: true,
                onFinish: () => setLaunchingK9s(false),
            },
        );
    };
    const isRunning =
        runs.some((r) => r.status === 'running') ||
        latestRun?.status === 'running';

    useRunReload(
        ['runs', 'latestRun', 'project', 'server', 'pods'],
        (run) => run.project === project.id,
    );

    const { start, stop } = usePoll(
        1000,
        { only: ['runs', 'latestRun', 'project', 'server', 'pods'] },
        { autoStart: isRunning },
    );

    useEffect(() => {
        if (isRunning) {
            start();
        } else {
            stop();
        }
    }, [isRunning, start, stop]);

    // Cloud environments: non-local environments configured in the project
    const cloudEnvs = useMemo(
        () =>
            Object.values(project.environments ?? {}).filter((e) => !e.isLocal),
        [project.environments],
    );

    const { url: pageUrl } = usePage();

    // Primary environment switcher state: 'local' | '<cloud-env-name>'
    const [activeEnv, setActiveEnv] = useState<string>(() =>
        initialProjectEnv(pageUrl, project),
    );
    const liveReload = useLiveReload(
        project.id,
        Boolean(project.initialized) && activeEnv === 'local',
    );
    const [tab, setTab] = useState<ProjectTab>(() =>
        initialProjectTab(pageUrl),
    );
    const [deployModalOpen, setDeployModalOpen] = useState(false);
    const [addEnvModalOpen, setAddEnvModalOpen] = useState(false);
    const [removeEnvTarget, setRemoveEnvTarget] = useState<string | null>(null);
    const [settingsSection, setSettingsSection] =
        useState<EnvironmentSettingsDrawerSection | null>(null);

    function selectTab(next: ProjectTab) {
        setTab(next);
        const url = new URL(window.location.href);
        url.searchParams.set('tab', next);
        window.history.replaceState(window.history.state, '', url);
    }

    function handleSelectEnv(nextEnv: string) {
        setActiveEnv(nextEnv);
        const url = new URL(window.location.href);
        url.searchParams.set('env', nextEnv);
        window.history.replaceState(window.history.state, '', url);
    }

    const visibleTabs = PROJECT_TABS.filter(
        (item) => !item.localOnly || activeEnv === 'local',
    );
    const activeTab: ProjectTab = tab;

    // Active cloud environment config when viewing cloud tabs
    const activeCloudEnvName =
        activeEnv === 'local'
            ? (cloudEnvs[0]?.name ?? 'production')
            : activeEnv;

    const activeEnvConfig = useMemo<ProjectEnvironment>(() => {
        if (activeEnv === 'local') {
            return (
                project.environments?.['local'] ?? {
                    name: 'local',
                    isLocal: true,
                    webHost: `${project.name}.${project.effectiveTld || project.localTld || project.globalTld || 'kube'}`,
                    serverIp: null,
                    serverName: 'Local Dev Cluster',
                    plex: project.environments?.['local']?.plex ?? [],
                    managed: [],
                }
            );
        }
        return (
            project.environments?.[activeEnv] ?? {
                name: activeEnv,
                isLocal: false,
                webHost: activeEnv === 'production' ? project.webHost : null,
                serverIp: server?.ip ?? null,
                serverName: server?.name ?? null,
                plex: [],
                managed: [],
            }
        );
    }, [activeEnv, project, server]);

    const activeServer = useMemo(() => {
        if (activeEnv === 'local') return null;
        if (activeEnvConfig?.serverName) {
            const found = readyServers.find(
                (s) => s.name === activeEnvConfig.serverName,
            );
            if (found) return found;
        }
        if (activeEnvConfig?.serverIp) {
            const found = readyServers.find(
                (s) => s.ip === activeEnvConfig.serverIp,
            );
            if (found) return found;
            return {
                name: activeEnvConfig.serverName ?? activeEnvConfig.serverIp,
                ip: activeEnvConfig.serverIp,
                provider: activeEnvConfig.serverProvider ?? null,
            };
        }
        if (activeEnv === 'production' && server) {
            return server;
        }
        return null;
    }, [activeEnvConfig, activeEnv, server, readyServers]);

    const activeServerProvider = useMemo(
        () =>
            resolveServerProvider(
                activeServer?.name,
                (activeServer && 'provider' in activeServer
                    ? activeServer.provider
                    : null) ?? activeEnvConfig?.serverProvider,
                readyServers,
            ),
        [activeServer, activeEnvConfig, readyServers],
    );

    const activeHost =
        activeEnvConfig?.webHost ??
        (activeEnv === 'production' ? project.webHost : null);

    return (
        <>
            <Head title={project.name} />
            <Link
                href={index().url}
                preserveScroll
                className="mb-3 inline-block text-xs text-muted-foreground hover:text-foreground"
            >
                ← Projects
            </Link>
            <PageHeader
                title={project.name}
                badge={
                    project.framework ? (
                        <FrameworkBadge slug={project.framework} />
                    ) : undefined
                }
                meta={
                    <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                        <span
                            className="max-w-md truncate"
                            title={project.path}
                        >
                            {project.path}
                        </span>
                        <CopyButton
                            value={project.path}
                            label=""
                            copiedLabel=""
                            size="xs"
                            variant="ghost"
                            className="h-5 w-5 p-0 text-muted-foreground hover:text-foreground"
                            title="Copy path"
                        />
                    </div>
                }
                actions={
                    <div className="flex items-center gap-2.5">
                        {project.exists && (
                            <ProjectTabAndEnvBar
                                part="env"
                                project={project}
                                visibleTabs={visibleTabs}
                                activeTab={activeTab}
                                onSelectTab={selectTab}
                                activeEnv={activeEnv}
                                onSelectEnv={handleSelectEnv}
                                cloudEnvs={cloudEnvs}
                                readyServers={readyServers}
                                onAddEnv={() => setAddEnvModalOpen(true)}
                                onRemoveEnv={setRemoveEnvTarget}
                                runs={runs}
                            />
                        )}
                        {project.exists && (
                            <EditorMenu
                                project={project}
                                editors={editors}
                                folderUrl={showFolder(project.id).url}
                                defaultEditor={defaultEditor}
                            />
                        )}
                    </div>
                }
            />

            {!project.exists && scaffold?.status === 'running' ? (
                <div className="grid items-start gap-6 lg:grid-cols-12">
                    <div className="lg:col-span-5">
                        <Card>
                            <div className="flex items-center gap-2.5">
                                <LiveDot />
                                <p className="text-sm font-semibold text-foreground">
                                    Creating application…
                                </p>
                            </div>
                            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                                LaraKube is provisioning your app container and
                                installing dependencies. Live terminal output is
                                streaming on the right.
                            </p>
                        </Card>
                    </div>
                    <div className="lg:col-span-7">
                        {latestRun && <ProjectTerminalCard run={latestRun} />}
                    </div>
                </div>
            ) : !project.exists ? (
                <Card tone="error">
                    <p className="text-sm">
                        {scaffold
                            ? "This app couldn't be created. "
                            : 'This folder no longer exists. Remove the project, or move the folder back.'}
                        {scaffold && (
                            <Link
                                href={showRun(scaffold.id).url}
                                className="font-medium underline"
                            >
                                See what went wrong
                            </Link>
                        )}
                    </p>
                    <div className="mt-3 flex items-center gap-2.5">
                        {scaffold?.canRetry && (
                            <Link
                                href={retry(project.id).url}
                                method="post"
                                as="button"
                                className={buttonClass('primary', 'sm')}
                            >
                                <RotateCw className="size-3.5" />
                                <span>Try again</span>
                            </Link>
                        )}
                        <Link
                            href={destroy(project.id).url}
                            method="delete"
                            as="button"
                            className={buttonClass('secondary', 'sm')}
                        >
                            <Trash2 className="size-3.5" />
                            <span>Remove</span>
                        </Link>
                    </div>
                </Card>
            ) : (
                <div className="space-y-5">
                    {/* Unified Section Tabs + Environment Dropdown Bar */}
                    <ProjectTabAndEnvBar
                        part="tabs"
                        project={project}
                        visibleTabs={visibleTabs}
                        activeTab={activeTab}
                        onSelectTab={selectTab}
                        activeEnv={activeEnv}
                        onSelectEnv={handleSelectEnv}
                        cloudEnvs={cloudEnvs}
                        readyServers={readyServers}
                        onAddEnv={() => setAddEnvModalOpen(true)}
                        onRemoveEnv={setRemoveEnvTarget}
                        runs={runs}
                    />

                    {activeTab === 'overview' && (
                        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_360px]">
                            {/* Main Column (Left): Segregated by Environment */}
                            <div className="flex flex-col gap-5">
                                {activeEnv === 'local' ? (
                                    <>
                                        {project.initialized ? (
                                            <LocalClusterCard
                                                project={project}
                                                runs={runs}
                                                liveReload={liveReload}
                                                pods={pods?.local ?? []}
                                                healthMetrics={
                                                    healthMetrics?.local ?? null
                                                }
                                                podMetrics={
                                                    podMetrics?.local ?? null
                                                }
                                            />
                                        ) : (
                                            <Card
                                                label="Not set up for LaraKube yet"
                                                tone="warn"
                                            >
                                                <p className="mb-3 text-xs text-muted-foreground">
                                                    This folder was added as-is
                                                    — LaraKube hasn&apos;t
                                                    initialized it. Set it up to
                                                    get the local cluster,
                                                    backing services, and
                                                    secrets management for this
                                                    project.
                                                </p>
                                                <InitForm
                                                    project={project}
                                                    frameworks={frameworks}
                                                    wizardFrameworks={
                                                        wizardFrameworks
                                                    }
                                                    email={email}
                                                    laravelOptions={
                                                        laravelOptions
                                                    }
                                                />
                                                <InitStatus
                                                    latestRun={latestRun}
                                                />
                                            </Card>
                                        )}

                                        {project.initialized && (
                                            <Deferred
                                                data="pods"
                                                fallback={
                                                    <WorkloadsPodsCardSkeleton />
                                                }
                                            >
                                                <WorkloadsPodsCard
                                                    project={project}
                                                    activeEnv="local"
                                                    reloadedTargets={reloadedTargets(
                                                        liveReload.state,
                                                    )}
                                                    pods={pods?.local ?? []}
                                                    runs={runs}
                                                    k9sInstalled={k9sInstalled}
                                                    onOpenK9s={() =>
                                                        handleOpenK9s('local')
                                                    }
                                                    launchingK9s={launchingK9s}
                                                />
                                            </Deferred>
                                        )}

                                        {project.initialized && (
                                            <EnvironmentBackingServicesCard
                                                key={activeEnv}
                                                project={project}
                                                currentEnv={activeEnvConfig}
                                                services={backing?.[activeEnv]}
                                            />
                                        )}

                                        {project.initialized && (
                                            <Deferred
                                                data="companions"
                                                fallback={
                                                    <div className="h-24 animate-pulse rounded-xl bg-muted/50 ring-1 ring-border" />
                                                }
                                            >
                                                <ProjectConnectCard
                                                    project={project}
                                                    companions={companions}
                                                    companionCredentials={
                                                        companionCredentials
                                                    }
                                                />
                                            </Deferred>
                                        )}
                                    </>
                                ) : (
                                    <>
                                        <CloudEnvironmentOverviewCard
                                            project={project}
                                            activeEnv={activeEnv}
                                            activeEnvConfig={activeEnvConfig}
                                            activeServer={activeServer}
                                            activeServerProvider={
                                                activeServerProvider
                                            }
                                            activeHost={activeHost}
                                            readyServers={readyServers}
                                            runs={runs}
                                            pods={pods?.[activeEnv] ?? []}
                                            domains={
                                                domains?.[activeEnv] ?? null
                                            }
                                            onOpenDeploy={() =>
                                                setDeployModalOpen(true)
                                            }
                                            onOpenCi={() =>
                                                setDeployModalOpen(true)
                                            }
                                            onOpenSettings={(section) =>
                                                setSettingsSection(section)
                                            }
                                        />

                                        <Deferred
                                            data="pods"
                                            fallback={
                                                <WorkloadsPodsCardSkeleton />
                                            }
                                        >
                                            <WorkloadsPodsCard
                                                project={project}
                                                activeEnv={activeEnv}
                                                pods={pods?.[activeEnv] ?? []}
                                                runs={runs}
                                                serverName={activeServer?.name}
                                                k9sInstalled={k9sInstalled}
                                                onOpenK9s={() =>
                                                    handleOpenK9s(activeEnv)
                                                }
                                                launchingK9s={launchingK9s}
                                            />
                                        </Deferred>

                                        <Deferred
                                            data={[
                                                'healthMetrics',
                                                'podMetrics',
                                                'deployMetrics',
                                            ]}
                                            fallback={
                                                <Card
                                                    label={`App Health & Telemetry · ${activeEnv.toUpperCase()}`}
                                                >
                                                    <div className="animate-pulse p-4 text-xs text-muted-foreground">
                                                        Loading workload
                                                        telemetry…
                                                    </div>
                                                </Card>
                                            }
                                        >
                                            <AppPerformanceMetricsCard
                                                activeEnv={activeEnv}
                                                healthMetrics={healthMetrics}
                                                podMetrics={podMetrics}
                                                deployMetrics={deployMetrics}
                                            />
                                        </Deferred>

                                        <EnvironmentBackingServicesCard
                                            key={activeEnv}
                                            project={project}
                                            currentEnv={activeEnvConfig}
                                            services={backing?.[activeEnv]}
                                            onConfigureServices={() =>
                                                setSettingsSection('services')
                                            }
                                        />
                                    </>
                                )}
                            </div>

                            {/* Sidebar Column (Right): Activity */}
                            <div className="flex flex-col gap-5">
                                <RecentRunsCard
                                    runs={runs}
                                    activeEnv={activeEnv}
                                />
                            </div>
                        </div>
                    )}

                    {activeTab === 'logs' && (
                        <div className="mt-6">
                            <MergedLogsPanel
                                key={activeEnv}
                                endpoint={`/projects/${project.id}/logs`}
                                params={{ environment: activeEnv }}
                                allLabel="All services"
                                failure="Could not read this project’s logs."
                            />
                        </div>
                    )}

                    {activeTab === 'variables' &&
                        (activeEnv === 'local' && !project.initialized ? (
                            <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                                Set this project up for LaraKube on the
                                Configuration tab first; its environment
                                variables appear here afterwards.
                            </p>
                        ) : (
                            <EnvironmentSecretsCard
                                project={project}
                                activeEnv={activeEnv}
                                activeEnvConfig={activeEnvConfig}
                                refreshKey={
                                    latestRun
                                        ? `${latestRun.id}:${latestRun.status}`
                                        : null
                                }
                                onOpenPipelineSettings={
                                    activeEnv !== 'local'
                                        ? () => setSettingsSection('pipeline')
                                        : undefined
                                }
                            />
                        ))}

                    {activeTab === 'configuration' && (
                        <div className="space-y-5">
                            {activeEnv === 'local' && !project.initialized ? (
                                <Card
                                    label="Not set up for LaraKube yet"
                                    tone="warn"
                                >
                                    <p className="mb-3 text-xs text-muted-foreground">
                                        This folder was added as-is — LaraKube
                                        hasn&apos;t initialized it. Set it up to
                                        get the local cluster, backing services,
                                        and secrets management for this project.
                                    </p>
                                    <InitForm
                                        project={project}
                                        frameworks={frameworks}
                                        wizardFrameworks={wizardFrameworks}
                                        email={email}
                                        laravelOptions={laravelOptions}
                                    />
                                    <InitStatus latestRun={latestRun} />
                                </Card>
                            ) : null}

                            {(project.initialized || activeEnv !== 'local') &&
                                (project.framework === 'laravel' ||
                                Boolean(project.phpVersion) ? (
                                    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_360px]">
                                        <div className="flex flex-col gap-5">
                                            <ProjectFeaturesCard
                                                project={project}
                                                currentEnv={activeEnvConfig}
                                                environment={activeEnv}
                                                pods={pods?.[activeEnv] ?? []}
                                            />
                                            <WorkloadScalingCard
                                                project={project}
                                                activeEnv={activeEnv}
                                                activeEnvConfig={
                                                    activeEnvConfig
                                                }
                                            />
                                        </div>

                                        <div className="flex flex-col gap-5">
                                            <PhpExtensionsCard
                                                project={project}
                                                activeEnv={activeEnv}
                                                phpVersions={phpVersions}
                                            />
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-5">
                                        <ProjectFeaturesCard
                                            project={project}
                                            currentEnv={activeEnvConfig}
                                            environment={activeEnv}
                                            pods={pods?.[activeEnv] ?? []}
                                        />
                                        <WorkloadScalingCard
                                            project={project}
                                            activeEnv={activeEnv}
                                            activeEnvConfig={activeEnvConfig}
                                        />
                                    </div>
                                ))}
                        </div>
                    )}

                    {activeTab === 'settings' && (
                        <ProjectSettingsCard project={project} />
                    )}

                    {/* Deploy Modal Popup */}
                    <DeployDialog
                        open={deployModalOpen}
                        onClose={() => setDeployModalOpen(false)}
                        project={project}
                        server={server}
                        activeEnv={activeCloudEnvName}
                        activeEnvConfig={activeEnvConfig}
                        activeServer={activeServer}
                        activeServerProvider={activeServerProvider}
                        activeHost={activeHost}
                        frameworks={frameworks}
                        runs={runs}
                        latestRun={latestRun}
                        wizardFrameworks={wizardFrameworks}
                        email={email}
                        laravelOptions={laravelOptions}
                        readyServers={readyServers}
                        domains={domains?.[activeCloudEnvName] ?? null}
                    />

                    {/* Add Environment Modal Popup */}
                    <AddEnvironmentDialog
                        open={addEnvModalOpen}
                        onClose={() => setAddEnvModalOpen(false)}
                        project={project}
                        readyServers={readyServers}
                        onCreated={(newEnv) => {
                            handleSelectEnv(newEnv);
                            // Carry straight on to the next step: CI/CD and the env file.
                            setSettingsSection('pipeline');
                        }}
                    />

                    {/* Remove Environment Modal Popup */}
                    <RemoveEnvironmentDialog
                        environment={removeEnvTarget}
                        onClose={() => setRemoveEnvTarget(null)}
                        project={project}
                        onRemoved={() => handleSelectEnv('local')}
                    />

                    {/* Environment Settings Drawer (available across Overview & Configuration tabs) */}
                    {activeEnv !== 'local' && (
                        <EnvironmentSettingsDrawer
                            isOpen={settingsSection !== null}
                            onClose={() => setSettingsSection(null)}
                            project={project}
                            environment={activeEnv}
                            activeServer={activeServer}
                            readyServers={readyServers}
                            activeHost={activeHost}
                            domains={domains?.[activeEnv] ?? null}
                            activeCi={
                                activeEnvConfig?.ci ??
                                project.environments?.[activeEnv]?.ci
                            }
                            activePlex={activeEnvConfig?.plex ?? []}
                            activeManaged={activeEnvConfig?.managed ?? []}
                            initialSection={settingsSection}
                        />
                    )}

                    {/* K9s Recommendation Modal Popup */}
                    {k9sModalOpen && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
                            <div className="w-full max-w-md rounded-xl bg-card p-6 shadow-xl ring-1 ring-border">
                                <div className="flex items-start justify-between gap-4">
                                    <div className="flex items-center gap-3">
                                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                                            <SquareTerminal className="size-5" />
                                        </div>
                                        <div>
                                            <h3 className="text-base font-semibold text-foreground">
                                                Real-time Pod Observability
                                            </h3>
                                            <p className="text-xs text-muted-foreground">
                                                Monitor workloads, restarts &
                                                pod logs
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setK9sModalOpen(false)}
                                        className="cursor-pointer text-muted-foreground hover:text-foreground"
                                    >
                                        <X className="size-4" />
                                    </button>
                                </div>

                                <div className="mt-4 rounded-xl border border-border bg-muted/60 p-3.5 text-xs leading-relaxed text-muted-foreground">
                                    <p>
                                        Hey, for a much better debugging and
                                        observability experience, we recommend
                                        installing{' '}
                                        <strong className="font-semibold text-foreground">
                                            k9s
                                        </strong>
                                        .
                                    </p>
                                    <p className="mt-2">
                                        It gives you a live terminal view of all
                                        running pods, instant crash detection,
                                        container restarts, and streaming logs
                                        for{' '}
                                        <code className="rounded bg-border/60 px-1 py-0.5 font-mono text-xs text-foreground">
                                            {project.name}-{activeEnv}
                                        </code>
                                        .
                                    </p>
                                </div>

                                <div className="mt-5 flex items-center justify-end gap-2.5">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setK9sModalOpen(false)}
                                    >
                                        <XCircle className="size-3.5" />
                                        <span>Close</span>
                                    </Button>
                                    <Link
                                        href="/readiness?highlight=k9s"
                                        className={buttonClass(
                                            'primary',
                                            'sm',
                                            'gap-1.5',
                                        )}
                                    >
                                        <ArrowRight className="size-3.5" />
                                        <span>Install k9s in Setup</span>
                                    </Link>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </>
    );
}

/** The section tablist (part "tabs") or the environment picker (part "env"), from one set of props. */
function ProjectTabAndEnvBar({
    part,
    project,
    visibleTabs,
    activeTab,
    onSelectTab,
    activeEnv,
    onSelectEnv,
    cloudEnvs,
    readyServers,
    onAddEnv,
    onRemoveEnv,
    runs,
}: {
    project: Project;
    visibleTabs: ReadonlyArray<{
        key: ProjectTab;
        label: string;
        localOnly: boolean;
    }>;
    activeTab: ProjectTab;
    onSelectTab: (tab: ProjectTab) => void;
    activeEnv: string;
    onSelectEnv: (env: string) => void;
    cloudEnvs: ProjectEnvironment[];
    readyServers: ReadyServer[];
    onAddEnv: () => void;
    onRemoveEnv: (env: string) => void;
    runs: RecentRun[];
    part: 'tabs' | 'env';
}) {
    const [menuVersion, setMenuVersion] = useState(0);
    const isLocalActive = activeEnv === 'local';
    const isLocalRunning = runs.some(
        (r) =>
            [
                'up-project',
                'down-project',
                'start-project',
                'stop-project',
            ].includes(r.kind ?? '') && r.status === 'running',
    );

    const activeDeploy = runs.find(
        (r) =>
            r.kind === 'deploy-app' &&
            r.status === 'running' &&
            (r.label.includes(`(${activeEnv})`) ||
                (!r.label.includes('(') && activeEnv === 'production')),
    );

    const localHost =
        project.environments?.['local']?.webHost ??
        `${project.name}.${project.effectiveTld || project.localTld || project.globalTld || 'kube'}`;

    const envOptions = [
        {
            value: 'local',
            label: 'Local Dev',
            icon: <Laptop className="size-3.5 shrink-0 text-primary" />,
            badge: isLocalRunning ? <LiveDot /> : undefined,
            description: localHost,
        },
        ...cloudEnvs.map((env) => {
            const isDeploying = runs.some(
                (r) =>
                    r.kind === 'deploy-app' &&
                    r.status === 'running' &&
                    (r.label.includes(`(${env.name})`) ||
                        (!r.label.includes('(') && env.name === 'production')),
            );
            const serverProvider = resolveServerProvider(
                env.serverName,
                env.serverProvider,
                readyServers,
            );

            return {
                value: env.name,
                label: <span>{env.name}</span>,
                icon: serverProvider ? (
                    <ProviderLogo
                        provider={serverProvider}
                        size="xs"
                        className="size-4 rounded-sm border-0 p-0 shadow-none"
                    />
                ) : (
                    <Cloud className="size-3.5 shrink-0 text-sky-500" />
                ),
                badge: isDeploying ? <LiveDot /> : undefined,
                description: [env.serverName, env.webHost ?? 'No domain yet']
                    .filter(Boolean)
                    .join(' · '),
            };
        }),
    ];

    if (part === 'env') {
        return (
            <div className="flex items-center gap-2">
                {!isLocalActive && activeDeploy && (
                    <StatusPill tone="busy">
                        {`Deploying (${activeEnv})`}
                    </StatusPill>
                )}

                <SelectMenu
                    key={menuVersion}
                    value={activeEnv}
                    onChange={onSelectEnv}
                    align="right"
                    panelLabel="Project Environments"
                    aria-label="Select project environment"
                    triggerClassName="min-w-44"
                    options={envOptions}
                    footer={
                        <div className="flex flex-col gap-0.5">
                            <button
                                type="button"
                                onClick={() => {
                                    setMenuVersion((v) => v + 1);
                                    onAddEnv();
                                }}
                                className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-primary transition hover:bg-primary/10"
                            >
                                <Plus className="size-3.5 shrink-0" />
                                <span>Create new environment…</span>
                            </button>
                            {!isLocalActive && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setMenuVersion((v) => v + 1);
                                        onRemoveEnv(activeEnv);
                                    }}
                                    className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-destructive transition hover:bg-destructive/10"
                                >
                                    <Trash2 className="size-3.5 shrink-0" />
                                    <span>Remove {activeEnv} environment…</span>
                                </button>
                            )}
                        </div>
                    }
                />
            </div>
        );
    }

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border">
            {/* Section Tabs (Left) */}
            <div
                role="tablist"
                aria-label={`${project.name} sections`}
                className="flex gap-1"
            >
                {visibleTabs.map((item) => (
                    <button
                        key={item.key}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === item.key}
                        onClick={() => onSelectTab(item.key)}
                        className={cn(
                            '-mb-px cursor-pointer border-b-2 px-3 py-2.5 text-sm font-medium transition',
                            activeTab === item.key
                                ? 'border-foreground text-foreground'
                                : 'border-transparent text-muted-foreground hover:text-foreground',
                        )}
                    >
                        {item.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

/** Focused dashboard card for a cloud environment (e.g. Staging, Production) */
function CloudEnvironmentOverviewCard({
    project,
    activeEnv,
    activeEnvConfig,
    activeServer,
    activeServerProvider: propProvider,
    activeHost,
    readyServers,
    runs,
    pods = [],
    domains,
    onOpenDeploy,
    onOpenCi: _onOpenCi,
    onOpenSettings,
}: {
    project: Project;
    activeEnv: string;
    activeEnvConfig?: ProjectEnvironment;
    activeServer: ReadyServer | Server | null;
    activeServerProvider?: string | null;
    activeHost: string | null;
    readyServers: ReadyServer[];
    runs: RecentRun[];
    pods?: PodInfo[];
    domains?: ServerDomain[] | null;
    onOpenDeploy: () => void;
    onOpenCi?: () => void;
    onOpenSettings?: (section: EnvironmentSettingsDrawerSection) => void;
}) {
    const [localSettingsSection, setLocalSettingsSection] =
        useState<EnvironmentSettingsDrawerSection | null>(null);
    const openSettingsSection = (section: EnvironmentSettingsDrawerSection) => {
        if (onOpenSettings) {
            onOpenSettings(section);
        } else {
            setLocalSettingsSection(section);
        }
    };

    const activeCi =
        activeEnvConfig?.ci ?? project.environments?.[activeEnv]?.ci;

    const activeServerProvider =
        propProvider ??
        resolveServerProvider(
            activeServer?.name,
            (activeServer && 'provider' in activeServer
                ? activeServer.provider
                : null) ?? activeEnvConfig?.serverProvider,
            readyServers,
        );

    const activeDeploy = runs.find(
        (run) =>
            run.kind === 'deploy-app' &&
            run.status === 'running' &&
            (run.label.includes(`(${activeEnv})`) ||
                (!run.label.includes('(') && activeEnv === 'production')),
    );

    const hasSucceededDeploy = runs.some(
        (run) =>
            run.kind === 'deploy-app' &&
            run.status === 'succeeded' &&
            (run.label.includes(`(${activeEnv})`) ||
                (!run.label.includes('(') && activeEnv === 'production')),
    );

    const activeWorkloadRun = runs.find(
        (run) =>
            ['start-project', 'stop-project'].includes(run.kind ?? '') &&
            run.status === 'running' &&
            (run.label.includes(`(${activeEnv})`) ||
                (!run.label.includes('(') && activeEnv === 'production')),
    );

    const latestWorkloadRun = runs.find(
        (run) =>
            [
                'deploy-app',
                'up-project',
                'down-project',
                'start-project',
                'stop-project',
            ].includes(run.kind ?? '') &&
            ['succeeded', 'running'].includes(run.status) &&
            (run.label.includes(`(${activeEnv})`) ||
                (!run.label.includes('(') && activeEnv === 'production')),
    );

    const hasPods = Boolean(pods && pods.length > 0);

    const isPaused = useMemo(() => {
        // 1. Live pod truth: If there are pods running or starting, workloads are NOT paused
        if (hasPods) {
            return false;
        }

        if (
            latestWorkloadRun?.kind === 'stop-project' &&
            latestWorkloadRun.status === 'succeeded'
        ) {
            return true;
        }
        if (
            latestWorkloadRun?.kind === 'start-project' &&
            latestWorkloadRun.status === 'succeeded'
        ) {
            return false;
        }
        if (
            !hasPods &&
            (hasSucceededDeploy ||
                Boolean(activeCi?.hasWorkflow) ||
                latestWorkloadRun?.kind === 'stop-project')
        ) {
            return true;
        }
        return false;
    }, [hasPods, latestWorkloadRun, hasSucceededDeploy, activeCi]);

    const headerPill = activeDeploy ? (
        <StatusPill tone="busy">{`Deploying (${activeEnv})`}</StatusPill>
    ) : activeWorkloadRun ? (
        <StatusPill tone="busy">{`${activeWorkloadRun.label}…`}</StatusPill>
    ) : hasPods ? (
        <StatusPill tone="ok">
            {activeServer?.name
                ? `Running · ${activeServer.name}`
                : `Running (${activeEnv})`}
        </StatusPill>
    ) : isPaused ? (
        <StatusPill tone="warn">
            {activeServer?.name
                ? `Stopped (Paused) · ${activeServer.name}`
                : `Stopped (Paused) (${activeEnv})`}
        </StatusPill>
    ) : activeServer ? (
        <StatusPill tone="muted">{`Server: ${activeServer.name}`}</StatusPill>
    ) : (
        <StatusPill tone="muted">Not deployed</StatusPill>
    );

    return (
        <Card
            label={`Cloud Environment · ${activeEnv.toUpperCase()}`}
            action={headerPill}
        >
            <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
                    {/* Server Details */}
                    <div className="min-w-0 rounded-xl border border-border bg-muted/60 p-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                                Target Server
                            </span>
                            {activeServer ? (
                                <button
                                    type="button"
                                    onClick={() =>
                                        openSettingsSection('server')
                                    }
                                    className="cursor-pointer text-xs font-medium text-primary hover:underline focus:outline-none"
                                >
                                    Change
                                </button>
                            ) : null}
                        </div>

                        {activeServer ? (
                            <div className="mt-2.5 flex min-w-0 items-center justify-between gap-2">
                                <div className="flex min-w-0 flex-1 items-center gap-3">
                                    <ProviderLogo
                                        provider={activeServerProvider}
                                        size="sm"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <Link
                                                href={
                                                    showServer(
                                                        activeServer.name,
                                                    ).url
                                                }
                                                className="truncate text-xs font-semibold text-foreground hover:underline"
                                            >
                                                {activeServer.name}
                                            </Link>
                                            {activeServerProvider && (
                                                <span className="shrink-0 rounded bg-border/60 px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                                                    {providerLabels[
                                                        activeServerProvider
                                                    ] ?? activeServerProvider}
                                                </span>
                                            )}
                                        </div>
                                        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                                            {activeServer.ip ? (
                                                <Redactable
                                                    value={activeServer.ip}
                                                    kind="ip"
                                                />
                                            ) : (
                                                'No public IP'
                                            )}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="mt-2 text-xs text-muted-foreground">
                                <span>No server linked yet. </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        openSettingsSection('server')
                                    }
                                    className="cursor-pointer font-medium text-primary hover:underline"
                                >
                                    Link server
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Public Address Details */}
                    <div className="min-w-0 rounded-xl border border-border bg-muted/60 p-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                                Public Address
                            </span>
                            <button
                                type="button"
                                onClick={() => openSettingsSection('address')}
                                className="cursor-pointer text-xs font-medium text-primary hover:underline focus:outline-none"
                            >
                                {activeHost ? 'Edit' : 'Configure'}
                            </button>
                        </div>

                        {activeHost ? (
                            <div className="mt-2 flex items-center justify-between">
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                        <span className="truncate font-mono text-xs font-semibold text-foreground">
                                            https://{activeHost}
                                        </span>
                                        <QrCodePopover
                                            url={`https://${activeHost}`}
                                            title={project.name}
                                            description="Scan with your phone to preview your app"
                                        />
                                        <ExternalLinkButton
                                            url={`https://${activeHost}`}
                                            className="shrink-0 cursor-pointer text-primary hover:underline"
                                            title="Visit public URL"
                                        >
                                            <ExternalLink className="size-3" />
                                        </ExternalLinkButton>
                                    </div>
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        Traefik Ingress SSL
                                    </p>
                                    <DomainStatusPills
                                        host={activeHost}
                                        showDetail
                                        className="mt-1.5"
                                    />
                                </div>
                            </div>
                        ) : (
                            <div className="mt-2 text-xs text-muted-foreground">
                                <span>No domain configured. </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        openSettingsSection('address')
                                    }
                                    className="cursor-pointer font-medium text-primary hover:underline"
                                >
                                    Configure domain
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Delivery Pipeline Details */}
                    <div className="min-w-0 rounded-xl border border-border bg-muted/60 p-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                                Delivery Pipeline
                            </span>
                            {activeCi?.hasWorkflow ? (
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            openSettingsSection('pipeline')
                                        }
                                        className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground focus:outline-none"
                                        title="Rotate scoped deployer secrets"
                                    >
                                        <Key className="size-2.5" />
                                        <span>Rotate</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            openSettingsSection('pipeline')
                                        }
                                        className="cursor-pointer text-xs font-medium text-primary hover:underline focus:outline-none"
                                    >
                                        Edit
                                    </button>
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() =>
                                        openSettingsSection('pipeline')
                                    }
                                    className="cursor-pointer text-xs font-medium text-primary hover:underline focus:outline-none"
                                >
                                    Set up
                                </button>
                            )}
                        </div>

                        {activeCi?.hasWorkflow ? (
                            <div className="mt-2.5 flex min-w-0 items-center justify-between gap-2">
                                <div className="flex min-w-0 flex-1 items-center gap-3">
                                    <div className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-card shadow-2xs">
                                        {activeCi.platform === 'gitlab' ? (
                                            <SiGitlab className="size-4 text-[#FC6D26]" />
                                        ) : activeCi.platform === 'forgejo' ? (
                                            <SiForgejo className="size-4 text-[#FB532A]" />
                                        ) : (
                                            <SiGithub className="size-4 text-foreground" />
                                        )}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <span className="truncate text-xs font-semibold text-foreground">
                                                {activeCi.platform === 'gitlab'
                                                    ? 'GitLab CI'
                                                    : activeCi.platform ===
                                                        'forgejo'
                                                      ? 'Forgejo'
                                                      : 'GitHub Actions'}
                                            </span>
                                            <span className="shrink-0 rounded bg-border/60 px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                                                {activeCi.branch ?? 'main'}
                                            </span>
                                        </div>
                                        <p
                                            className="mt-0.5 truncate font-mono text-xs text-muted-foreground"
                                            title={
                                                activeCi.registry?.image
                                                    ? `${activeCi.registry.provider ?? 'ghcr'}:${activeCi.registry.image}`
                                                    : `${activeCi.platform === 'gitlab' ? '.gitlab-ci.yml' : '.github/workflows'}`
                                            }
                                        >
                                            {activeCi.registry?.image
                                                ? `${activeCi.registry.provider ?? 'ghcr'}:${activeCi.registry.image}`
                                                : `${activeCi.platform === 'gitlab' ? '.gitlab-ci.yml' : '.github/workflows'}`}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="mt-2 text-xs text-muted-foreground">
                                <span>Automated CI/CD not configured. </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        openSettingsSection('pipeline')
                                    }
                                    className="cursor-pointer font-medium text-primary hover:underline"
                                >
                                    Set up CI/CD
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {!onOpenSettings && (
                    <EnvironmentSettingsDrawer
                        isOpen={localSettingsSection !== null}
                        onClose={() => setLocalSettingsSection(null)}
                        project={project}
                        environment={activeEnv}
                        activeServer={activeServer}
                        readyServers={readyServers}
                        activeHost={activeHost}
                        domains={domains}
                        activeCi={activeCi}
                        activePlex={activeEnvConfig?.plex ?? []}
                        activeManaged={activeEnvConfig?.managed ?? []}
                        initialSection={localSettingsSection}
                    />
                )}

                {/* Deploy & Workload Action Banner */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                    <p className="text-xs text-muted-foreground">
                        {activeDeploy
                            ? 'Building and shipping app containers to cluster…'
                            : activeWorkloadRun
                              ? 'Scaling workloads on cluster…'
                              : isPaused
                                ? `Workloads on ${activeServer?.name ?? activeEnv} are currently paused (stopped). Click Resume to bring them back up.`
                                : activeCi?.hasWorkflow
                                  ? `Automated CI/CD is active on ${activeCi.branch ?? 'main'}. Push commits to Git to deploy, or trigger a manual deploy from this Mac.`
                                  : hasSucceededDeploy
                                    ? `Last deployment to ${activeServer?.name ?? 'server'} succeeded.`
                                    : activeServer
                                      ? `Ready to deploy to ${activeServer.name}. Click Deploy to ship.`
                                      : 'Configure server and host to ship this environment.'}
                    </p>
                    <div className="flex items-center gap-2">
                        <Button
                            variant={
                                activeCi?.hasWorkflow ? 'secondary' : 'primary'
                            }
                            size="sm"
                            onClick={onOpenDeploy}
                            className="gap-1.5"
                        >
                            <Play className="size-3.5 fill-current" />
                            <span>
                                {activeCi?.hasWorkflow
                                    ? 'Deploy from Mac (Manual)'
                                    : hasSucceededDeploy
                                      ? `Deploy ${activeEnv.toUpperCase()} again`
                                      : activeServer
                                        ? `Deploy to ${activeEnv.toUpperCase()}`
                                        : 'Set up deployment'}
                            </span>
                        </Button>
                    </div>
                </div>
            </div>
        </Card>
    );
}

function AppPerformanceMetricsCard({
    projectId,
    activeEnv,
    healthMetrics,
    podMetrics,
    deployMetrics,
}: {
    projectId?: number;
    activeEnv: string;
    healthMetrics?: Record<string, HealthMetrics | null> | null;
    podMetrics?: Record<string, PodMetrics | null>;
    deployMetrics?: Record<string, DeployMetrics | null> | null;
}) {
    const envHealth = healthMetrics?.[activeEnv];
    const envPodMetrics = podMetrics?.[activeEnv];
    const envDeploy = deployMetrics?.[activeEnv] ?? deployMetrics?.['_all'];
    const components = envPodMetrics?.components
        ? Object.entries(envPodMetrics.components)
        : [];

    return (
        <Card
            label={`App Health & Telemetry · ${activeEnv.toUpperCase()}`}
            action={
                projectId ? (
                    <Link
                        href={`/simulator?project=${projectId}`}
                        className={cn(
                            buttonClass('secondary', 'sm'),
                            'gap-1.5 text-xs font-semibold text-foreground shadow-2xs hover:border-primary/40',
                        )}
                        title="Trace request flow through Cloudflare, Traefik, Pod, and Database"
                    >
                        <Network className="size-3 text-primary" />
                        <span>Trace Request</span>
                    </Link>
                ) : undefined
            }
        >
            <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-3 lg:divide-x lg:divide-y-0">
                {/* 1. Endpoint Latency */}
                <div className="flex flex-col justify-between p-3.5">
                    <div>
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                                Endpoint Latency
                            </span>
                            {envHealth?.isUp ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                    <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />
                                    Healthy ({envHealth.status ?? 200})
                                </span>
                            ) : envHealth?.checkedAt ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-500">
                                    <span className="size-1.5 rounded-full bg-rose-500" />
                                    Unreachable
                                </span>
                            ) : (
                                <span className="text-xs text-muted-foreground">
                                    Idle
                                </span>
                            )}
                        </div>

                        <div className="mt-2 flex items-baseline gap-2">
                            <span className="text-2xl font-bold tracking-tight text-foreground">
                                {envHealth?.latencyMs !== null &&
                                envHealth?.latencyMs !== undefined
                                    ? `${envHealth.latencyMs}ms`
                                    : '—'}
                            </span>
                            <span className="text-xs text-muted-foreground">
                                response time
                            </span>
                        </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">
                            Recent pings (/up)
                        </span>
                        {envHealth && envHealth.history.length > 0 ? (
                            <Sparkline
                                data={envHealth.history}
                                type="line"
                                height={24}
                                width={100}
                                unit="ms"
                            />
                        ) : (
                            <span className="text-xs text-muted-foreground">
                                No ping history
                            </span>
                        )}
                    </div>
                </div>

                {/* 2. Pod Resources */}
                <div className="flex flex-col justify-between p-3.5">
                    <div>
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                                Pod Resources
                            </span>
                            <span className="text-xs text-muted-foreground">
                                {components.length > 0
                                    ? `${components.length} ${components.length === 1 ? 'service' : 'services'}`
                                    : 'metrics-server'}
                            </span>
                        </div>

                        {components.length > 0 ? (
                            <div className="mt-2.5 space-y-2">
                                {components.map(([name, stat]) => (
                                    <div
                                        key={name}
                                        className="flex items-center justify-between text-xs"
                                    >
                                        <div className="flex items-center gap-1.5">
                                            <span className="size-1.5 rounded-full bg-primary" />
                                            <span className="font-medium text-foreground capitalize">
                                                {name}
                                            </span>
                                            {stat.podCount > 1 && (
                                                <span className="text-xs text-muted-foreground">
                                                    (×{stat.podCount})
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
                                            <span>{stat.cpu}</span>
                                            <span className="text-border">
                                                /
                                            </span>
                                            <span>{stat.memory}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="mt-3 py-2 text-center text-xs text-muted-foreground">
                                <p>Pod telemetry warming up</p>
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                    Awaiting Kubernetes metrics collection
                                </p>
                            </div>
                        )}
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-1 text-xs text-muted-foreground">
                        <span>CPU / Memory</span>
                        <span>
                            {envPodMetrics?.updatedAt
                                ? new Date(
                                      envPodMetrics.updatedAt,
                                  ).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                  })
                                : '—'}
                        </span>
                    </div>
                </div>

                {/* 3. Deployment Health */}
                <div className="flex flex-col justify-between p-3.5">
                    <div>
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-muted-foreground">
                                Deploy Health
                            </span>
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground">
                                {envDeploy ? `${envDeploy.successRate}%` : '—'}{' '}
                                success
                            </span>
                        </div>

                        <div className="mt-2 flex items-baseline gap-2">
                            <span className="text-2xl font-bold tracking-tight text-foreground">
                                {envDeploy?.totalDeploys ?? 0}
                            </span>
                            <span className="text-xs text-muted-foreground">
                                {envDeploy?.totalDeploys === 1
                                    ? 'total deploy'
                                    : 'total deploys'}
                            </span>
                        </div>
                    </div>

                    <div className="mt-3 flex items-end justify-between">
                        <div>
                            <span className="text-xs text-muted-foreground">
                                14-day cadence
                            </span>
                            <p className="text-xs text-muted-foreground">
                                Avg duration:{' '}
                                {envDeploy?.avgDurationSeconds
                                    ? `${envDeploy.avgDurationSeconds}s`
                                    : '—'}
                            </p>
                        </div>
                        {envDeploy && envDeploy.activity14d.length > 0 ? (
                            <Sparkline
                                data={envDeploy.activity14d}
                                type="bar"
                                height={24}
                                width={85}
                                unit=" deploys"
                            />
                        ) : (
                            <span className="text-xs text-muted-foreground">
                                No deploy activity
                            </span>
                        )}
                    </div>
                </div>
            </div>
        </Card>
    );
}

/** Where each backing service runs and how the app reaches it, as the CLI reports it. */
function EnvironmentBackingServicesCard({
    project,
    currentEnv,
    services,
    onConfigureServices,
}: {
    project: Project;
    currentEnv: ProjectEnvironment;
    /** undefined while loading, null when the CLI could not say. */
    services?: BackingServices | null;
    onConfigureServices?: () => void;
}) {
    const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
    const [storageOpen, setStorageOpen] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const [selectedServices, setSelectedServices] = useState<string[]>([]);
    const [revealed, setRevealed] = useState<BackingServices | null>(null);
    const [revealing, setRevealing] = useState(false);
    const shown = revealed ?? services;

    const plexServices = currentEnv.plex ?? [];
    const managedServices = currentEnv.managed ?? [];
    const connectedPlexServices = plexServices.filter((slug) =>
        managedServices.includes(slug),
    );
    const pendingPlexServices = plexServices.filter(
        (slug) => !managedServices.includes(slug),
    );
    const hasConnectedPlex = shown
        ? shown.services.some(
              (service) => service.mode === 'commons' && !service.pending,
          )
        : connectedPlexServices.length > 0;
    const hasPendingPlex = shown
        ? shown.services.some(
              (service) =>
                  service.mode === 'commons' && Boolean(service.pending),
          )
        : pendingPlexServices.length > 0;

    const commonsServicesList = useMemo(() => {
        const active: { id: string; label: string; desc: string }[] = [];
        const seen = new Set<string>();
        const envPlex = currentEnv.plex ?? [];

        if (shown?.services) {
            for (const s of shown.services) {
                if (s.mode === 'commons') {
                    const id = (s.driver || s.name || s.kind).toLowerCase();
                    const key = s.kind.toLowerCase();
                    if (!seen.has(key)) {
                        seen.add(key);
                        const matchedPlexId =
                            envPlex.find(
                                (p) =>
                                    p.toLowerCase() === id ||
                                    p.toLowerCase() === key,
                            ) || id;
                        active.push({
                            id: matchedPlexId,
                            label: s.label || s.kind,
                            desc: s.name ? `${s.name} (${s.kind})` : s.kind,
                        });
                    }
                }
            }
        }

        if (active.length === 0 && envPlex.length > 0) {
            for (const item of envPlex) {
                const lower = item.toLowerCase();
                let label = item;
                let desc = 'Shared backing service';
                if (
                    [
                        'postgres',
                        'postgresql',
                        'mysql',
                        'mariadb',
                        'db',
                        'database',
                    ].includes(lower)
                ) {
                    label = 'Database';
                    desc = `${item} (database & tenant user)`;
                } else if (['redis', 'cache'].includes(lower)) {
                    label = 'Cache & Queues';
                    desc = `${item} (shared cache instance)`;
                } else if (['seaweedfs', 's3', 'storage'].includes(lower)) {
                    label = 'Object Storage';
                    desc = `${item} (shared S3 bucket)`;
                } else if (['meilisearch', 'search'].includes(lower)) {
                    label = 'Search';
                    desc = `${item} (search index)`;
                }
                active.push({ id: item, label, desc });
            }
        }

        return active;
    }, [currentEnv.plex, shown?.services]);

    const openLeaveModal = () => {
        if (commonsServicesList.length > 0) {
            setSelectedServices(commonsServicesList.map((s) => s.id));
        } else if (plexServices.length > 0) {
            setSelectedServices([...plexServices]);
        } else {
            setSelectedServices(['all']);
        }
        setConfirmLeaveOpen(true);
    };

    const toggleService = (id: string) => {
        setSelectedServices((prev) =>
            prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
        );
    };

    const toggleSelectAll = () => {
        if (selectedServices.length === commonsServicesList.length) {
            setSelectedServices([]);
        } else {
            setSelectedServices(commonsServicesList.map((s) => s.id));
        }
    };

    const handleLeaveCommons = () => {
        if (selectedServices.length === 0 || leaving) return;

        setLeaving(true);
        router.post(
            leavePlex(project.id).url,
            {
                environment: currentEnv.name,
                services: selectedServices,
            },
            {
                preserveScroll: true,
                preserveState: true,
                onFinish: () => {
                    setLeaving(false);
                    setConfirmLeaveOpen(false);
                },
            },
        );
    };

    function reveal() {
        setRevealing(true);
        fetch(
            `/projects/${project.id}/services?environment=${encodeURIComponent(currentEnv.name)}`,
            { headers: { Accept: 'application/json' } },
        )
            .then((res) => (res.ok ? res.json() : null))
            .then((data: BackingServices | null) => setRevealed(data))
            .catch(() => setRevealed(null))
            .finally(() => setRevealing(false));
    }

    const hasSecrets = shown?.services.some(
        (service) =>
            !(service.mode === 'commons' && service.pending) &&
            service.details.some((row) => row.secret),
    );

    const storageService = shown?.services.find(
        (service) => service.kind === 'storage' && service.driver,
    );

    return (
        <BackingServicesCard
            label={`Backing Services · ${currentEnv.name.toUpperCase()}`}
            services={shown}
            hasCommons={hasConnectedPlex}
            pendingCommons={hasPendingPlex}
            footer={
                <>
                    {hasSecrets && (
                        <button
                            type="button"
                            role="switch"
                            aria-checked={revealed !== null}
                            onClick={() =>
                                revealed ? setRevealed(null) : reveal()
                            }
                            disabled={revealing}
                            className={cn(
                                buttonClass('secondary', 'sm'),
                                'h-7 gap-1.5 px-2.5 text-xs',
                            )}
                        >
                            {revealed ? (
                                <EyeOff className="size-3.5" />
                            ) : (
                                <Eye className="size-3.5" />
                            )}
                            {revealing
                                ? 'Revealing…'
                                : revealed
                                  ? 'Hide passwords and keys'
                                  : 'Show passwords and keys'}
                        </button>
                    )}

                    {storageService && currentEnv.name !== 'local' && (
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setStorageOpen(true)}
                            className="h-7 gap-1.5 px-2.5 text-xs"
                        >
                            <HardDriveUpload className="size-3.5" />
                            <span>
                                {storageService.mode === 'managed'
                                    ? 'Change the bucket'
                                    : 'Keep files in your own bucket'}
                            </span>
                        </Button>
                    )}
                    {storageOpen && (
                        <ConnectStorageModal
                            projectId={project.id}
                            environment={currentEnv.name}
                            onClose={() => setStorageOpen(false)}
                        />
                    )}

                    {/* Plex Commons Status & Action Banner */}
                    <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/50 p-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-2.5">
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-base">
                                🟣
                            </span>
                            <div>
                                <p className="text-xs font-semibold text-foreground">
                                    {hasConnectedPlex && hasPendingPlex
                                        ? `Plex Commons (${currentEnv.name}) · Partial`
                                        : hasPendingPlex
                                          ? `Plex Commons (${currentEnv.name}) · Pending deploy`
                                          : hasConnectedPlex
                                            ? `Connected to Plex Commons (${currentEnv.name})`
                                            : `Plex Commons (${currentEnv.name})`}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    {hasConnectedPlex && hasPendingPlex
                                        ? 'Some services are active on Plex Commons; pending ones will provision on next deploy or CI/CD configure.'
                                        : hasPendingPlex
                                          ? 'Configured for Plex Commons — will provision on your next deploy or CI/CD configure.'
                                          : hasConnectedPlex
                                            ? 'Shares the cluster-wide database, cache and storage to conserve CPU and RAM.'
                                            : 'Connect this environment to Plex Commons to share cluster-wide services.'}
                                </p>
                            </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                            {onConfigureServices && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={onConfigureServices}
                                    className="h-7 gap-1.5 px-2.5 text-xs"
                                    title={`Choose Own pod vs Plex Commons per service for ${currentEnv.name}`}
                                >
                                    <SlidersHorizontal className="size-3.5" />
                                    <span>Configure</span>
                                </Button>
                            )}
                            {hasPendingPlex && (
                                <Link
                                    href={joinPlex(project.id).url}
                                    method="post"
                                    data={{
                                        environment: currentEnv.name,
                                        services: pendingPlexServices,
                                    }}
                                    as="button"
                                    className={cn(
                                        buttonClass('tools', 'sm'),
                                        'h-7 px-2.5 text-xs',
                                    )}
                                    title={`Provision pending Plex Commons services for ${currentEnv.name} now`}
                                >
                                    <Share2 className="size-3.5" />
                                    <span>Provision Now</span>
                                </Link>
                            )}
                            {hasConnectedPlex ? (
                                <Button
                                    type="button"
                                    variant="danger"
                                    size="sm"
                                    onClick={openLeaveModal}
                                    className="h-7 gap-1.5 px-2.5 text-xs"
                                    title={`Disconnect ${currentEnv.name} from Plex Commons`}
                                >
                                    <Unplug className="size-3.5" />
                                    <span>Disconnect Commons</span>
                                </Button>
                            ) : (
                                !hasPendingPlex && (
                                    <Link
                                        href={joinPlex(project.id).url}
                                        method="post"
                                        data={{ environment: currentEnv.name }}
                                        as="button"
                                        className={cn(
                                            buttonClass('tools', 'sm'),
                                            'h-7 px-2.5 text-xs',
                                        )}
                                        title={`Join ${currentEnv.name} to Plex Commons`}
                                    >
                                        <Share2 className="size-3.5" />
                                        <span>Join Commons</span>
                                    </Link>
                                )
                            )}
                        </div>
                    </div>

                    {/* Confirmation Modal for Disconnect Commons */}
                    {confirmLeaveOpen && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
                            <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-2xl">
                                <div className="flex items-start gap-3.5">
                                    <div className="bg-danger/10 text-danger ring-danger/20 flex size-10 shrink-0 items-center justify-center rounded-xl ring-1">
                                        <Unplug className="size-5" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <h3 className="text-base font-semibold text-foreground">
                                            Disconnect from Plex Commons
                                        </h3>
                                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                            Disconnecting{' '}
                                            <span className="font-semibold text-foreground">
                                                {currentEnv.name}
                                            </span>{' '}
                                            restores standalone self-hosted
                                            manifests in your project.
                                        </p>
                                    </div>
                                </div>

                                {commonsServicesList.length > 1 && (
                                    <div className="mt-4">
                                        <div className="flex items-center justify-between pb-1.5">
                                            <span className="text-xs font-medium text-foreground">
                                                Select service(s) to disconnect:
                                            </span>
                                            <button
                                                type="button"
                                                onClick={toggleSelectAll}
                                                className="text-xs font-medium text-primary hover:underline"
                                            >
                                                {selectedServices.length ===
                                                commonsServicesList.length
                                                    ? 'Deselect all'
                                                    : 'Select all'}
                                            </button>
                                        </div>
                                        <div className="space-y-2 rounded-xl border border-border bg-muted/50 p-2.5">
                                            {commonsServicesList.map((svc) => {
                                                const checked =
                                                    selectedServices.includes(
                                                        svc.id,
                                                    );
                                                return (
                                                    <label
                                                        key={svc.id}
                                                        className={cn(
                                                            'flex cursor-pointer items-center justify-between rounded-lg p-2 transition-colors',
                                                            checked
                                                                ? 'bg-card shadow-2xs ring-1 ring-border'
                                                                : 'hover:bg-muted/50',
                                                        )}
                                                    >
                                                        <div className="min-w-0 flex-1 pr-3">
                                                            <div className="text-xs font-medium text-foreground">
                                                                {svc.label}
                                                            </div>
                                                            <div className="text-xs text-muted-foreground">
                                                                {svc.desc}
                                                            </div>
                                                        </div>
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() =>
                                                                toggleService(
                                                                    svc.id,
                                                                )
                                                            }
                                                            className="size-4 rounded border-border text-primary focus:ring-primary/30"
                                                        />
                                                    </label>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                <div className="mt-4 rounded-xl border border-warning/20 bg-warning-soft/50 p-3 text-xs leading-relaxed text-muted-foreground">
                                    <span className="font-semibold text-foreground">
                                        Note on resources:
                                    </span>{' '}
                                    Standalone backing services run as dedicated
                                    pods inside your cluster, requiring
                                    additional CPU and RAM.
                                </div>

                                <div className="mt-6 flex items-center justify-end gap-2.5">
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        disabled={leaving}
                                        onClick={() =>
                                            setConfirmLeaveOpen(false)
                                        }
                                        className="gap-1.5 text-xs"
                                    >
                                        <XCircle className="size-3.5" />
                                        <span>Cancel</span>
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="danger"
                                        size="sm"
                                        disabled={
                                            leaving ||
                                            selectedServices.length === 0
                                        }
                                        onClick={handleLeaveCommons}
                                        className="gap-1.5 text-xs"
                                    >
                                        <Unplug
                                            className={cn(
                                                'size-3.5',
                                                leaving && 'animate-spin',
                                            )}
                                        />
                                        <span>
                                            {leaving
                                                ? 'Disconnecting…'
                                                : selectedServices.length <
                                                        commonsServicesList.length &&
                                                    selectedServices.length > 0
                                                  ? `Disconnect (${selectedServices.length})`
                                                  : 'Disconnect Commons'}
                                        </span>
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}
                </>
            }
        />
    );
}

/** Deployment wizard presented as a clean pop-up modal dialog */
function DeployDialog({
    open,
    onClose,
    project,
    server: _server,
    activeEnv,
    activeEnvConfig,
    activeServer,
    activeServerProvider: propProvider,
    activeHost,
    frameworks,
    runs,
    latestRun,
    wizardFrameworks,
    email,
    laravelOptions,
    readyServers,
    domains,
}: {
    open: boolean;
    onClose: () => void;
    project: Project;
    server: Server | null;
    activeEnv: string;
    activeEnvConfig?: ProjectEnvironment | null;
    activeServer: ReadyServer | Server | null;
    activeServerProvider?: string | null;
    activeHost: string | null;
    frameworks: Record<string, string>;
    runs: RecentRun[];
    latestRun: ProjectRun | null;
    wizardFrameworks: string[];
    email: string;
    laravelOptions?: NewAppQuestion[] | null;
    readyServers: ReadyServer[];
    domains?: ServerDomain[] | null;
}) {
    const [showSwitchServer, setShowSwitchServer] = useState(false);
    const [showEditCi, setShowEditCi] = useState(false);
    const [skippedCi, setSkippedCi] = useState(false);

    useEffect(() => {
        setSkippedCi(false);
        setShowEditCi(false);
    }, [activeEnv]);

    const activeCi =
        activeEnvConfig?.ci ?? project.environments?.[activeEnv]?.ci;

    const activeServerProvider =
        propProvider ??
        resolveServerProvider(
            activeServer?.name,
            activeServer && 'provider' in activeServer
                ? activeServer.provider
                : null,
            readyServers,
        );

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        if (open) {
            window.addEventListener('keydown', handleKeyDown);
        }
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [open, onClose]);

    if (!open) return null;

    const ready =
        project.initialized &&
        project.deployable &&
        activeServer !== null &&
        Boolean(activeHost);

    const activeDeploy = runs.find(
        (run) =>
            run.kind === 'deploy-app' &&
            run.status === 'running' &&
            (run.label.includes(`(${activeEnv})`) ||
                (!run.label.includes('(') && activeEnv === 'production')),
    );

    const hasSucceededDeploy = runs.some(
        (run) =>
            run.kind === 'deploy-app' &&
            run.status === 'succeeded' &&
            (run.label.includes(`(${activeEnv})`) ||
                (!run.label.includes('(') && activeEnv === 'production')),
    );

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6 backdrop-blur-xs">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="deploy-dialog-title"
                className="custom-scrollbar max-h-[90vh] w-full max-w-[620px] overflow-y-auto rounded-xl bg-card p-6 shadow-2xl ring-1 ring-border"
            >
                <div className="mb-4 flex items-center justify-between border-b border-border pb-4">
                    <div>
                        <h3
                            id="deploy-dialog-title"
                            className="text-base font-semibold text-foreground"
                        >
                            Deploy to {activeEnv.toUpperCase()}
                        </h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Configure server, public address, and ship your
                            container image.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                        title="Close dialog"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                <div className="space-y-0">
                    <Step
                        number={1}
                        title="Set up for LaraKube"
                        done={project.initialized}
                    >
                        {project.initialized ? (
                            <p className="text-xs text-muted-foreground">
                                {project.deployable
                                    ? 'Ready.'
                                    : `LaraKube can't deploy ${project.framework ?? 'this framework'} yet.`}
                            </p>
                        ) : (
                            <InitForm
                                project={project}
                                frameworks={frameworks}
                                wizardFrameworks={wizardFrameworks}
                                email={email}
                                laravelOptions={laravelOptions}
                            />
                        )}
                        <InitStatus latestRun={latestRun} />
                    </Step>

                    <Step
                        number={2}
                        title={`Server (${activeEnv.toUpperCase()})`}
                        done={activeServer !== null}
                    >
                        {activeServer ? (
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <ProviderLogo
                                            provider={activeServerProvider}
                                            size="xs"
                                        />
                                        <p className="text-xs text-muted-foreground">
                                            <Link
                                                href={
                                                    showServer(
                                                        activeServer.name,
                                                    ).url
                                                }
                                                className="font-medium text-foreground hover:underline"
                                            >
                                                {activeServer.name}
                                            </Link>{' '}
                                            ·{' '}
                                            {activeServer.ip && (
                                                <Redactable
                                                    value={activeServer.ip}
                                                    kind="ip"
                                                />
                                            )}
                                            {activeServerProvider && (
                                                <span className="ml-1.5 rounded bg-border/60 px-1 text-xs text-muted-foreground">
                                                    {providerLabels[
                                                        activeServerProvider
                                                    ] ?? activeServerProvider}
                                                </span>
                                            )}
                                        </p>
                                    </div>
                                    {readyServers.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setShowSwitchServer(
                                                    !showSwitchServer,
                                                )
                                            }
                                            className="text-xs text-primary hover:underline"
                                        >
                                            {showSwitchServer
                                                ? 'Cancel'
                                                : 'Change server'}
                                        </button>
                                    )}
                                </div>
                                {showSwitchServer && (
                                    <div className="rounded-lg border border-border bg-muted/50 p-2.5">
                                        <p className="mb-2 text-xs font-medium text-foreground">
                                            Rebind {activeEnv} to a different
                                            server:
                                        </p>
                                        <LinkServerForm
                                            project={project}
                                            servers={readyServers}
                                            environment={activeEnv}
                                            onSuccess={() =>
                                                setShowSwitchServer(false)
                                            }
                                        />
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {readyServers.length > 0 && (
                                    <LinkServerForm
                                        project={project}
                                        servers={readyServers}
                                        environment={activeEnv}
                                    />
                                )}
                                <Link
                                    href={
                                        createServer({
                                            query: {
                                                project: project.id,
                                            },
                                        }).url
                                    }
                                    className={buttonClass(
                                        readyServers.length > 0
                                            ? 'ghost'
                                            : 'secondary',
                                        'sm',
                                        !project.initialized
                                            ? 'pointer-events-none opacity-45'
                                            : undefined,
                                    )}
                                >
                                    {readyServers.length > 0
                                        ? 'Or create a new server'
                                        : 'Create a server for this project'}
                                </Link>
                            </div>
                        )}
                        {latestRun?.kind === 'link-server' && (
                            <p
                                className={cn(
                                    'mt-2 text-xs',
                                    latestRun.status === 'succeeded'
                                        ? 'font-medium text-success'
                                        : latestRun.status === 'running'
                                          ? 'animate-pulse font-medium text-primary'
                                          : 'text-destructive',
                                )}
                            >
                                {latestRun.status === 'succeeded' &&
                                    '✓ Server linked.'}
                                {latestRun.status === 'running' &&
                                    'Linking to server…'}
                                {latestRun.status === 'failed' &&
                                    'Failed to link server.'}
                            </p>
                        )}
                    </Step>

                    <Step
                        number={3}
                        title={`Address (${activeEnv.toUpperCase()})`}
                        done={Boolean(activeHost)}
                    >
                        <HostForm
                            project={project}
                            serverIp={activeServer?.ip ?? null}
                            serverName={activeServer?.name ?? null}
                            disabled={!project.initialized}
                            environment={activeEnv}
                            currentHost={activeHost}
                            domains={domains}
                        />
                        {latestRun?.kind === 'configure-host' && (
                            <p
                                className={cn(
                                    'mt-2 text-xs',
                                    latestRun.status === 'succeeded'
                                        ? 'font-medium text-success'
                                        : latestRun.status === 'running'
                                          ? 'animate-pulse font-medium text-primary'
                                          : 'text-destructive',
                                )}
                            >
                                {latestRun.status === 'succeeded' &&
                                    `✓ Hosts saved for ${activeEnv}.`}
                                {latestRun.status === 'running' &&
                                    'Configuring hosts…'}
                                {latestRun.status === 'failed' &&
                                    'Failed to save hosts.'}
                            </p>
                        )}
                    </Step>

                    <Step
                        number={4}
                        title={`Registry & CI/CD (${activeEnv.toUpperCase()})`}
                        done={Boolean(activeCi?.hasWorkflow) || skippedCi}
                    >
                        <div className="space-y-2">
                            {activeCi?.hasWorkflow && !showEditCi ? (
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2.5">
                                            <div className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-card">
                                                {activeCi.platform ===
                                                'gitlab' ? (
                                                    <SiGitlab className="size-3.5 text-[#FC6D26]" />
                                                ) : activeCi.platform ===
                                                  'forgejo' ? (
                                                    <SiForgejo className="size-3.5 text-[#FB532A]" />
                                                ) : (
                                                    <SiGithub className="size-3.5 text-foreground" />
                                                )}
                                            </div>
                                            <p className="text-xs text-muted-foreground">
                                                <strong className="text-foreground">
                                                    {activeCi.platform ===
                                                    'gitlab'
                                                        ? 'GitLab CI'
                                                        : activeCi.platform ===
                                                            'forgejo'
                                                          ? 'Forgejo Actions'
                                                          : 'GitHub Actions'}
                                                </strong>{' '}
                                                · {activeCi.branch ?? 'main'} ·{' '}
                                                <span className="font-mono text-xs">
                                                    {activeCi.registry?.image ??
                                                        project.name}
                                                </span>
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setShowEditCi(true)}
                                            className="text-xs text-primary hover:underline"
                                        >
                                            Reconfigure
                                        </button>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        Automated workflow is committed to
                                        repository. Deployments trigger
                                        automatically when pushing to{' '}
                                        <strong>
                                            {activeCi.branch ?? 'main'}
                                        </strong>
                                        .
                                    </p>
                                </div>
                            ) : (
                                <CiPipelineForm
                                    project={project}
                                    environment={activeEnv}
                                    currentCi={activeCi}
                                    onSuccess={() => setShowEditCi(false)}
                                    onSkip={() => setSkippedCi(true)}
                                />
                            )}

                            {latestRun?.kind === 'configure-ci' && (
                                <p
                                    className={cn(
                                        'mt-2 text-xs',
                                        latestRun.status === 'succeeded'
                                            ? 'font-medium text-success'
                                            : latestRun.status === 'running'
                                              ? 'animate-pulse font-medium text-primary'
                                              : 'text-destructive',
                                    )}
                                >
                                    {latestRun.status === 'succeeded' &&
                                        `✓ CI/CD pipeline configured for ${activeEnv}.`}
                                    {latestRun.status === 'running' &&
                                        'Setting up CI/CD workflow and scoped secrets…'}
                                    {latestRun.status === 'failed' &&
                                        'Failed to configure CI/CD pipeline.'}
                                </p>
                            )}
                        </div>
                    </Step>

                    <Step
                        number={5}
                        title={`Deploy (${activeEnv.toUpperCase()})`}
                        done={hasSucceededDeploy}
                        last
                    >
                        <Form action={deploy(project.id)}>
                            {({ processing }) => (
                                <div className="space-y-2">
                                    <input
                                        type="hidden"
                                        name="environment"
                                        value={activeEnv}
                                    />
                                    {activeCi?.hasWorkflow && (
                                        <div className="rounded-lg border border-border bg-muted/60 p-2.5 text-xs text-muted-foreground">
                                            <p className="font-medium text-foreground">
                                                Push to deploy via CI/CD
                                            </p>
                                            <p className="mt-0.5">
                                                Pushing to{' '}
                                                <code className="font-mono text-xs">
                                                    {activeCi.branch ?? 'main'}
                                                </code>{' '}
                                                will trigger your automated
                                                workflow. You can also deploy
                                                immediately from this Mac below.
                                            </p>
                                        </div>
                                    )}
                                    <div className="flex items-center gap-3">
                                        <Button
                                            type="submit"
                                            disabled={
                                                !ready ||
                                                processing ||
                                                Boolean(activeDeploy)
                                            }
                                        >
                                            <Play className="size-3.5 fill-current" />
                                            <span>
                                                {processing
                                                    ? 'Starting…'
                                                    : activeDeploy
                                                      ? 'Deploying…'
                                                      : activeCi?.hasWorkflow
                                                        ? 'Deploy from Mac (Manual)'
                                                        : hasSucceededDeploy
                                                          ? `Deploy ${activeEnv} again`
                                                          : `Deploy to ${activeEnv}`}
                                            </span>
                                        </Button>
                                        {activeDeploy && (
                                            <Link
                                                href={
                                                    showRun(activeDeploy.id).url
                                                }
                                                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                                            >
                                                <LiveDot />
                                                <span>View live progress</span>
                                                <ArrowRight className="size-3" />
                                            </Link>
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {project.framework &&
                                        STATIC.includes(project.framework)
                                            ? `Builds the site on this computer and publishes it to ${activeServer?.name ?? 'the server'}. Needs Plex Commons on the server.`
                                            : `Builds the app image on this computer (needs Docker or Podman) and ships it to ${activeServer?.name ?? 'the server'} (${activeEnv}).`}
                                    </p>
                                </div>
                            )}
                        </Form>
                    </Step>
                </div>
            </div>
        </div>
    );
}

/** Right-hand sidebar drawer for adding a new cloud environment */
function AddEnvironmentDialog({
    open,
    onClose,
    project,
    readyServers,
    onCreated,
}: {
    open: boolean;
    onClose: () => void;
    project: Project;
    readyServers: ReadyServer[];
    onCreated?: (envName: string) => void;
}) {
    const [name, setName] = useState('');
    const [server, setServer] = useState(readyServers[0]?.name ?? '');
    const [webHost, setWebHost] = useState('');
    const [slidIn, setSlidIn] = useState(false);
    const eligible = useMemo(() => eligibleBackingServices(project), [project]);
    const hostServices = useMemo(
        () => promptableHostServices(project),
        [project],
    );
    const [serviceHosts, setServiceHosts] = useState<Record<string, string>>(
        {},
    );
    const [externalServices, setExternalServices] = useState<string[]>([]);
    const [selectedPlex, setSelectedPlex] = useState<string[]>([]);
    const [plexTouched, setPlexTouched] = useState(false);

    useRightDrawerOpen(open);

    useEffect(() => {
        if (open) {
            const timer = setTimeout(() => setSlidIn(true), 20);
            return () => clearTimeout(timer);
        } else {
            setSlidIn(false);
        }
    }, [open]);

    const activeServer = readyServers.find((s) => s.name === server) ?? null;
    // The suggested subdomain: the project's name, plus the environment's unless it is production,
    // so cloud's staging is cloud-staging and never collides with production or another project's staging.
    const slug = (value: string) =>
        value
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .replace(/^-+|-+$/g, '');
    const hostBase =
        slug(name) === '' || slug(name) === 'production'
            ? slug(project.name)
            : `${slug(project.name)}-${slug(name)}`;

    useEffect(() => {
        if (!open) {
            setPlexTouched(false);
            return;
        }
        if (plexTouched) return;

        if (activeServer?.plex?.initialized) {
            const activeOnServer = activeServer.plex.services ?? [];
            setSelectedPlex(
                eligible
                    .map((item) => item.slug)
                    .filter((slug) => activeOnServer.includes(slug)),
            );
        } else {
            setSelectedPlex([]);
        }
    }, [open, activeServer, eligible, plexTouched]);

    const handleClose = () => {
        setSlidIn(false);
        setPlexTouched(false);
        setTimeout(() => onClose(), 250);
    };

    useEffect(() => {
        if (!open) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                handleClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    if (!open) return null;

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
                aria-labelledby="add-env-dialog-title"
                className={cn(
                    'flex h-full w-full max-w-xl flex-col overflow-hidden bg-card shadow-2xl ring-1 ring-border transition-transform duration-300 ease-out md:max-w-xl',
                    slidIn ? 'translate-x-0' : 'translate-x-full',
                )}
                onClick={(e) => e.stopPropagation()}
            >
                {/* Drawer Header */}
                <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
                    <div className="flex items-center gap-3">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                            <Cloud className="size-5" />
                        </div>
                        <div>
                            <h2
                                id="add-env-dialog-title"
                                className="text-base font-semibold text-foreground"
                            >
                                Add Cloud Environment
                            </h2>
                            <p className="text-xs text-muted-foreground">
                                {project.name} · Create an overlay and bind it
                                to a server
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        aria-label="Close drawer"
                        className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground focus:outline-none"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                <Form
                    action={link(project.id)}
                    className="flex flex-1 flex-col overflow-hidden"
                    onSuccess={() => {
                        onCreated?.(name);
                        setName('');
                        setWebHost('');
                        setServiceHosts({});
                        setExternalServices([]);
                        setSelectedPlex([]);
                        setPlexTouched(false);
                        handleClose();
                    }}
                >
                    {({ errors, processing }) => (
                        <>
                            <div className="flex-1 [scrollbar-width:thin] [scrollbar-color:var(--color-border)_transparent] space-y-6 overflow-y-auto p-6">
                                {/* Section: Environment Name */}
                                <div className="rounded-xl border border-border bg-muted/40 p-5">
                                    <div className="mb-4 border-b border-border/60 pb-3">
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Environment Name
                                        </h3>
                                    </div>
                                    <input
                                        name="environment"
                                        value={name}
                                        onChange={(e) => {
                                            setName(
                                                e.target.value
                                                    .toLowerCase()
                                                    .replace(
                                                        /[^a-z0-9_-]/g,
                                                        '',
                                                    ),
                                            );
                                            // The addresses follow the name, so staging never quietly takes production's.
                                            setWebHost('');
                                            setServiceHosts({});
                                        }}
                                        placeholder="staging, qa, uat"
                                        spellCheck={false}
                                        className="w-full rounded-xl border-0 bg-card px-3 py-2.5 font-mono text-sm text-foreground ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                                    />
                                    {errors.environment && (
                                        <p className="mt-1.5 text-xs text-destructive">
                                            {errors.environment}
                                        </p>
                                    )}
                                    <p className="mt-1.5 text-xs text-muted-foreground">
                                        Lowercase letters, numbers, hyphens, and
                                        underscores only.
                                    </p>
                                </div>

                                {/* Section: Target Server */}
                                <div className="rounded-xl border border-border bg-muted/40 p-5">
                                    <div className="mb-4 flex items-center gap-2 border-b border-border/60 pb-3">
                                        <ServerIcon className="size-4 text-primary" />
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Target Server
                                        </h3>
                                    </div>
                                    <SelectMenu
                                        name="server"
                                        value={server}
                                        accent="servers"
                                        className="w-full"
                                        triggerClassName="py-2 text-xs rounded-xl"
                                        onChange={setServer}
                                        options={readyServers.map((s) => ({
                                            value: s.name,
                                            label: (
                                                <>
                                                    {s.name}
                                                    {s.provider
                                                        ? ` (${providerLabels[s.provider] ?? s.provider})`
                                                        : ''}
                                                    {s.ip && (
                                                        <>
                                                            {' · '}
                                                            <Redactable
                                                                value={s.ip}
                                                                kind="ip"
                                                            />
                                                        </>
                                                    )}
                                                </>
                                            ),
                                        }))}
                                    />
                                    {errors.server && (
                                        <p className="mt-1.5 text-xs text-destructive">
                                            {errors.server}
                                        </p>
                                    )}
                                </div>

                                {/* Section: Public Address */}
                                <div className="rounded-xl border border-border bg-muted/40 p-5">
                                    <div className="mb-4 flex items-center gap-2 border-b border-border/60 pb-3">
                                        <Globe className="size-4 text-primary" />
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Public Address
                                        </h3>
                                    </div>
                                    <HostPicker
                                        key={`${server}-${hostBase}`}
                                        name="web_host"
                                        value={webHost}
                                        onChange={setWebHost}
                                        serverName={server || null}
                                        serverIp={activeServer?.ip ?? null}
                                        defaultSubdomain={hostBase}
                                        hideLabel
                                        disabled={processing}
                                    />
                                    {errors.web_host && (
                                        <p className="mt-1.5 text-xs text-destructive">
                                            {errors.web_host}
                                        </p>
                                    )}
                                    {hostServices
                                        // Object storage on Plex Commons or external has its own public address;
                                        // only a pod in this environment needs one here.
                                        .filter(
                                            (service) =>
                                                service.slug !== 's3' ||
                                                !(
                                                    selectedPlex.includes(
                                                        project.objectStorage ??
                                                            '',
                                                    ) ||
                                                    externalServices.includes(
                                                        project.objectStorage ??
                                                            '',
                                                    )
                                                ),
                                        )
                                        .map((service) => {
                                            const error = (
                                                errors as Record<string, string>
                                            )[`hosts.${service.slug}`];

                                            return (
                                                <div
                                                    key={service.slug}
                                                    className="mt-4"
                                                >
                                                    <p className="mb-1.5 text-xs font-medium text-foreground">
                                                        {service.label} address
                                                    </p>
                                                    <HostPicker
                                                        key={`${server}-${service.slug}-${hostBase}`}
                                                        name={`hosts[${service.slug}]`}
                                                        value={
                                                            serviceHosts[
                                                                service.slug
                                                            ] ?? ''
                                                        }
                                                        onChange={(
                                                            value: string,
                                                        ) =>
                                                            setServiceHosts(
                                                                (current) => ({
                                                                    ...current,
                                                                    [service.slug]:
                                                                        value,
                                                                }),
                                                            )
                                                        }
                                                        serverName={
                                                            server || null
                                                        }
                                                        serverIp={
                                                            activeServer?.ip ??
                                                            null
                                                        }
                                                        defaultSubdomain={`${service.slug}-${hostBase}`}
                                                        hideLabel
                                                        disabled={processing}
                                                    />
                                                    {error && (
                                                        <p className="mt-1.5 text-xs text-destructive">
                                                            {error}
                                                        </p>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    <p className="mt-2 text-xs text-muted-foreground">
                                        Domains already connected to this
                                        server&rsquo;s cluster are detected
                                        automatically. You can change this
                                        later.
                                    </p>
                                </div>

                                {eligible.length > 0 && (
                                    <div className="rounded-xl border border-border bg-muted/40 p-5">
                                        <div className="mb-4 flex items-center justify-between border-b border-border/60 pb-3">
                                            <div className="flex items-center gap-2">
                                                <Database className="size-4 text-primary" />
                                                <h3 className="text-sm font-semibold text-foreground">
                                                    Backing Services
                                                </h3>
                                            </div>
                                            <span className="rounded-full bg-border/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                                Pods vs Plex Commons
                                            </span>
                                        </div>
                                        <BackingServicesPicker
                                            project={project}
                                            environment={name || 'staging'}
                                            selected={selectedPlex}
                                            external={externalServices}
                                            onExternalChange={(next) => {
                                                setPlexTouched(true);
                                                setExternalServices(next);
                                            }}
                                            onChange={(next) => {
                                                setPlexTouched(true);
                                                setSelectedPlex(next);
                                            }}
                                            serverName={activeServer?.name}
                                            serverPlex={activeServer?.plex}
                                            disabled={processing}
                                        />
                                        {(project.environments?.local?.plex
                                            ?.length ?? 0) > 0 && (
                                            <p className="mt-2.5 text-xs text-muted-foreground">
                                                Local development uses Plex
                                                Commons for{' '}
                                                <span className="font-medium text-foreground">
                                                    {project.environments?.local?.plex?.join(
                                                        ', ',
                                                    )}
                                                </span>
                                                .
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Drawer Footer */}
                            <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-border bg-muted/30 px-6 py-3.5">
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={handleClose}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    type="submit"
                                    size="sm"
                                    disabled={
                                        name.trim() === '' ||
                                        webHost.trim() === '' ||
                                        processing ||
                                        readyServers.length === 0
                                    }
                                >
                                    <Plus className="size-3" />
                                    <span>
                                        {processing
                                            ? 'Creating…'
                                            : 'Create Environment'}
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

/**
 * Deleting a cloud environment, from the trash button by its picker. When it runs on a server, the
 * default deletes everything (`env:destroy`: what it runs there and in Plex Commons, then its blueprint
 * entry, manifests and deploy workflow); "only from this project" forgets it (`env:remove`) and
 * leaves the server alone.
 */
function RemoveEnvironmentDialog({
    environment,
    onClose,
    project,
    onRemoved,
}: {
    environment: string | null;
    onClose: () => void;
    project: Project;
    onRemoved?: () => void;
}) {
    const [removing, setRemoving] = useState(false);
    const target = environment
        ? project.environments?.[environment]
        : undefined;
    const serverLabel =
        target?.serverName ?? target?.serverContext ?? target?.serverIp ?? null;
    const [everything, setEverything] = useState(true);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        if (environment) {
            setEverything(true);
            window.addEventListener('keydown', handleKeyDown);
        }
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [environment, onClose]);

    if (!environment) return null;

    const destroying = serverLabel !== null && everything;

    const handleRemove = () => {
        setRemoving(true);
        router.post(
            (destroying ? destroyEnvironment : removeEnvironment)(project.id)
                .url,
            { environment },
            {
                preserveScroll: true,
                onSuccess: () => onRemoved?.(),
                onFinish: () => {
                    setRemoving(false);
                    onClose();
                },
            },
        );
    };

    const option = (value: boolean, title: string, body: ReactNode) => (
        <label
            className={`flex cursor-pointer gap-3 rounded-xl p-3 ring-1 transition ${
                everything === value
                    ? 'bg-destructive/5 ring-destructive/40'
                    : 'ring-border hover:bg-muted/50'
            }`}
        >
            <input
                type="radio"
                name="remove-env-scope"
                checked={everything === value}
                onChange={() => setEverything(value)}
                className="mt-0.5 accent-primary"
            />
            <span className="min-w-0">
                <span className="block text-xs font-semibold text-foreground">
                    {title}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                    {body}
                </span>
            </span>
        </label>
    );

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6 backdrop-blur-xs">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="remove-env-dialog-title"
                className="w-full max-w-md rounded-xl bg-card p-6 shadow-2xl ring-1 ring-border"
            >
                <div className="flex items-start gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive ring-1 ring-destructive/20">
                        <Trash2 className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <h3
                            id="remove-env-dialog-title"
                            className="text-base font-semibold text-foreground"
                        >
                            Delete {environment}?
                        </h3>
                        {serverLabel === null ? (
                            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                It isn't on a server, so this removes it from{' '}
                                <code className="font-mono text-foreground">
                                    .larakube.json
                                </code>{' '}
                                with its generated manifests and deploy
                                workflow.
                            </p>
                        ) : null}
                    </div>
                </div>

                {serverLabel !== null ? (
                    <div className="mt-4 space-y-2">
                        {option(
                            true,
                            'Delete everything',
                            <>
                                Its workloads and data on{' '}
                                <span className="font-medium text-foreground">
                                    {serverLabel}
                                </span>
                                , its Plex Commons data (after a database
                                backup), and its manifests and deploy workflow.
                                The server itself keeps running.
                            </>,
                        )}
                        {option(
                            false,
                            'Only remove it from this project',
                            <>
                                Forget it here and delete its generated files;
                                everything on {serverLabel} stays as it is.
                            </>,
                        )}
                    </div>
                ) : null}

                <p className="mt-3 text-xs text-muted-foreground">
                    .env.{environment} and its CI secrets on your Git host are
                    left for you.
                </p>

                <div className="mt-6 flex items-center justify-end gap-2.5">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={removing}
                        onClick={onClose}
                        className="gap-1.5 text-xs"
                    >
                        <XCircle className="size-3.5" />
                        <span>Cancel</span>
                    </Button>
                    <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        disabled={removing}
                        onClick={handleRemove}
                        className="gap-1.5 text-xs"
                    >
                        <Trash2 className="size-3.5" />
                        <span>
                            {removing
                                ? 'Deleting…'
                                : destroying
                                  ? `Delete ${environment} and its data`
                                  : `Remove ${environment}`}
                        </span>
                    </Button>
                </div>
            </div>
        </div>
    );
}

function Step({
    number,
    title,
    done,
    last = false,
    children,
}: {
    number: number;
    title: string;
    done: boolean;
    last?: boolean;
    children: ReactNode;
}) {
    return (
        <div
            className={
                last
                    ? 'flex gap-3.5 pt-3'
                    : 'flex gap-3.5 border-b border-border py-3'
            }
        >
            <span
                className={
                    done
                        ? 'flex size-6 shrink-0 items-center justify-center rounded-full bg-success text-xs font-semibold text-white'
                        : 'flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground'
                }
            >
                {done ? '✓' : number}
            </span>
            <div className="min-w-0 flex-1">
                <p className="mb-1.5 text-sm font-medium">{title}</p>
                {children}
            </div>
        </div>
    );
}

function InitForm({
    project,
    frameworks,
    wizardFrameworks,
    email,
    laravelOptions,
}: {
    project: Project;
    frameworks: Record<string, string>;
    wizardFrameworks: string[];
    email: string;
    laravelOptions?: NewAppQuestion[] | null;
}) {
    const form = useForm<{
        framework: string;
        email: string;
        laravel: NewAppAnswers;
    }>({
        framework: project.detectedFramework ?? 'laravel',
        email,
        laravel: {},
    });
    const { setData } = form;
    const needsEmail = wizardFrameworks.includes(form.data.framework);
    const isLaravel = form.data.framework === 'laravel';
    const questions = useMemo(
        () => laravelOptions?.filter((question) => question.key !== 'frontend'),
        [laravelOptions],
    );
    const errors = form.errors as Record<string, string>;

    useEffect(() => {
        if (isLaravel && laravelOptions === undefined) {
            router.reload({ only: ['laravelOptions'] });
        }
    }, [isLaravel, laravelOptions]);

    useEffect(() => {
        if (questions) {
            setData('laravel', reconcile(questions, defaultAnswers(questions)));
        }
    }, [questions, setData]);

    function submit(event: FormEvent) {
        event.preventDefault();
        form.post(init(project.id).url);
    }

    return (
        <form onSubmit={submit} className="space-y-3">
            <div className="flex items-center gap-2.5">
                <SelectMenu
                    value={form.data.framework}
                    accent="servers"
                    triggerClassName="py-1.5 text-sm"
                    onChange={(value) => setData('framework', value)}
                    options={Object.entries(frameworks).map(
                        ([value, label]) => ({
                            value,
                            label:
                                value === project.detectedFramework
                                    ? `${label} (detected)`
                                    : label,
                        }),
                    )}
                />
                <Button
                    type="submit"
                    size="sm"
                    disabled={
                        form.processing ||
                        (needsEmail && form.data.email.trim() === '') ||
                        (isLaravel && !laravelOptions)
                    }
                >
                    {form.processing ? 'Starting…' : 'Set up'}
                </Button>
            </div>
            {errors.framework && (
                <p className="text-xs text-destructive">{errors.framework}</p>
            )}
            {needsEmail && (
                <label className="block max-w-sm">
                    <span className="mb-1 block text-xs font-medium text-muted-foreground">
                        Your email
                    </span>
                    <input
                        type="email"
                        value={form.data.email}
                        onChange={(event) =>
                            setData('email', event.target.value)
                        }
                        placeholder="you@example.com"
                        spellCheck={false}
                        className="w-full rounded-lg border-0 px-3 py-1.5 text-sm ring-1 ring-border outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-primary"
                    />
                    <span
                        className={cn(
                            'mt-1 block text-xs',
                            errors.email
                                ? 'text-destructive'
                                : 'text-muted-foreground',
                        )}
                    >
                        {errors.email ??
                            "For your site's SSL certificate. It needs a real mail domain."}
                    </span>
                </label>
            )}
            {isLaravel &&
                (questions ? (
                    <div className="space-y-3">
                        <FrameworkFields
                            fields={questions}
                            errorPrefix="laravel"
                            answers={form.data.laravel}
                            errors={errors}
                            onChange={(answers) => setData('laravel', answers)}
                        />
                    </div>
                ) : laravelOptions === null ? (
                    <p className="text-xs text-warning">
                        This LaraKube CLI is too old to set up Laravel apps from
                        here. Update it from Setup.
                    </p>
                ) : (
                    <div className="h-10 animate-pulse rounded-lg bg-muted/50" />
                ))}
        </form>
    );
}

/** The live status of the most recent `init-project` run, shown next to InitForm wherever it appears. */
function InitStatus({ latestRun }: { latestRun: ProjectRun | null }) {
    if (latestRun?.kind !== 'init-project') {
        return null;
    }

    return (
        <p
            className={cn(
                'mt-2 text-xs',
                latestRun.status === 'succeeded'
                    ? 'font-medium text-success'
                    : latestRun.status === 'running'
                      ? 'animate-pulse font-medium text-primary'
                      : 'text-destructive',
            )}
        >
            {latestRun.status === 'succeeded' && '✓ Framework initialized.'}
            {latestRun.status === 'running' && 'Setting up for LaraKube…'}
            {latestRun.status === 'failed' && 'Failed to set up project.'}
        </p>
    );
}

function LocalClusterCard({
    project,
    runs,
    liveReload,
    pods = [],
    healthMetrics,
    podMetrics,
}: {
    project: Project;
    runs: RecentRun[];
    liveReload: {
        state: LiveReloadState | null;
        pending: boolean;
        setEnabled: (enabled: boolean) => void;
    };
    pods?: PodInfo[];
    healthMetrics?: HealthMetrics | null;
    podMetrics?: PodMetrics | null;
}) {
    const [confirmDownOpen, setConfirmDownOpen] = useState(false);
    const [tearingDown, setTearingDown] = useState(false);

    const handleDown = () => {
        if (tearingDown) return;
        setTearingDown(true);
        router.post(
            down(project.id).url,
            {},
            {
                preserveScroll: true,
                preserveState: true,
                onFinish: () => {
                    setTearingDown(false);
                    setConfirmDownOpen(false);
                },
            },
        );
    };

    const PREVIEWABLE_FRAMEWORKS = ['astro', 'vite', 'docusaurus', 'nextjs'];
    const isPreviewable = PREVIEWABLE_FRAMEWORKS.includes(
        project.framework ?? '',
    );

    const activePreviewLifecycle = runs.find(
        (run) =>
            ['preview-up-project', 'preview-down-project'].includes(
                run.kind ?? '',
            ) && run.status === 'running',
    );
    const isPreviewBusy = Boolean(activePreviewLifecycle);

    const previewPod = pods?.find(
        (p) => p.component === 'web-preview' || p.name.includes('web-preview'),
    );
    const isPreviewActive = Boolean(
        previewPod && previewPod.phase === 'Running',
    );

    const activeLifecycle = runs.find(
        (run) =>
            [
                'up-project',
                'down-project',
                'start-project',
                'stop-project',
            ].includes(run.kind ?? '') &&
            run.status === 'running' &&
            (run.environment === 'local' ||
                run.label.includes('(local)') ||
                !run.label.includes('(')),
    );

    const latestLifecycleRun = runs.find(
        (run) =>
            [
                'up-project',
                'down-project',
                'start-project',
                'stop-project',
            ].includes(run.kind ?? '') &&
            ['succeeded', 'running'].includes(run.status) &&
            (run.environment === 'local' ||
                run.label.includes('(local)') ||
                !run.label.includes('(')),
    );

    const hasRunningPods = Boolean(
        pods && pods.some((p) => p.phase === 'Running'),
    );
    const hasAnyPods = Boolean(pods && pods.length > 0);

    const isLiveUp = Boolean(healthMetrics?.isUp);
    const hasActivePods = Boolean(
        podMetrics?.available &&
        Object.values(podMetrics.components ?? {}).some(
            (c) => (c.podCount ?? 0) > 0,
        ),
    );

    const status: 'running' | 'stopped' | 'down' | 'busy' = useMemo(() => {
        if (activeLifecycle) return 'busy';

        // 1. Live pod truth: If pods are currently running in the cluster, the workload is running!
        if (hasRunningPods || isLiveUp || hasActivePods) {
            return 'running';
        }

        // 2. If pods exist in cluster but aren't in Running phase yet (e.g. ContainerCreating), it's starting/running
        if (hasAnyPods) {
            return 'running';
        }

        // 3. When there are no pods, derive state from the latest local lifecycle run:
        if (
            latestLifecycleRun?.kind === 'stop-project' &&
            latestLifecycleRun?.status === 'succeeded'
        ) {
            return 'stopped';
        }

        if (
            latestLifecycleRun?.kind === 'down-project' &&
            latestLifecycleRun?.status === 'succeeded'
        ) {
            return 'down';
        }

        if (
            ['up-project', 'start-project'].includes(
                latestLifecycleRun?.kind ?? '',
            ) &&
            latestLifecycleRun?.status === 'succeeded'
        ) {
            return 'running';
        }

        return 'down';
    }, [
        activeLifecycle,
        hasRunningPods,
        isLiveUp,
        hasActivePods,
        hasAnyPods,
        latestLifecycleRun,
    ]);

    const effectiveTld =
        project.effectiveTld || project.localTld || project.globalTld || 'kube';
    const domain = `${project.name}.${effectiveTld}`;

    const isBusy = Boolean(activeLifecycle);
    const canUp = !isBusy;
    const canStart = !isBusy && status === 'stopped';
    const canStop = !isBusy && status === 'running';
    const canDown = !isBusy && (status === 'running' || status === 'stopped');

    return (
        <Card label="Local Development">
            <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-foreground">
                                https://{domain}
                            </span>
                            <ExternalLinkButton
                                url={`https://${domain}`}
                                className="inline-flex cursor-pointer items-center gap-1 text-xs text-primary hover:underline"
                            >
                                <span>Open</span>
                                <ExternalLink className="size-3" />
                            </ExternalLinkButton>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Local cluster address (Traefik SSL)
                        </p>
                    </div>

                    {/* Status Badge */}
                    <div className="flex items-center gap-2">
                        {status === 'running' && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
                                <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />
                                Running
                            </span>
                        )}
                        {status === 'stopped' && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-600 ring-1 ring-amber-500/20 dark:text-amber-400">
                                <span className="size-1.5 rounded-full bg-amber-500" />
                                Stopped (Paused)
                            </span>
                        )}
                        {status === 'down' && (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-500/10 px-2.5 py-1 text-xs font-medium text-zinc-500 ring-1 ring-zinc-500/20 dark:text-zinc-400">
                                <span className="size-1.5 rounded-full bg-zinc-400" />
                                Down (Offline)
                            </span>
                        )}
                        {status === 'busy' && activeLifecycle && (
                            <Link
                                href={showRun(activeLifecycle.id).url}
                                className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary ring-1 ring-primary/20 hover:underline"
                            >
                                <LiveDot size="sm" />
                                {activeLifecycle.label}…
                            </Link>
                        )}
                    </div>
                </div>

                {/* Lifecycle Controls Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Up / Rebuild */}
                        <Form action={up(project.id)}>
                            {({ processing }) => (
                                <Button
                                    type="submit"
                                    variant={
                                        status === 'down'
                                            ? 'primary'
                                            : 'secondary'
                                    }
                                    size="sm"
                                    disabled={!canUp || processing}
                                    title={
                                        status === 'running'
                                            ? 'Re-orchestrate and restart containers on local cluster (larakube up)'
                                            : 'Build and start local cluster workloads (larakube up)'
                                    }
                                >
                                    <ArrowUpCircle className="size-3.5" />
                                    <span>
                                        {processing
                                            ? 'Starting…'
                                            : status === 'running'
                                              ? 'Rebuild / Up'
                                              : 'Up (Build & Run)'}
                                    </span>
                                </Button>
                            )}
                        </Form>

                        {/* Reload Workers */}
                        {status === 'running' &&
                            ((
                                (project.environments?.local?.features as
                                    | string[]
                                    | undefined) ??
                                project.features ??
                                []
                            ).some((f: string) =>
                                [
                                    'horizon',
                                    'queues',
                                    'octane',
                                    'reverb',
                                ].includes(f),
                            ) ||
                                project.serverVariation === 'frankenphp') && (
                                <Form action={reloadLifecycle(project.id)}>
                                    {({ processing }) => (
                                        <>
                                            <input
                                                type="hidden"
                                                name="environment"
                                                value="local"
                                            />
                                            <Button
                                                type="submit"
                                                variant="secondary"
                                                size="sm"
                                                disabled={processing}
                                                title="Gracefully restart long-running PHP workers (Horizon, queue workers, Octane, Reverb) to load updated code (larakube reload)"
                                            >
                                                <RotateCw
                                                    className={cn(
                                                        'size-3.5',
                                                        processing &&
                                                            'animate-spin',
                                                    )}
                                                />
                                                <span>
                                                    {processing
                                                        ? 'Reloading…'
                                                        : 'Reload Workers'}
                                                </span>
                                            </Button>
                                        </>
                                    )}
                                </Form>
                            )}

                        {/* Start (Resume) */}
                        <Form action={startLifecycle(project.id)}>
                            {({ processing }) => (
                                <Button
                                    type="submit"
                                    variant={
                                        status === 'stopped'
                                            ? 'primary'
                                            : 'secondary'
                                    }
                                    size="sm"
                                    disabled={!canStart || processing}
                                    title={
                                        status === 'running'
                                            ? 'Workloads are already running'
                                            : status === 'down'
                                              ? 'Project is down. Run Up first.'
                                              : 'Resume paused workloads (larakube start)'
                                    }
                                >
                                    <Play className="size-3.5" />
                                    <span>
                                        {processing ? 'Starting…' : 'Start'}
                                    </span>
                                </Button>
                            )}
                        </Form>

                        {/* Stop (Pause) */}
                        <Form action={stopLifecycle(project.id)}>
                            {({ processing }) => (
                                <Button
                                    type="submit"
                                    variant="secondary"
                                    size="sm"
                                    disabled={!canStop || processing}
                                    title={
                                        status === 'stopped'
                                            ? 'Workloads are already stopped'
                                            : status === 'down'
                                              ? 'Project is down'
                                              : 'Pause workloads to save CPU & RAM (larakube stop)'
                                    }
                                >
                                    <Square className="size-3.5" />
                                    <span>
                                        {processing ? 'Stopping…' : 'Stop'}
                                    </span>
                                </Button>
                            )}
                        </Form>
                    </div>

                    {/* Down (Destructive / Teardown) */}
                    <div>
                        <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            disabled={!canDown}
                            onClick={() => setConfirmDownOpen(true)}
                            title={
                                status === 'down'
                                    ? 'Local cluster environment is already down'
                                    : 'Tear down local Kubernetes pods and services (larakube down)'
                            }
                        >
                            <PowerOff className="size-3.5" />
                            <span>Down</span>
                        </Button>
                    </div>
                </div>

                {/* Production Preview for UI Frameworks */}
                {isPreviewable && (
                    <div className="border-t border-border pt-3.5">
                        {isPreviewActive ? (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-3">
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono text-xs font-semibold text-foreground">
                                            https://preview.{project.name}.
                                            {effectiveTld}
                                        </span>
                                        <ExternalLinkButton
                                            url={`https://preview.${project.name}.${effectiveTld}`}
                                            className="inline-flex cursor-pointer items-center gap-1 text-xs text-primary hover:underline"
                                        >
                                            <span>Open</span>
                                            <ExternalLink className="size-3" />
                                        </ExternalLinkButton>
                                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
                                            <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />
                                            Preview Active (Caddy)
                                        </span>
                                    </div>
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                        Running alongside dev server · Static
                                        bundle with production cache & security
                                        headers
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Form action={previewUpRoute(project.id)}>
                                        {({ processing }) => (
                                            <Button
                                                type="submit"
                                                variant="secondary"
                                                size="sm"
                                                disabled={
                                                    isPreviewBusy || processing
                                                }
                                                title="Rebuild static bundle and restart preview container (larakube preview:up)"
                                                className="gap-1.5"
                                            >
                                                <RotateCw
                                                    className={cn(
                                                        'size-3.5',
                                                        (processing ||
                                                            isPreviewBusy) &&
                                                            'animate-spin',
                                                    )}
                                                />
                                                <span>
                                                    {processing || isPreviewBusy
                                                        ? 'Rebuilding…'
                                                        : 'Rebuild'}
                                                </span>
                                            </Button>
                                        )}
                                    </Form>
                                    <Form action={previewDownRoute(project.id)}>
                                        {({ processing }) => (
                                            <Button
                                                type="submit"
                                                variant="secondary"
                                                size="sm"
                                                disabled={
                                                    isPreviewBusy || processing
                                                }
                                                title="Stop and tear down preview workload (larakube preview:down)"
                                                className="gap-1.5 hover:border-destructive/40 hover:text-destructive"
                                            >
                                                <PowerOff className="size-3.5" />
                                                <span>
                                                    {processing
                                                        ? 'Stopping…'
                                                        : 'Stop Preview'}
                                                </span>
                                            </Button>
                                        )}
                                    </Form>
                                </div>
                            </div>
                        ) : (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 bg-muted/40 px-3.5 py-2.5">
                                <div className="flex items-center gap-2.5">
                                    <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-card text-muted-foreground ring-1 ring-border">
                                        <Eye className="size-3.5" />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-semibold text-foreground">
                                                Production Preview
                                            </span>
                                            <span className="rounded bg-border/60 px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                                                Caddy
                                            </span>
                                        </div>
                                        <p className="text-xs text-muted-foreground">
                                            Rehearse static production bundle
                                            with production headers locally
                                        </p>
                                    </div>
                                </div>
                                <Form action={previewUpRoute(project.id)}>
                                    {({ processing }) => (
                                        <Button
                                            type="submit"
                                            variant="secondary"
                                            size="sm"
                                            disabled={
                                                isPreviewBusy || processing
                                            }
                                            title="Build production bundle and serve with Caddy at preview URL (larakube preview:up)"
                                            className="gap-1.5"
                                        >
                                            <Eye className="size-3.5" />
                                            <span>
                                                {processing || isPreviewBusy
                                                    ? 'Starting Preview…'
                                                    : 'Preview Production Build'}
                                            </span>
                                        </Button>
                                    )}
                                </Form>
                            </div>
                        )}
                    </div>
                )}

                <LiveReloadRow
                    state={liveReload.state}
                    pending={liveReload.pending}
                    running={status === 'running'}
                    onToggle={liveReload.setEnabled}
                />

                <div className="border-t border-border pt-2.5">
                    <ProjectTldForm project={project} />
                </div>
            </div>

            {/* Confirmation Modal for Down */}
            {confirmDownOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
                    <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-2xl">
                        <div className="flex items-start gap-3.5">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive ring-1 ring-destructive/20">
                                <PowerOff className="size-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <h3 className="text-base font-semibold text-foreground">
                                    Tear Down Local Environment?
                                </h3>
                                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                    This will run{' '}
                                    <code className="rounded bg-muted/50 px-1 py-0.5 font-mono text-foreground">
                                        larakube down
                                    </code>{' '}
                                    to remove all Kubernetes pods, deployments,
                                    services, and ingress for{' '}
                                    <strong className="text-foreground">
                                        {project.name}
                                    </strong>{' '}
                                    on your local cluster.
                                </p>
                                <p className="mt-2 text-xs text-muted-foreground">
                                    Your project files, source repository, and
                                    database volumes remain safe and untouched.
                                </p>
                            </div>
                        </div>

                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={tearingDown}
                                onClick={() => setConfirmDownOpen(false)}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="button"
                                variant="dangerFill"
                                size="sm"
                                disabled={tearingDown}
                                onClick={handleDown}
                            >
                                <PowerOff className="size-3.5" />
                                <span>
                                    {tearingDown
                                        ? 'Tearing down…'
                                        : 'Confirm Down'}
                                </span>
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </Card>
    );
}

function ProjectTldForm({ project }: { project: Project }) {
    const [tldValue, setTldValue] = useState(project.localTld ?? '');

    return (
        <Form
            action={setProjectTld(project.id)}
            className="flex items-center gap-2 text-xs"
        >
            {({ processing }) => (
                <>
                    <span className="text-muted-foreground">TLD override:</span>
                    <SelectMenu
                        name="tld"
                        value={tldValue}
                        triggerClassName="h-7 px-2 py-0.5 text-xs"
                        onChange={setTldValue}
                        options={[
                            {
                                value: '',
                                label: `Default (.${project.globalTld || 'kube'})`,
                            },
                            { value: 'test', label: '.test' },
                            { value: 'kube', label: '.kube' },
                            { value: 'localhost', label: '.localhost' },
                            { value: 'local', label: '.local' },
                            { value: 'internal', label: '.internal' },
                        ]}
                    />
                    <Button
                        type="submit"
                        variant="secondary"
                        size="sm"
                        disabled={
                            processing || tldValue === (project.localTld ?? '')
                        }
                    >
                        {processing ? (
                            <RotateCw className="size-3 animate-spin" />
                        ) : (
                            <Save className="size-3" />
                        )}
                        <span>{processing ? 'Saving…' : 'Save'}</span>
                    </Button>
                </>
            )}
        </Form>
    );
}

function ProjectSettingsCard({ project }: { project: Project }) {
    const [confirmHealOpen, setConfirmHealOpen] = useState(false);
    const [healing, setHealing] = useState(false);
    const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
    const [deleteFolder, setDeleteFolder] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const handleDelete = () => {
        setDeleting(true);
        router.delete(destroy(project.id).url, {
            data: { delete_folder: deleteFolder },
            onFinish: () => setDeleting(false),
        });
    };

    const handleHeal = () => {
        setHealing(true);
        router.post(
            `/projects/${project.id}/heal`,
            {},
            {
                preserveScroll: true,
                preserveState: true,
                onFinish: () => {
                    setHealing(false);
                    setConfirmHealOpen(false);
                },
            },
        );
    };

    return (
        <Card label="Project Settings">
            <div className="divide-y divide-border">
                {/* Infrastructure Maintenance */}
                <div className="flex flex-col gap-3 pb-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                        <h4 className="text-xs font-semibold text-foreground">
                            Infrastructure Maintenance
                        </h4>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            Regenerates Dockerfiles and Kubernetes manifests
                            from your blueprint DNA without touching databases
                            or live workloads.
                        </p>
                    </div>
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={healing}
                        onClick={() => setConfirmHealOpen(true)}
                        className="shrink-0 gap-1.5"
                        title="Regenerate manifests from .larakube.json"
                    >
                        <HeartPulse className="size-3.5 text-primary" />
                        <span>
                            {healing ? 'Healing…' : 'Heal Infrastructure'}
                        </span>
                    </Button>
                </div>

                {/* Remove Project */}
                <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                        <h4 className="text-xs font-semibold text-foreground">
                            Remove from LaraKube Desktop
                        </h4>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            Only forgets the project in Desktop by default. Your
                            local files, database, and cloud servers stay
                            untouched unless you choose to delete the folder
                            too.
                        </p>
                    </div>
                    <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => setConfirmDeleteOpen(true)}
                        className="shrink-0 gap-1.5"
                    >
                        <Trash2 className="size-3.5" />
                        <span>Remove from LaraKube Desktop</span>
                    </Button>
                </div>
            </div>

            {/* Confirmation Modal for Heal */}
            {confirmHealOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
                    <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-2xl">
                        <div className="flex items-start gap-3.5">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                                <HeartPulse className="size-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <h3 className="text-base font-semibold text-foreground">
                                    Heal Project Infrastructure?
                                </h3>
                                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                    This runs{' '}
                                    <code className="rounded bg-muted/50 px-1 py-0.5 font-mono text-foreground">
                                        larakube heal --force --prune
                                    </code>{' '}
                                    to regenerate your{' '}
                                    <code className="font-mono text-foreground">
                                        .infrastructure/k8s/
                                    </code>{' '}
                                    manifests,{' '}
                                    <code className="font-mono text-foreground">
                                        Dockerfile.php
                                    </code>
                                    , and{' '}
                                    <code className="font-mono text-foreground">
                                        Dockerfile.node
                                    </code>{' '}
                                    matching your blueprint.
                                </p>
                                <p className="mt-2 text-xs font-medium text-foreground">
                                    Your databases, persistent storage, and live
                                    cluster state will remain untouched.
                                </p>
                            </div>
                        </div>

                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={healing}
                                onClick={() => setConfirmHealOpen(false)}
                                className="gap-1.5 text-xs"
                            >
                                <XCircle className="size-3.5" />
                                <span>Cancel</span>
                            </Button>
                            <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                disabled={healing}
                                onClick={handleHeal}
                                className="gap-1.5 text-xs"
                            >
                                <HeartPulse
                                    className={cn(
                                        'size-3.5',
                                        healing && 'animate-spin',
                                    )}
                                />
                                <span>
                                    {healing
                                        ? 'Healing…'
                                        : 'Heal Infrastructure'}
                                </span>
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirmation Modal for Remove / Delete */}
            {confirmDeleteOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
                    <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-2xl">
                        <div className="flex items-start gap-3.5">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive ring-1 ring-destructive/30">
                                <Trash2 className="size-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <h3 className="text-base font-semibold text-foreground">
                                    Remove "{project.name ?? project.path}" from
                                    LaraKube Desktop?
                                </h3>
                                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                    Only forgets the project in Desktop. Your
                                    local files, database, and cloud servers
                                    stay untouched — unless you check the box
                                    below.
                                </p>

                                <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg bg-muted/50 p-3 ring-1 ring-border">
                                    <input
                                        type="checkbox"
                                        checked={deleteFolder}
                                        onChange={(e) =>
                                            setDeleteFolder(e.target.checked)
                                        }
                                        className="mt-0.5 size-3.5 rounded border-border text-destructive accent-primary focus:ring-destructive"
                                    />
                                    <span className="text-xs leading-relaxed text-foreground">
                                        Also permanently delete the local folder
                                        at{' '}
                                        <span className="font-mono text-foreground">
                                            {project.path}
                                        </span>
                                        {deleteFolder && (
                                            <span className="mt-1 block font-medium text-destructive">
                                                This cannot be undone.
                                            </span>
                                        )}
                                    </span>
                                </label>
                            </div>
                        </div>

                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={deleting}
                                onClick={() => {
                                    setConfirmDeleteOpen(false);
                                    setDeleteFolder(false);
                                }}
                                className="gap-1.5 text-xs"
                            >
                                <XCircle className="size-3.5" />
                                <span>Cancel</span>
                            </Button>
                            <Button
                                type="button"
                                variant="dangerFill"
                                size="sm"
                                disabled={deleting}
                                onClick={handleDelete}
                                className="gap-1.5 text-xs"
                            >
                                <Trash2 className="size-3.5" />
                                <span>
                                    {deleting
                                        ? 'Removing…'
                                        : deleteFolder
                                          ? 'Remove & Delete Folder'
                                          : 'Remove'}
                                </span>
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </Card>
    );
}
