import {
    Deferred,
    Form,
    Head,
    Link,
    router,
    usePage,
    usePoll,
} from '@inertiajs/react';
import { useEffect, useState } from 'react';
import {
    Laptop,
    Cloud,
    Code2,
    ArrowUpCircle,
    ChevronDown,
    ExternalLink,
    Terminal,
    Share2,
    Trash2,
    Globe,
    Server,
    Plus,
    X,
} from 'lucide-react';
import LiveDot from '@/components/live-dot';
import BackingServicesCard from '@/components/backing-services-card';
import BoxProjectActions from '@/components/box-project-actions';
import Button, { buttonClass } from '@/components/button';
import Card from '@/components/card';
import CopyButton from '@/components/copy-button';
import EditorLogo from '@/components/editor-logo';
import EnvironmentSecretsCard from '@/components/environment-secrets-card';
import FrameworkBadge from '@/components/framework-badge';
import { ListRow, TwoLine } from '@/components/list-row';
import PageHeader from '@/components/page-header';
import ProjectTerminalCard, {
    type ProjectRun,
} from '@/components/project-terminal-card';
import RecentRunsCard, { type RecentRun } from '@/components/recent-runs-card';
import Redactable from '@/components/redactable';
import SelectMenu from '@/components/select-menu';
import StatusPill from '@/components/status-pill';
import WorkloadScalingCard from '@/components/workload-scaling-card';
import { cn } from '@/lib/utils';
import { ExternalLinkButton } from '@/lib/open-external';
import { show as showBox, shareDomainPage } from '@/routes/devboxes';
import { index } from '@/routes/projects';
import { providerLabels } from '@/types/larakube';
import type {
    BackingServices,
    DevBoxProject,
    Project,
    ProjectEnvironment,
} from '@/types/larakube';
import { useRunReload } from '@/lib/native-events';

type ReadyServer = {
    name: string;
    ip: string | null;
    provider?: string | null;
};

type Props = {
    box: string;
    name: string;
    devBox?: {
        name: string;
        ip: string | null;
        sshKey: string | null;
    };
    details?: DevBoxProject | { state: 'unreachable' | 'missing' };
    blueprint?: Project | null;
    backing?: BackingServices | null;
    sharing?: Sharing | null;
    endpoints?: {
        operate: string;
        environments?: string;
        scaling: {
            replicas: string;
            autoscale: string;
            resources: string;
        };
        dotenv: {
            status: string;
            push: string;
            pull: string;
        };
    };
    runs: RecentRun[];
    latestRun: ProjectRun | null;
    readyServers?: ReadyServer[];
};

const DEVBOX_PROJECT_TABS = [
    { key: 'overview', label: 'Overview' },
    { key: 'configuration', label: 'Configuration' },
] as const;

type DevBoxProjectTab = (typeof DEVBOX_PROJECT_TABS)[number]['key'];

/** The tab named in `?tab=`, so a reload or a shared link opens the same one. */
function initialDevBoxTab(pageUrl: string): DevBoxProjectTab {
    const requested = new URL(pageUrl, 'http://localhost').searchParams.get(
        'tab',
    );

    return DEVBOX_PROJECT_TABS.some((tab) => tab.key === requested)
        ? (requested as DevBoxProjectTab)
        : 'overview';
}

/** The environment named in `?env=`, falling back to `local` when absent or unknown. */
function initialDevBoxEnv(pageUrl: string, blueprint?: Project | null): string {
    const requested = new URL(pageUrl, 'http://localhost').searchParams.get(
        'env',
    );
    if (!requested || requested === 'local') {
        return 'local';
    }

    const hasCloudEnv = Object.values(blueprint?.environments ?? {}).some(
        (env) => !env.isLocal && env.name === requested,
    );

    return hasCloudEnv ? requested : 'local';
}

export default function ShowDevBoxProject({
    box,
    name,
    devBox,
    details,
    blueprint,
    backing,
    sharing,
    endpoints,
    runs,
    latestRun,
    readyServers = [],
}: Props) {
    const { url: pageUrl } = usePage();
    const [activeEnv, setActiveEnv] = useState(() =>
        initialDevBoxEnv(pageUrl, blueprint),
    );
    const [tab, setTab] = useState<DevBoxProjectTab>(() =>
        initialDevBoxTab(pageUrl),
    );
    const [addEnvModalOpen, setAddEnvModalOpen] = useState(false);
    const [envMenuVersion, setEnvMenuVersion] = useState(0);

    function selectTab(next: DevBoxProjectTab) {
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

    useRunReload(['runs', 'latestRun', 'details'], (run) => run.server === box);

    // Follow an action that is still running until it finishes.
    usePoll(
        2000,
        { only: ['runs', 'latestRun', 'details'] },
        { autoStart: latestRun?.status === 'running', keepAlive: false },
    );

    const environments = blueprint?.environments ?? {
        local: {
            name: 'local',
            isLocal: true,
            webHost: `${name}.${blueprint?.localTld || 'kube'}`,
            serverIp: null,
            plex: [],
            managed: [],
            components: ['web'],
            replicas: {},
            autoscale: {},
            resources: {},
            ci: {
                platform: 'github',
                repoSlug: null,
                hasWorkflow: false,
                branch: 'main',
                registry: null,
                securityAudit: null,
            },
        },
    };

    const currentEnvConfig: ProjectEnvironment = environments[activeEnv] ??
        environments['local'] ?? {
            name: activeEnv,
            isLocal: activeEnv === 'local',
            webHost: null,
            serverIp: null,
            plex: [],
            managed: [],
            components: ['web'],
            replicas: {},
            autoscale: {},
            resources: {},
            ci: {
                platform: 'github',
                repoSlug: null,
                hasWorkflow: false,
                branch: 'main',
                registry: null,
                securityAudit: null,
            },
        };

    const cloudEnvs = Object.values(environments).filter((e) => !e.isLocal);

    return (
        <>
            <Head title={`${name} · ${box}`} />
            <Link
                href={index({ query: { box } }).url}
                preserveScroll
                className="mb-3 inline-block text-xs text-muted-foreground hover:text-foreground"
            >
                ← Projects
            </Link>

            <Deferred
                data="details"
                fallback={
                    <PageHeader title={name} meta={<span>On {box}</span>} />
                }
            >
                <Header
                    box={box}
                    name={name}
                    devBox={devBox}
                    details={details}
                />
            </Deferred>

            <Deferred
                data="details"
                fallback={
                    <div className="h-40 animate-pulse rounded-xl bg-card ring-1 ring-border" />
                }
            >
                {details && !('state' in details) ? (
                    <div className="space-y-5">
                        {/* Unified Section Tabs + Environment Dropdown Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border">
                            <div
                                role="tablist"
                                aria-label={`${name} sections`}
                                className="flex gap-1"
                            >
                                {DEVBOX_PROJECT_TABS.map((item) => (
                                    <button
                                        key={item.key}
                                        type="button"
                                        role="tab"
                                        aria-selected={tab === item.key}
                                        onClick={() => selectTab(item.key)}
                                        className={cn(
                                            '-mb-px cursor-pointer border-b-2 px-3 py-2.5 text-sm font-medium transition',
                                            tab === item.key
                                                ? 'border-foreground text-foreground'
                                                : 'border-transparent text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        {item.label}
                                    </button>
                                ))}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pb-1.5">
                                <div className="flex h-8 items-center gap-2 rounded-lg bg-card pl-2.5 ring-1 ring-border">
                                    <span className="text-xs text-muted-foreground">
                                        Environment
                                    </span>
                                    <SelectMenu
                                        key={envMenuVersion}
                                        value={activeEnv}
                                        onChange={handleSelectEnv}
                                        align="right"
                                        panelLabel="Project Environments"
                                        aria-label="Select project environment"
                                        triggerClassName="h-8 rounded-lg bg-transparent px-2 text-xs font-semibold ring-0 hover:ring-0"
                                        options={[
                                            {
                                                value: 'local',
                                                label: 'DevBox Local',
                                                icon: (
                                                    <Laptop className="size-3.5 shrink-0 text-primary" />
                                                ),
                                                badge:
                                                    details.local ===
                                                    'running' ? (
                                                        <span className="size-2 rounded-full bg-emerald-500 ring-2 ring-emerald-500/20" />
                                                    ) : undefined,
                                                description:
                                                    details.environments?.[0]
                                                        ?.host ??
                                                    environments.local
                                                        ?.webHost ??
                                                    box,
                                            },
                                            ...cloudEnvs.map((env) => {
                                                const isDeploying = runs.some(
                                                    (r) =>
                                                        r.kind ===
                                                            'deploy-app' &&
                                                        r.status ===
                                                            'running' &&
                                                        (r.label.includes(
                                                            `(${env.name})`,
                                                        ) ||
                                                            (!r.label.includes(
                                                                '(',
                                                            ) &&
                                                                env.name ===
                                                                    'production')),
                                                );

                                                return {
                                                    value: env.name,
                                                    label: (
                                                        <span className="capitalize">
                                                            {env.name}
                                                        </span>
                                                    ),
                                                    icon: (
                                                        <Cloud className="size-3.5 shrink-0 text-sky-500" />
                                                    ),
                                                    badge: isDeploying ? (
                                                        <LiveDot />
                                                    ) : undefined,
                                                    description:
                                                        env.webHost ??
                                                        env.serverName ??
                                                        'Cloud environment',
                                                };
                                            }),
                                        ]}
                                        footer={
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEnvMenuVersion(
                                                        (v) => v + 1,
                                                    );
                                                    setAddEnvModalOpen(true);
                                                }}
                                                className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-primary transition hover:bg-primary/10"
                                            >
                                                <Plus className="size-3.5 shrink-0" />
                                                <span>
                                                    Create new environment…
                                                </span>
                                            </button>
                                        }
                                    />
                                </div>

                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setAddEnvModalOpen(true)}
                                    title="Create a cloud environment, such as staging or production"
                                >
                                    <Plus className="size-3.5" />
                                    <span>New Environment</span>
                                </Button>

                                {activeEnv !== 'local' &&
                                    endpoints?.operate && (
                                        <Button
                                            variant="primary"
                                            size="sm"
                                            onClick={() => {
                                                router.post(
                                                    `${endpoints.operate}/deploy`,
                                                    { environment: activeEnv },
                                                    { preserveScroll: true },
                                                );
                                            }}
                                        >
                                            <ArrowUpCircle className="size-3.5" />
                                            <span>Deploy to {activeEnv}</span>
                                        </Button>
                                    )}
                            </div>
                        </div>

                        {tab === 'overview' && (
                            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
                                <div className="flex flex-col gap-5">
                                    {activeEnv === 'local' ? (
                                        <>
                                            <DevelopmentCard
                                                box={box}
                                                project={details}
                                            />

                                            <Deferred
                                                data="sharing"
                                                fallback={
                                                    <div className="h-24 animate-pulse rounded-xl bg-card ring-1 ring-border" />
                                                }
                                            >
                                                <SharingCard
                                                    box={box}
                                                    project={details}
                                                    sharing={sharing}
                                                />
                                            </Deferred>

                                            <Deferred
                                                data="backing"
                                                fallback={
                                                    <div className="h-40 animate-pulse rounded-xl bg-card ring-1 ring-border" />
                                                }
                                            >
                                                <BackingServicesCard
                                                    label="Backing Services · DEVBOX LOCAL"
                                                    services={backing}
                                                    hasCommons={
                                                        backing?.commons ??
                                                        false
                                                    }
                                                />
                                            </Deferred>
                                        </>
                                    ) : (
                                        <>
                                            <CloudEnvironmentCard
                                                envName={activeEnv}
                                                envConfig={currentEnvConfig}
                                                endpoints={endpoints}
                                            />

                                            <Deferred
                                                data="backing"
                                                fallback={
                                                    <div className="h-40 animate-pulse rounded-xl bg-card ring-1 ring-border" />
                                                }
                                            >
                                                <BackingServicesCard
                                                    label={`Backing Services · ${activeEnv.toUpperCase()}`}
                                                    services={backing}
                                                    hasCommons={
                                                        backing?.commons ??
                                                        false
                                                    }
                                                />
                                            </Deferred>
                                        </>
                                    )}

                                    {latestRun && (
                                        <ProjectTerminalCard run={latestRun} />
                                    )}
                                </div>

                                <div className="flex flex-col gap-5">
                                    <DevBoxConnectionCard
                                        box={box}
                                        project={details}
                                        devBox={devBox}
                                    />
                                    <RecentRunsCard
                                        runs={runs}
                                        activeEnv={activeEnv}
                                    />
                                </div>
                            </div>
                        )}

                        {tab === 'configuration' && (
                            <div className="space-y-5">
                                <EnvironmentSecretsCard
                                    project={{ name }}
                                    activeEnv={activeEnv}
                                    activeEnvConfig={currentEnvConfig}
                                    customEndpoints={endpoints?.dotenv}
                                />

                                <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
                                    <div className="flex flex-col gap-5">
                                        <WorkloadScalingCard
                                            project={{ name }}
                                            activeEnv={activeEnv}
                                            activeEnvConfig={currentEnvConfig}
                                            customEndpoints={endpoints?.scaling}
                                        />
                                    </div>

                                    <div className="flex flex-col gap-5">
                                        <DevBoxConnectionCard
                                            box={box}
                                            project={details}
                                            devBox={devBox}
                                        />
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Add Environment Modal Popup */}
                        <AddEnvironmentDialog
                            open={addEnvModalOpen}
                            onClose={() => setAddEnvModalOpen(false)}
                            box={box}
                            project={name}
                            endpoint={
                                endpoints?.environments ??
                                `/dev-boxes/${box}/projects/${name}/environments`
                            }
                            readyServers={readyServers ?? []}
                            onCreated={(newEnv) => handleSelectEnv(newEnv)}
                        />
                    </div>
                ) : (
                    <Card tone="warn">
                        <p className="text-sm">
                            {details &&
                            'state' in details &&
                            details.state === 'missing'
                                ? `${box} answered, but ${name} is not in ~/projects there. Only apps in that folder are listed.`
                                : `${box} did not answer in time. It may be busy (an Up can take a while on a small box) or unreachable. Reload in a moment.`}
                        </p>
                    </Card>
                )}
            </Deferred>
        </>
    );
}

function resolveIdeForFramework(framework?: string | null): {
    slug: string;
    name: string;
} {
    const fw = framework?.toLowerCase() ?? '';
    if (['django', 'fastapi'].includes(fw)) {
        return { slug: 'pycharm', name: 'PyCharm (JetBrains Gateway)' };
    }
    if (['go', 'gin'].includes(fw)) {
        return { slug: 'goland', name: 'GoLand (JetBrains Gateway)' };
    }
    if (['rust', 'axum'].includes(fw)) {
        return { slug: 'rustrover', name: 'RustRover (JetBrains Gateway)' };
    }
    if (
        [
            'nextjs',
            'next',
            'vite',
            'astro',
            'vue',
            'react',
            'docusaurus',
        ].includes(fw)
    ) {
        return { slug: 'webstorm', name: 'WebStorm (JetBrains Gateway)' };
    }
    return { slug: 'phpstorm', name: 'PhpStorm (JetBrains Gateway)' };
}

function Header({
    box,
    name,
    devBox,
    details,
}: {
    box: string;
    name: string;
    devBox?: {
        name: string;
        ip: string | null;
        sshKey: string | null;
    };
    details?: DevBoxProject | { state: 'unreachable' | 'missing' };
}) {
    const project = details && !('state' in details) ? details : null;
    const [editorMenuOpen, setEditorMenuOpen] = useState(false);
    const ide = resolveIdeForFramework(project?.framework);

    return (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <PageHeader
                title={name}
                badge={
                    project?.framework ? (
                        <FrameworkBadge slug={project.framework} />
                    ) : undefined
                }
                meta={
                    <span>
                        <Link
                            href={showBox({ box }).url}
                            className="hover:text-foreground hover:underline"
                        >
                            {box}
                        </Link>
                        {project ? ` · ${project.path}` : ''}
                    </span>
                }
            />

            <div className="flex flex-wrap items-center gap-2">
                {devBox?.ip && (
                    <div className="relative">
                        <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setEditorMenuOpen((o) => !o)}
                            className="gap-1.5"
                            title="Open project in remote IDE"
                        >
                            <Code2 className="size-3.5 text-primary" />
                            <span>Open in Editor</span>
                            <ChevronDown className="size-3 text-muted-foreground" />
                        </Button>

                        {editorMenuOpen && (
                            <div className="absolute right-0 z-20 mt-1.5 w-88 rounded-xl border border-border bg-card p-2 shadow-2xl">
                                <div className="space-y-1">
                                    <ExternalLinkButton
                                        url={`vscode://vscode-remote/ssh-remote+larakube@${devBox.ip}/home/larakube/projects/${name}`}
                                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition hover:bg-muted/50"
                                    >
                                        <EditorLogo slug="vscode" size="xs" />
                                        <div className="min-w-0 flex-1">
                                            <p className="font-medium text-foreground">
                                                VS Code (Remote SSH)
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                Open via Remote - SSH extension
                                            </p>
                                        </div>
                                    </ExternalLinkButton>

                                    <ExternalLinkButton
                                        url={`cursor://vscode-remote/ssh-remote+larakube@${devBox.ip}/home/larakube/projects/${name}`}
                                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition hover:bg-muted/50"
                                    >
                                        <EditorLogo slug="cursor" size="xs" />
                                        <div className="min-w-0 flex-1">
                                            <p className="font-medium text-foreground">
                                                Cursor (Remote SSH)
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                Open via Remote SSH in Cursor
                                            </p>
                                        </div>
                                    </ExternalLinkButton>

                                    <ExternalLinkButton
                                        url={`jetbrains-gateway://connect?type=ssh&host=${devBox.ip}&user=larakube&port=22&deployDir=/home/larakube/projects/${name}`}
                                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition hover:bg-muted/50"
                                    >
                                        <EditorLogo slug={ide.slug} size="xs" />
                                        <div className="min-w-0 flex-1">
                                            <p className="font-medium text-foreground">
                                                {ide.name}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                Remote Development via JetBrains
                                                Gateway
                                            </p>
                                        </div>
                                    </ExternalLinkButton>
                                </div>

                                <div className="mt-2 border-t border-border pt-2">
                                    <div className="flex items-center justify-between px-1">
                                        <span className="text-xs font-semibold text-muted-foreground">
                                            Terminal SSH Command
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            Port 22 · user: larakube
                                        </span>
                                    </div>
                                    <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-muted/50 p-2 font-mono text-xs text-foreground ring-1 ring-border">
                                        <code className="text-wrap break-all select-all">
                                            ssh -i{' '}
                                            {devBox.sshKey ?? '~/.ssh/id_rsa'}{' '}
                                            larakube@
                                            <Redactable
                                                value={devBox.ip ?? ''}
                                                kind="ip"
                                            />
                                        </code>
                                        <CopyButton
                                            value={`ssh -i ${devBox.sshKey ?? '~/.ssh/id_rsa'} larakube@${devBox.ip}`}
                                        />
                                    </div>
                                    <div className="mt-1.5 flex items-center justify-between px-1 text-xs text-muted-foreground">
                                        <span>Project folder:</span>
                                        <code className="font-mono text-foreground">
                                            ~/projects/{name}
                                        </code>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                <Link
                    href={showBox({ box }).url}
                    className={buttonClass('secondary', 'sm')}
                    title="View dev box details"
                >
                    <Server className="size-3.5" />
                    <span>DevBox</span>
                </Link>
            </div>
        </div>
    );
}

function DevelopmentCard({
    box,
    project,
}: {
    box: string;
    project: DevBoxProject;
}) {
    const host = project.environments[0]?.host;
    const running = project.local === 'running';

    return (
        <Card label={`Development on ${box}`}>
            <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        {host ? (
                            <span className="font-mono text-sm font-medium">
                                https://{host}
                            </span>
                        ) : (
                            <span className="text-sm text-muted-foreground">
                                No web host configured
                            </span>
                        )}
                        <p className="text-xs text-muted-foreground">
                            This address resolves locally on the box. To access
                            externally, share it via Cloudflare tunnel below.
                        </p>
                    </div>
                    <StatusPill tone={running ? 'ok' : 'muted'}>
                        {running ? 'Running' : 'Stopped'}
                    </StatusPill>
                </div>
                <BoxProjectActions box={box} project={project} />
            </div>
            <div className="mt-3 border-t border-border pt-1">
                <ListRow action={<CopyButton value={`cd ${project.path}`} />}>
                    <TwoLine
                        title="Folder on the box"
                        detail={project.path}
                        mono
                    />
                </ListRow>
            </div>
        </Card>
    );
}

function CloudEnvironmentCard({
    envName,
    envConfig,
    endpoints,
}: {
    envName: string;
    envConfig: ProjectEnvironment;
    endpoints?: { operate: string };
}) {
    const host = envConfig.webHost;
    const serverContext = envConfig.serverContext ?? envConfig.serverIp;

    return (
        <Card
            label={`Cloud Deployment · ${envName.toUpperCase()}`}
            action={
                endpoints?.operate ? (
                    <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                            router.post(
                                `${endpoints.operate}/deploy`,
                                { environment: envName },
                                { preserveScroll: true },
                            );
                        }}
                        className="gap-1.5"
                    >
                        <ArrowUpCircle className="size-3.5" />
                        <span>Deploy</span>
                    </Button>
                ) : undefined
            }
        >
            <div className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        {host ? (
                            <div className="flex items-center gap-2">
                                <Globe className="size-4 text-foreground" />
                                <span className="font-mono text-sm font-medium text-foreground">
                                    https://{host}
                                </span>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2">
                                <Globe className="size-4 text-muted-foreground" />
                                <span className="text-sm text-muted-foreground">
                                    No public host domain configured
                                </span>
                            </div>
                        )}
                        <p className="mt-1 text-xs text-muted-foreground">
                            {serverContext
                                ? `Target cluster: ${serverContext}`
                                : 'Cluster not linked yet. Configure server linking to deploy.'}
                        </p>
                    </div>
                    <StatusPill tone={serverContext ? 'ok' : 'muted'}>
                        {serverContext ? 'Linked' : 'Unlinked'}
                    </StatusPill>
                </div>

                <div className="border-t border-border pt-2 text-xs text-muted-foreground">
                    <span>
                        Components deployed to Kubernetes:{' '}
                        <code className="font-mono text-foreground">
                            {(envConfig.components ?? ['web']).join(', ')}
                        </code>
                    </span>
                </div>
            </div>
        </Card>
    );
}

type Sharing = {
    zone: string | null;
    urls: Record<string, string>;
    running: boolean;
};

const serviceLabels: Record<string, string> = {
    web: 'App',
    hmr: 'Vite hot reload',
    reverb: 'Reverb',
    storage: 'File storage',
    'storage-console': 'Storage console',
};

function SharingCard({
    box,
    project,
    sharing,
}: {
    box: string;
    project: DevBoxProject;
    sharing?: Sharing | null;
}) {
    const running = project.local === 'running';
    const names = Object.entries(sharing?.urls ?? {});
    const hasNames = names.length > 0;

    return (
        <Card
            label="Share via Cloudflare Tunnel"
            action={
                hasNames ? (
                    <StatusPill tone={sharing?.running ? 'ok' : 'warn'}>
                        {sharing?.running ? 'Active' : 'Tunnel stopped'}
                    </StatusPill>
                ) : undefined
            }
        >
            {hasNames && (
                <div className="mb-3 divide-y divide-border">
                    {names.map(([key, url]) => (
                        <div
                            key={key}
                            className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                        >
                            <div className="min-w-0">
                                <p className="text-xs text-muted-foreground">
                                    {serviceLabels[key] ?? key}
                                </p>
                                <p className="truncate font-mono text-sm">
                                    {url}
                                </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                                <CopyButton value={url} />
                                {key === 'web' && (
                                    <ExternalLinkButton
                                        url={url}
                                        className={cn(
                                            buttonClass('secondary', 'sm'),
                                            'gap-1.5',
                                        )}
                                    >
                                        <ExternalLink className="size-3.5" />
                                        <span>Open</span>
                                    </ExternalLinkButton>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}
            {!running ? (
                <p className="text-sm text-muted-foreground">
                    {hasNames
                        ? 'Start the app to use these names.'
                        : 'Start the app first, then share it.'}
                </p>
            ) : (
                <div className="flex flex-wrap items-center gap-2">
                    <Link
                        href={
                            shareDomainPage({ box, project: project.name }).url
                        }
                        title="Public names under your own Cloudflare domain: app, Vite, Reverb and storage"
                        className={cn(
                            buttonClass(
                                hasNames ? 'secondary' : 'primary',
                                'sm',
                            ),
                            'gap-1.5',
                        )}
                    >
                        <Share2 className="size-3.5" />
                        <span>Share Domain</span>
                    </Link>
                    {hasNames && (
                        <Link
                            href={
                                shareDomainPage({
                                    box,
                                    project: project.name,
                                }).url
                            }
                            title="Take the public names down"
                            className={cn(
                                buttonClass('ghost', 'sm'),
                                'gap-1.5',
                            )}
                        >
                            <Trash2 className="size-3.5 text-destructive" />
                            <span>Remove names</span>
                        </Link>
                    )}
                </div>
            )}
        </Card>
    );
}

function DevBoxConnectionCard({
    box,
    project,
    devBox,
}: {
    box: string;
    project: DevBoxProject;
    devBox?: {
        name: string;
        ip: string | null;
        sshKey: string | null;
    };
}) {
    return (
        <Card label="Connection & Host Info">
            <div className="space-y-3">
                <ListRow>
                    <TwoLine title="Dev Box Name" detail={box} />
                </ListRow>

                {devBox?.ip && (
                    <ListRow
                        action={
                            <CopyButton
                                value={`ssh -i ${devBox.sshKey ?? '~/.ssh/id_rsa'} larakube@${devBox.ip}`}
                            />
                        }
                    >
                        <TwoLine
                            title="SSH Endpoint"
                            detail={
                                <>
                                    larakube@
                                    <Redactable value={devBox.ip} kind="ip" />
                                </>
                            }
                            mono
                        />
                    </ListRow>
                )}

                <ListRow action={<CopyButton value={project.path} />}>
                    <TwoLine
                        title="Remote Directory"
                        detail={project.path}
                        mono
                    />
                </ListRow>

                <div className="rounded-xl border border-border bg-muted/60 p-2.5 text-xs text-muted-foreground">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                        <Terminal className="size-3.5 text-primary" />
                        <span>Remote SSH Parity</span>
                    </div>
                    <p className="mt-1 text-xs">
                        Commands and scaling actions execute directly on this
                        box. Project code is stored remotely in{' '}
                        <code className="font-mono text-foreground">
                            ~/projects
                        </code>
                        .
                    </p>
                </div>
            </div>
        </Card>
    );
}

function AddEnvironmentDialog({
    open,
    onClose,
    box,
    project,
    endpoint,
    readyServers,
    onCreated,
}: {
    open: boolean;
    onClose: () => void;
    box: string;
    project: string;
    endpoint: string;
    readyServers: ReadyServer[];
    onCreated?: (envName: string) => void;
}) {
    const [name, setName] = useState('');
    const [server, setServer] = useState(readyServers[0]?.name ?? '');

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

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6 backdrop-blur-xs">
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="add-env-dialog-title"
                className="w-full max-w-[480px] rounded-xl bg-card p-6 shadow-2xl ring-1 ring-border"
            >
                <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
                    <div>
                        <h3
                            id="add-env-dialog-title"
                            className="text-base font-semibold text-foreground"
                        >
                            Add Cloud Environment
                        </h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Create an environment overlay for {project} on {box}
                            .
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

                <Form
                    action={endpoint}
                    method="post"
                    onSuccess={() => {
                        const envName = name.trim().toLowerCase();
                        if (envName && onCreated) {
                            onCreated(envName);
                        }
                        setName('');
                        onClose();
                    }}
                    className="space-y-4"
                >
                    {({ errors, processing }) => (
                        <>
                            <div>
                                <label className="mb-1.5 block text-xs font-medium text-foreground">
                                    Environment Name
                                </label>
                                <input
                                    name="environment"
                                    value={name}
                                    onChange={(e) =>
                                        setName(
                                            e.target.value
                                                .toLowerCase()
                                                .replace(/[^a-z0-9_-]/g, ''),
                                        )
                                    }
                                    placeholder="staging, qa, uat, production"
                                    spellCheck={false}
                                    className="w-full rounded-lg border-0 bg-muted/50 px-3 py-2 font-mono text-sm ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                                />
                                {errors.environment && (
                                    <p className="mt-1 text-xs text-destructive">
                                        {errors.environment}
                                    </p>
                                )}
                                <p className="mt-1 text-xs text-muted-foreground">
                                    Lowercase letters, numbers, hyphens, and
                                    underscores only.
                                </p>
                            </div>

                            {readyServers.length > 0 && (
                                <div>
                                    <label className="mb-1.5 block text-xs font-medium text-foreground">
                                        Target Cluster Server (Optional)
                                    </label>
                                    <SelectMenu
                                        name="server"
                                        value={server}
                                        accent="servers"
                                        onChange={setServer}
                                        options={[
                                            {
                                                value: '',
                                                label: 'None (define overlay without linking server yet)',
                                            },
                                            ...readyServers.map((s) => ({
                                                value: s.name,
                                                label: `${s.name}${s.provider ? ` (${providerLabels[s.provider] ?? s.provider})` : ''}${s.ip ? ` · ${s.ip}` : ''}`,
                                            })),
                                        ]}
                                    />
                                    {errors.server && (
                                        <p className="mt-1 text-xs text-destructive">
                                            {errors.server}
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="flex items-center justify-end gap-2.5 border-t border-border pt-3">
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={onClose}
                                    className="gap-1.5"
                                >
                                    <X className="size-3.5" />
                                    <span>Cancel</span>
                                </Button>
                                <Button
                                    type="submit"
                                    size="sm"
                                    disabled={name.trim() === '' || processing}
                                    className="gap-1.5"
                                >
                                    <Plus className="size-3.5" />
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
