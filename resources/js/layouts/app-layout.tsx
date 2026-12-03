import { Head, Link, router, usePage } from '@inertiajs/react';
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import {
    LayoutDashboard,
    Store,
    FolderGit2,
    Server,
    Activity,
    Terminal,
    Settings,
    Code2,
    Layers,
    HelpCircle,
    Heart,
    Eye,
    EyeOff,
    AlertTriangle,
    Laptop,
} from 'lucide-react';
import { listenForNotificationClicks } from '@/lib/notifications';
import { ExternalLinkButton } from '@/lib/open-external';
import ExperimentalBadge from '@/components/experimental-badge';
import { cn } from '@/lib/utils';
import type { Untested } from '@/types/larakube';
import { dashboard, plex, readiness, tools } from '@/routes';
import { show as helpShow } from '@/routes/help';
import { index as projectsIndex } from '@/routes/projects';
import { index as runsIndex } from '@/routes/runs';
import { index as serversIndex } from '@/routes/servers';
import { show as settingsShow } from '@/routes/settings';
import { index as devBoxesIndex } from '@/routes/devboxes';
import { index as localIndex } from '@/routes/local';
import RunDrawer from '@/components/run-drawer';
import NotificationBell from '@/components/notification-bell';
import SidebarServerPicker, {
    type Workspace,
} from '@/components/sidebar-server-picker';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarInset,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarProvider,
    SidebarTrigger,
} from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';

type NavGroup = 'build' | 'apps' | 'operations' | 'system';

/** The sidebar's sections, in order. `system` sits in the footer. */
const groupLabels: Record<Exclude<NavGroup, 'system'>, string> = {
    build: 'Build',
    apps: 'Apps',
    operations: 'Operations',
};

/** Persisted under the key the old hand-rolled sidebar used, so the choice survives the rebuild. */
const sidebarStorageKey = 'larakube_sidebar_collapsed';

type NavItem = {
    label: string;
    /** No group: listed first, above every section (Dashboard). */
    group?: NavGroup;
    description: string;
    href: string | null;
    active: (url: string) => boolean;
    icon: ComponentType<{ className?: string }>;
    /** Only listed when Experimental features are switched on in Settings. */
    experimental?: boolean;
    /** Shows how many runs are in progress, so a long install is visible from anywhere. */
    showsActiveRuns?: boolean;
};

const navigation: NavItem[] = [
    {
        label: 'Dashboard',
        description: 'Fleet overview',
        href: dashboard().url,
        active: (url) => url === '/' || url.startsWith('/dashboard'),
        icon: LayoutDashboard,
    },
    {
        label: 'Servers',
        group: 'build',
        description: 'Create & manage',
        href: serversIndex().url,
        active: (url) =>
            url.startsWith('/servers') &&
            !url.includes('/tools') &&
            !url.includes('/apps') &&
            !url.includes('/plex'),
        icon: Server,
    },
    {
        label: 'Projects',
        group: 'build',
        description: 'Deploy your code',
        href: projectsIndex().url,
        active: (url) => url.startsWith('/projects'),
        icon: FolderGit2,
    },
    {
        label: 'Local Dev',
        group: 'build',
        description: 'This machine',
        href: localIndex().url,
        active: (url) => url.startsWith('/local'),
        icon: Laptop,
    },
    {
        label: 'Dev Boxes',
        group: 'build',
        description: 'Remote dev server',
        href: devBoxesIndex().url,
        active: (url) =>
            url.startsWith('/dev-boxes') || url.startsWith('/workspaces'),
        icon: Code2,
        experimental: true,
    },
    {
        label: 'Apps',
        group: 'apps',
        description: 'App store & services',
        href: tools().url,
        active: (url) =>
            url.startsWith('/apps') ||
            /^\/servers\/[^/]+\/apps/.test(url) ||
            url.startsWith('/tools') ||
            /^\/servers\/[^/]+\/tools/.test(url),
        icon: Store,
    },
    {
        label: 'Plex Commons',
        group: 'apps',
        description: 'Shared infrastructure',
        href: plex().url,
        active: (url) =>
            url.startsWith('/plex') || /^\/servers\/[^/]+\/plex/.test(url),
        icon: Layers,
    },
    {
        label: 'Activity',
        group: 'operations',
        description: 'Recent runs',
        href: runsIndex().url,
        active: (url) => url.startsWith('/runs'),
        icon: Activity,
        showsActiveRuns: true,
    },
    {
        label: 'Setup',
        group: 'system',
        description: 'Tools & logins',
        href: readiness().url,
        active: (url) => url.startsWith('/readiness'),
        icon: Terminal,
    },
    {
        label: 'Settings',
        group: 'system',
        description: 'Global & AI config',
        href: settingsShow().url,
        active: (url) => url.startsWith('/settings'),
        icon: Settings,
    },
    {
        label: 'Help',
        group: 'system',
        description: 'Community & support',
        href: helpShow().url,
        active: (url) =>
            url.startsWith('/help') || url.startsWith('/simulator'),
        icon: HelpCircle,
    },
];

function NavSection({
    label,
    items,
    url,
    activeRuns,
}: {
    label?: string;
    items: NavItem[];
    url: string;
    activeRuns: number;
}) {
    return (
        <SidebarGroup className="px-2 py-0">
            {label ? <SidebarGroupLabel>{label}</SidebarGroupLabel> : null}
            <SidebarMenu>
                {items.map((item) => {
                    const Icon = item.icon;
                    const running = item.showsActiveRuns ? activeRuns : 0;
                    const description =
                        running > 0 ? `${running} running` : item.description;
                    const tooltip = `${item.label} · ${description}${item.experimental ? ' · Experimental' : ''}`;
                    const content = (
                        <>
                            <Icon className="size-4" />
                            <span>{item.label}</span>
                            {item.experimental ? (
                                <ExperimentalBadge compact side="right" />
                            ) : null}
                        </>
                    );

                    return (
                        <SidebarMenuItem key={item.label}>
                            {item.href ? (
                                <SidebarMenuButton
                                    asChild
                                    isActive={item.active(url)}
                                    tooltip={{ children: tooltip }}
                                >
                                    <Link
                                        href={item.href}
                                        prefetch
                                        cacheFor={['30s', '1m']}
                                    >
                                        {content}
                                    </Link>
                                </SidebarMenuButton>
                            ) : (
                                <SidebarMenuButton
                                    disabled
                                    tooltip={{
                                        children: `${item.label} (disabled)`,
                                    }}
                                >
                                    {content}
                                </SidebarMenuButton>
                            )}
                            {running > 0 ? (
                                <SidebarMenuBadge className="animate-pulse bg-warning-soft text-warning">
                                    {running}
                                </SidebarMenuBadge>
                            ) : null}
                        </SidebarMenuItem>
                    );
                })}
            </SidebarMenu>
        </SidebarGroup>
    );
}

export const defaultLayout = (page: ReactNode) => <AppLayout>{page}</AppLayout>;

export default function AppLayout({
    title,
    children,
}: {
    title?: string;
    children: ReactNode;
}) {
    const { url, props } = usePage<{
        activeRuns?: unknown[];
        hideProjects?: boolean;
        experimental?: boolean;
        demoMode?: boolean;
        workspace?: Workspace;
        theme?: string;
        untested?: Untested;
        versions?: {
            desktop: string;
            cli: string | null;
            wslCli?: string | null;
            hasWslCli?: boolean;
            channel?: 'canary' | 'stable';
            cliDetectedChannel?: string | null;
            cliChannelMismatch?: boolean;
        };
    }>();

    const demoMode = Boolean(props.demoMode);
    const channel = props.versions?.channel ?? 'canary';
    const cliChannelMismatch = Boolean(props.versions?.cliChannelMismatch);
    const hasWslCli = Boolean(props.versions?.hasWslCli);
    const formatCliVersion = (ver: string | null | undefined) =>
        ver ? (ver.startsWith('v') ? ver : `v${ver}`) : '—';
    const wslCliMismatch =
        hasWslCli &&
        Boolean(props.versions?.cli) &&
        Boolean(props.versions?.wslCli) &&
        props.versions?.cli !== props.versions?.wslCli;

    const toggleDemoMode = () => {
        router.post(
            '/settings/demo-mode',
            { demoMode: !demoMode },
            { preserveScroll: true, preserveState: true },
        );
    };
    useEffect(listenForNotificationClicks, []);

    useEffect(() => {
        const theme = props.theme || 'system';
        const media = window.matchMedia('(prefers-color-scheme: dark)');
        const apply = () => {
            const isDark =
                theme === 'dark' || (theme === 'system' && media.matches);
            if (isDark) {
                document.documentElement.classList.add('dark');
                document.documentElement.classList.remove('light');
            } else {
                document.documentElement.classList.remove('dark');
                if (theme === 'light') {
                    document.documentElement.classList.add('light');
                } else {
                    document.documentElement.classList.remove('light');
                }
            }
        };

        apply();

        if (theme === 'system') {
            media.addEventListener('change', apply);
            return () => media.removeEventListener('change', apply);
        }
    }, [props.theme]);

    const [sidebarOpen, setSidebarOpen] = useState(() => {
        try {
            return localStorage.getItem(sidebarStorageKey) !== 'true';
        } catch {
            return true;
        }
    });
    const collapsed = !sidebarOpen;

    const changeSidebarOpen = (open: boolean) => {
        setSidebarOpen(open);
        try {
            localStorage.setItem(sidebarStorageKey, String(!open));
        } catch {
            // ignore
        }
    };

    const hideProjects = Boolean(props.hideProjects);
    const visibleNavigation = navigation.filter(
        (item) =>
            !(
                hideProjects &&
                (item.label === 'Projects' || item.label === 'Dev Boxes')
            ) &&
            (!item.experimental || Boolean(props.experimental)),
    );
    const overviewNavigation = visibleNavigation.filter((item) => !item.group);
    const sectionNavigation = (['build', 'apps', 'operations'] as const)
        .map((group) => ({
            group,
            items: visibleNavigation.filter((item) => item.group === group),
        }))
        .filter((section) => section.items.length > 0);
    const systemNavigation = visibleNavigation.filter(
        (item) => item.group === 'system',
    );
    const activeRuns = props.activeRuns?.length ?? 0;

    return (
        <TooltipProvider>
            {title ? <Head title={title} /> : null}
            <SidebarProvider
                open={sidebarOpen}
                onOpenChange={changeSidebarOpen}
                className="h-svh overflow-hidden"
            >
                <Sidebar collapsible="icon" variant="inset">
                    <SidebarHeader className="gap-3">
                        <div className="flex items-start justify-between gap-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:items-center">
                            <div className="flex min-w-0 items-start gap-2">
                                <img
                                    src="/logo.png"
                                    alt="LaraKube"
                                    className="mt-0.5 size-8 shrink-0 rounded-lg shadow-2xs"
                                />
                                <div className="min-w-0 flex-1 leading-tight group-data-[collapsible=icon]:hidden">
                                    <span className="flex items-center gap-1.5 truncate text-sm font-semibold tracking-tight text-foreground">
                                        <span>LaraKube</span>
                                        <span
                                            className={cn(
                                                'rounded-md px-1.5 py-0.5 font-mono text-xs font-medium',
                                                channel === 'canary'
                                                    ? 'bg-warning-soft text-warning'
                                                    : 'bg-success-soft text-success',
                                            )}
                                            title={`Unified Release Channel: ${channel}`}
                                        >
                                            {channel}
                                        </span>
                                    </span>
                                    <span
                                        className="mt-0.5 block truncate font-mono text-xs text-muted-foreground"
                                        title={`Desktop v${props.versions?.desktop ?? '1.0.0'}`}
                                    >
                                        Desktop v
                                        {props.versions?.desktop ?? '1.0.0'}
                                    </span>
                                    <span
                                        className="flex items-center gap-1 truncate font-mono text-xs text-muted-foreground"
                                        title={
                                            cliChannelMismatch
                                                ? `CLI version (${props.versions?.cli ?? '—'}) does not match the ${channel} channel. Click Settings to sync.`
                                                : `${hasWslCli ? 'Windows CLI' : 'CLI'} ${formatCliVersion(props.versions?.cli)}`
                                        }
                                    >
                                        <span>
                                            {hasWslCli ? 'Win CLI' : 'CLI'}{' '}
                                            {formatCliVersion(
                                                props.versions?.cli,
                                            )}
                                        </span>
                                        {cliChannelMismatch && (
                                            <Link
                                                href="/settings"
                                                className="inline-flex items-center text-warning hover:text-warning/80"
                                                title={`CLI channel mismatch (${props.versions?.cliDetectedChannel} CLI on ${channel} channel) — click to sync`}
                                            >
                                                <AlertTriangle className="size-3 shrink-0" />
                                            </Link>
                                        )}
                                    </span>
                                    {hasWslCli && (
                                        <span
                                            className="flex items-center gap-1 truncate font-mono text-xs text-muted-foreground"
                                            title={
                                                wslCliMismatch
                                                    ? `WSL CLI (${formatCliVersion(props.versions?.wslCli)}) differs from Windows CLI (${formatCliVersion(props.versions?.cli)}).`
                                                    : `WSL CLI ${formatCliVersion(props.versions?.wslCli)}`
                                            }
                                        >
                                            <span>
                                                WSL CLI{' '}
                                                {formatCliVersion(
                                                    props.versions?.wslCli,
                                                )}
                                            </span>
                                            {wslCliMismatch && (
                                                <Link
                                                    href="/settings"
                                                    className="inline-flex items-center text-warning hover:text-warning/80"
                                                    title={`WSL CLI (${formatCliVersion(props.versions?.wslCli)}) differs from Windows CLI (${formatCliVersion(props.versions?.cli)}) — click to sync`}
                                                >
                                                    <AlertTriangle className="size-3 shrink-0" />
                                                </Link>
                                            )}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-0.5">
                                <NotificationBell />
                                <SidebarTrigger />
                            </div>
                        </div>
                        {props.workspace && (
                            <SidebarServerPicker
                                workspace={props.workspace}
                                collapsed={collapsed}
                            />
                        )}
                    </SidebarHeader>

                    <SidebarContent>
                        {overviewNavigation.length > 0 ? (
                            <NavSection
                                items={overviewNavigation}
                                url={url}
                                activeRuns={activeRuns}
                            />
                        ) : null}
                        {sectionNavigation.map((section) => (
                            <NavSection
                                key={section.group}
                                label={groupLabels[section.group]}
                                items={section.items}
                                url={url}
                                activeRuns={activeRuns}
                            />
                        ))}
                    </SidebarContent>

                    <SidebarFooter>
                        {systemNavigation.length > 0 ? (
                            <NavSection
                                items={systemNavigation}
                                url={url}
                                activeRuns={activeRuns}
                            />
                        ) : null}
                        <SidebarMenu>
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    onClick={toggleDemoMode}
                                    isActive={demoMode}
                                    aria-label="Toggle Demo Mode"
                                    tooltip={{
                                        children: demoMode
                                            ? 'Demo Mode is ON (sensitive values masked & hidden servers filtered) · Click to turn off'
                                            : 'Enable Demo Mode to mask sensitive values and hide selected servers',
                                    }}
                                >
                                    {demoMode ? <EyeOff /> : <Eye />}
                                    <span>Demo Mode</span>
                                    <span
                                        className={cn(
                                            'ml-auto rounded-md px-1.5 py-0.5 font-mono text-xs font-medium group-data-[collapsible=icon]:hidden',
                                            demoMode
                                                ? 'bg-warning-soft text-warning'
                                                : 'bg-muted text-muted-foreground',
                                        )}
                                    >
                                        {demoMode ? 'ON' : 'OFF'}
                                    </span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    asChild
                                    tooltip={{
                                        children: 'Sponsor on GitHub',
                                    }}
                                >
                                    <ExternalLinkButton url="https://github.com/sponsors/luchavez-technologies">
                                        <Heart className="size-4 fill-[#ea4aaa]/20 text-[#ea4aaa]" />
                                        <span>Sponsor</span>
                                    </ExternalLinkButton>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        </SidebarMenu>
                    </SidebarFooter>
                </Sidebar>

                <SidebarInset
                    scroll-region="true"
                    className="min-w-0 overflow-y-auto"
                >
                    <div className="min-h-full px-6 py-6 md:px-8 lg:px-10 lg:py-8">
                        {children}
                    </div>
                </SidebarInset>
                <RunDrawer />
            </SidebarProvider>
        </TooltipProvider>
    );
}
