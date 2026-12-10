import { useState, useMemo, useEffect } from 'react';
import { router, Link, usePage } from '@inertiajs/react';
import {
    Zap,
    Rocket,
    X,
    Mail,
    Check,
    Plus,
    AlertCircle,
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    ArrowUpCircle,
    Circle,
    Pause,
    RotateCw,
    Sparkles,
    Shield,
    XCircle,
} from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import FrameworkFields, { defaultAnswers } from '@/components/framework-fields';
import CustomEnvFields, {
    excludeCustomEnvFields,
} from '@/components/custom-env-fields';
import HostPicker, { type HostPickerMeta } from '@/components/host-picker';
import InfoTooltip from '@/components/info-tooltip';
import Redactable from '@/components/redactable';
import ToolLogo from '@/components/tool-logo';
import ProviderLogo from '@/components/provider-logo';
import CommonsCapabilityPills from '@/components/commons-capability-pills';
import ExperimentalBadge from '@/components/experimental-badge';
import {
    ToolLaunchProgress,
    useToolLaunch,
} from '@/components/tool-launch-progress';
import { sendJson } from '@/lib/http';
import { formatMemoryBytes, type CapacityAssessment } from '@/lib/capacity';
import { useRightDrawerOpen } from '@/lib/right-drawer-open';
import {
    isLocalServer as isLocalServerCheck,
    serverEndpointLabel,
} from '@/lib/servers';
import { create as createServer } from '@/routes/servers';
import { NativeEvents, onNativeEvent } from '@/lib/native-events';
import { cn } from '@/lib/utils';
import type {
    FrameworkField,
    NewAppAnswers,
    Server,
    ServerDomain,
    ToolCommonsCapabilities,
    Untested,
} from '@/types/larakube';

export type QuickLaunchAppId = 'supabase' | 'pocketbase' | 'n8n' | 'wordpress';

interface AppOption {
    id: QuickLaunchAppId;
    name: string;
    description: string;
    tagline: string;
    defaultSubdomain: string;
    capabilities: ToolCommonsCapabilities;
    /** Where this app's admin/dashboard UI actually lives, if not the bare domain (e.g. PocketBase's own admin is `/_/`, not `/`). */
    adminPath?: string;
    /** A database the app always runs for itself, whatever its storage options (never a Commons tenant). */
    ownDatabase?: string;
}

const APPS: AppOption[] = [
    {
        id: 'supabase',
        name: 'Supabase',
        tagline: 'Postgres, Auth, Storage & Realtime',
        description:
            'Self-hosted Postgres with pgvector, GoTrue Auth, PostgREST, Storage, and Studio.',
        defaultSubdomain: 'supabase',
        ownDatabase: 'Dedicated Postgres (its own, per install)',
        capabilities: {
            databases: [],
            cache: [],
            storage: ['s3'],
            auth: [],
            mail: ['smtp'],
        },
    },
    {
        id: 'pocketbase',
        name: 'PocketBase',
        tagline: 'Instant Backend & Auth',
        description:
            'Lightweight SQLite database with realtime subscriptions, file storage, and built-in auth.',
        defaultSubdomain: 'pb',
        adminPath: '/_/',
        capabilities: {
            databases: ['sqlite'],
            cache: [],
            storage: ['s3'],
            auth: [],
            mail: [],
        },
    },
    {
        id: 'n8n',
        name: 'n8n Automation',
        tagline: 'Workflow Automation',
        description:
            'Fair-code node-based engine connecting 400+ apps, webhooks, and AI models.',
        defaultSubdomain: 'n8n',
        capabilities: {
            databases: ['sqlite', 'postgresql'],
            cache: ['redis'],
            storage: ['s3'],
            auth: [],
            mail: [],
        },
    },
    {
        id: 'wordpress',
        name: 'WordPress',
        tagline: "World's #1 CMS",
        description:
            'Lightweight ServerSideUp Apache + PHP-FPM pod with zero-RAM SQLite or shared Plex MySQL.',
        defaultSubdomain: 'blog',
        adminPath: '/wp-admin/',
        capabilities: {
            databases: ['sqlite', 'mysql', 'mariadb'],
            cache: [],
            storage: ['s3'],
            auth: [],
            mail: ['smtp'],
        },
    },
];

const STEPS = [
    { id: 'app', label: '1. Application', short: 'App' },
    { id: 'server', label: '2. Cluster', short: 'Cluster' },
    { id: 'config', label: '3. Configuration', short: 'Config' },
    { id: 'review', label: '4. Review & Launch', short: 'Review' },
];

type Props = {
    isOpen: boolean;
    onClose: () => void;
    initialApp?: QuickLaunchAppId;
    servers: Server[];
    activeCommonsServices?: string[];
};

export default function QuickLaunchModal({
    isOpen,
    onClose,
    initialApp = 'pocketbase',
    servers,
    activeCommonsServices = [],
}: Props) {
    useRightDrawerOpen(isOpen);

    const {
        untested,
        demoMode,
        localTld: pageLocalTld = 'kube',
    } = usePage<{
        untested: Untested;
        demoMode?: boolean;
        localTld?: string;
    }>().props;

    const readyServers = useMemo(
        () => servers.filter((s) => s.status === 'ready' && s.context),
        [servers],
    );

    const [clusterLocalTld, setClusterLocalTld] =
        useState<string>(pageLocalTld);
    const activeLocalTld = clusterLocalTld || pageLocalTld || 'kube';
    const [serverDnsOverrides, setServerDnsOverrides] = useState<
        Record<string, boolean>
    >({});

    useEffect(() => {
        if (!isOpen) {
            return;
        }

        const serversNeedingCheck = readyServers.filter(
            (s) =>
                !s.hasExternalDns && serverDnsOverrides[s.name] === undefined,
        );

        if (serversNeedingCheck.length === 0) {
            return;
        }

        let cancelled = false;

        serversNeedingCheck.forEach(async (server) => {
            try {
                const res = await sendJson<{ domains: ServerDomain[] }>(
                    `/servers/${encodeURIComponent(server.name)}/domains`,
                    'GET',
                );
                if (!cancelled && res.ok && Array.isArray(res.data?.domains)) {
                    const hasExtDns = res.data.domains.some((d) =>
                        Boolean(d.externalDns),
                    );
                    if (hasExtDns) {
                        setServerDnsOverrides((prev) => ({
                            ...prev,
                            [server.name]: true,
                        }));
                    }
                }
            } catch {
                // Ignore background reconciliation errors
            }
        });

        return () => {
            cancelled = true;
        };
    }, [isOpen, readyServers, serverDnsOverrides]);

    const [currentStep, setCurrentStep] = useState<number>(1);
    const [highestReachedStep, setHighestReachedStep] = useState<number>(1);
    const [slidIn, setSlidIn] = useState(false);

    useEffect(() => {
        if (!isOpen) {
            setSlidIn(false);
            return;
        }
        const frame = requestAnimationFrame(() => setSlidIn(true));
        return () => cancelAnimationFrame(frame);
    }, [isOpen]);

    const [selectedAppId, setSelectedAppId] =
        useState<QuickLaunchAppId>(initialApp);
    const [selectedServerName, setSelectedServerName] = useState<string>(
        () => readyServers[0]?.name ?? '',
    );
    // Resolved by the shared HostPicker (same widget as Create Environment,
    // Environment Settings, and the Apps Store deploy drawer) via its
    // onChange callback.
    const [domain, setDomain] = useState<string>('');
    const [hostMeta, setHostMeta] = useState<HostPickerMeta | null>(null);
    const [adminEmail, setAdminEmail] = useState<string>('');
    const [needsAdminEmail, setNeedsAdminEmail] = useState<boolean>(false);
    // ADR 0010: a tool's own deploy options (e.g. n8n/WordPress's choice of
    // database) are fetched live from the CLI's initFields, never hand-
    // curated per app — fields is what the CLI reports for the current
    // app+server, options is the person's answers to it.
    const [fields, setFields] = useState<FrameworkField[]>([]);
    // Rendered by the bespoke CustomEnvFields editor instead of the generic
    // repeatable-text-list fallback — same split tools/index.tsx's Install
    // dialog already makes.
    const genericOptionFields = useMemo(
        () => excludeCustomEnvFields(fields),
        [fields],
    );
    const [options, setOptions] = useState<NewAppAnswers>({});
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [wireSso, setWireSso] = useState<boolean>(false);
    const [wireMail, setWireMail] = useState<boolean>(false);
    const [fitAssessment, setFitAssessment] =
        useState<CapacityAssessment | null>(null);
    const [fitCheckTick, setFitCheckTick] = useState<number>(0);
    const [pausingCandidate, setPausingCandidate] = useState<string | null>(
        null,
    );

    const fitBlocked =
        fitAssessment?.verdict === 'wont_fit_now' ||
        fitAssessment?.verdict === 'never_fits';

    useEffect(() => {
        if (!isOpen || !selectedServerName || currentStep !== 4) {
            return;
        }

        const controller = new AbortController();
        const params = new URLSearchParams({
            tool: selectedAppId,
            server: selectedServerName,
            options: JSON.stringify(options),
        });

        // Each check runs the LaraKube CLI against the cluster, so wait for
        // typing to settle instead of starting one per keystroke.
        const timer = window.setTimeout(() => {
            fetch(`/quick-actions/fit?${params.toString()}`, {
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            })
                .then((res) => (res.ok ? res.json() : null))
                .then((data) => {
                    setFitAssessment(data?.assessment ?? null);
                })
                .catch(() => {});
        }, 600);

        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [
        isOpen,
        selectedAppId,
        selectedServerName,
        options,
        currentStep,
        fitCheckTick,
    ]);

    // A verdict belongs to one app on one server.
    useEffect(() => {
        setFitAssessment(null);
    }, [selectedAppId, selectedServerName]);

    // Pausing is a run; the freed room only shows once it has finished.
    useEffect(() => {
        if (!isOpen || currentStep !== 4) {
            return;
        }

        return onNativeEvent(NativeEvents.runFinished, () =>
            setFitCheckTick((t) => t + 1),
        );
    }, [isOpen, currentStep]);

    const handlePauseCandidate = async (
        toolSlug: string,
        instance?: string | null,
    ) => {
        if (!selectedServerName) return;
        setPausingCandidate(toolSlug);
        try {
            await sendJson(
                `/servers/${encodeURIComponent(selectedServerName)}/tools/${encodeURIComponent(toolSlug)}/pause`,
                'POST',
                instance ? { instance } : {},
            );
            setFitCheckTick((t) => t + 1);
        } finally {
            setPausingCandidate(null);
        }
    };
    const [submitting, setSubmitting] = useState<boolean>(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [confirmCommonsRestart, setConfirmCommonsRestart] =
        useState<boolean>(false);
    const [showRestartConfirmDialog, setShowRestartConfirmDialog] =
        useState<boolean>(false);

    // Once launched, the drawer stays open and shows live progress here
    // instead of redirecting to the Activity Log — the log widget already
    // covers that; this is what the user asked to see without leaving.
    const launch = useToolLaunch(selectedServerName);
    const launchedRun = launch.run;

    const [clusterServices, setClusterServices] = useState<string[]>(() =>
        (activeCommonsServices ?? []).map((s) => s.toLowerCase()),
    );

    const currentApp = useMemo(
        () => APPS.find((a) => a.id === selectedAppId) ?? APPS[0],
        [selectedAppId],
    );

    const currentServer = useMemo(
        () =>
            readyServers.find((s) => s.name === selectedServerName) ??
            readyServers[0],
        [readyServers, selectedServerName],
    );

    const isLocalServer = useMemo(
        () => isLocalServerCheck(currentServer),
        [currentServer],
    );

    // Reset or initialize state when opening modal
    useEffect(() => {
        if (isOpen) {
            if (initialApp) {
                setSelectedAppId(initialApp);
            }
            setCurrentStep(1);
            setHighestReachedStep(1);
            setSubmitError(null);
            launch.reset();
            setConfirmCommonsRestart(false);
            setShowRestartConfirmDialog(false);
        }
    }, [isOpen, initialApp]);

    // The shared HostPicker (rendered in Step 3) fetches
    // `/servers/{server}/domains` itself and reports it here via
    // onDomainsLoaded, so this just harvests the extra fields off that same
    // response instead of issuing a second fetch.
    const handleDomainsLoaded = (data: {
        domains: ServerDomain[];
        activeCommonsServices?: string[];
        localTld?: string;
    }) => {
        if (data.localTld) {
            setClusterLocalTld(data.localTld);
        }
        if (Array.isArray(data.activeCommonsServices)) {
            setClusterServices(
                data.activeCommonsServices.map((s) => s.toLowerCase()),
            );
        }
        if (selectedServerName && Array.isArray(data.domains)) {
            const hasExtDns = data.domains.some((d) => Boolean(d.externalDns));
            if (hasExtDns) {
                setServerDnsOverrides((prev) => ({
                    ...prev,
                    [selectedServerName]: true,
                }));
            }
        }
    };

    const hasExternalDns = hostMeta?.hasExternalDns ?? false;
    // Route53-managed zones have no "Proxied" concept — the annotation it
    // sets only means anything to Cloudflare, so only Cloudflare earns the
    // smart default below.
    const isCloudflareManaged =
        hostMeta?.matchedZone?.dnsProvider === 'cloudflare';

    // ADR 0010: fetch this app's own deploy options live from the CLI,
    // rather than a hand-curated picker per app — the same data the Tools
    // page's Install dialog already draws its fields from.
    useEffect(() => {
        if (!isOpen || !selectedServerName) {
            setFields([]);
            setOptions({});
            setNeedsAdminEmail(false);
            return;
        }

        let cancelled = false;

        void (async () => {
            const res = await sendJson<{
                fields?: FrameworkField[];
                needsAdminEmail?: boolean;
            }>(
                `/quick-actions/fields?tool=${encodeURIComponent(currentApp.id)}&server=${encodeURIComponent(selectedServerName)}`,
                'GET',
            );

            if (cancelled) return;

            const fetched = res.ok ? (res.data.fields ?? []) : [];
            setFields(fetched);
            setNeedsAdminEmail(Boolean(res.ok && res.data.needsAdminEmail));

            const answers = defaultAnswers(fetched);
            // Local clusters never get a `proxied` field back at all
            // (QuickActionController::optionFields() drops it, along with
            // vpnOnly — neither means anything on a local-TLD host) — for
            // cloud servers, default to true only when Cloudflare-managed.
            if (fetched.some((field) => field.key === 'proxied')) {
                answers.proxied = isCloudflareManaged;
            }
            setOptions(answers);
        })();

        return () => {
            cancelled = true;
        };
    }, [
        currentApp.id,
        selectedServerName,
        isOpen,
        clusterServices,
        isCloudflareManaged,
    ]);

    // Initial server selection and email
    useEffect(() => {
        if (!selectedServerName && readyServers.length > 0) {
            setSelectedServerName(readyServers[0].name);
        }
    }, [readyServers, selectedServerName]);

    useEffect(() => {
        // In Demo Mode, don't silently copy a real account email (the AWS/GCP
        // account this server was created under) into a field that's about
        // to be shown on screen — fall through to the domain-based default.
        if (
            !demoMode &&
            currentServer?.account &&
            currentServer.account.includes('@')
        ) {
            setAdminEmail(currentServer.account);
            return;
        }
        // The domain the person is actually launching on (the base domain
        // they picked, not the app's own subdomain prefix) reads as a real
        // admin address — a per-server ".local" placeholder didn't.
        // If the base domain is a single-label local TLD (e.g. "kube" or "test"),
        // include the subdomain to form a valid email address (e.g. admin@pocketbase.kube).
        const baseDomainForEmail = hostMeta?.useCustomDomain
            ? domain.trim().toLowerCase()
            : (hostMeta?.baseDomain ?? '').trim().toLowerCase();
        if (baseDomainForEmail) {
            if (!baseDomainForEmail.includes('.')) {
                const sub = (
                    hostMeta?.subdomain ||
                    currentApp.defaultSubdomain ||
                    'app'
                )
                    .trim()
                    .toLowerCase();
                setAdminEmail(`admin@${sub}.${baseDomainForEmail}`);
            } else {
                setAdminEmail(`admin@${baseDomainForEmail}`);
            }
        } else if (currentServer?.ip) {
            setAdminEmail(`admin@${currentServer.name}.local`);
        }
    }, [
        currentServer,
        hostMeta,
        domain,
        currentApp.defaultSubdomain,
        demoMode,
    ]);

    const appSupportsMail = Boolean(
        currentApp.capabilities.mail?.includes('smtp'),
    );
    const clusterHasMail =
        clusterServices.includes('mail') || clusterServices.includes('smtp');

    const appSupportsSso = Boolean(
        currentApp.capabilities.auth?.includes('oidc') ||
        currentApp.capabilities.auth?.includes('sso'),
    );
    const clusterHasSso =
        clusterServices.includes('sso') ||
        clusterServices.includes('zitadel') ||
        clusterServices.includes('oidc');

    // ADR 0010: whether this specific deploy will actually get SQLite,
    // derived from the resolved option (a 'db' select, or a 'noPlex'-style
    // confirm) rather than assumed from the app's identity — n8n with
    // Postgres selected is not standalone, even though n8n *can* be.
    const usesSqliteStorage = currentApp.ownDatabase
        ? false
        : fields.some((field) => field.key === 'db')
          ? options.db === 'sqlite'
          : fields.some((field) => field.key === 'noPlex')
            ? options.noPlex === true
            : currentApp.capabilities.databases?.length === 1 &&
              currentApp.capabilities.databases[0] === 'sqlite';

    const databaseEngineLabel = (() => {
        if (currentApp.ownDatabase) {
            return currentApp.ownDatabase;
        }
        const dbField = fields.find((field) => field.key === 'db');
        if (dbField) {
            return (
                dbField.options?.find((o) => o.value === options.db)?.label ??
                (typeof options.db === 'string'
                    ? options.db.toUpperCase()
                    : 'Embedded SQLite')
            );
        }
        if (fields.some((field) => field.key === 'noPlex')) {
            return options.noPlex === true
                ? 'Embedded SQLite'
                : 'Plex Commons Postgres';
        }
        return usesSqliteStorage
            ? 'Embedded SQLite'
            : (currentApp.capabilities.databases?.[0]?.toUpperCase() ??
                  'Embedded SQLite');
    })();

    if (!isOpen) {
        return null;
    }

    const handleNext = () => {
        if (currentStep === 2 && readyServers.length === 0) return;
        if (currentStep === 3 && !domain) return;

        const next = currentStep + 1;
        setHighestReachedStep((h) => Math.max(h, next));
        setCurrentStep(next);
    };

    const handlePrev = () => {
        if (currentStep > 1) {
            setCurrentStep((prev) => prev - 1);
        }
    };

    const executeLaunch = (confirmRestart: boolean) => {
        if (!selectedServerName || !domain) return;

        setSubmitting(true);
        setSubmitError(null);

        void (async () => {
            const res = await sendJson<{
                run?: { id: number; label: string; status: string };
                tool?: { slug: string; displayName: string; domain: string };
                message?: string;
                errors?: Record<string, string[]>;
            }>('/quick-actions/launch', 'POST', {
                tool: selectedAppId,
                server: selectedServerName,
                domain,
                admin_email: adminEmail,
                options,
                wire_sso: wireSso ? '1' : '0',
                wire_mail: wireMail ? '1' : '0',
                confirm_commons_restart: confirmRestart ? '1' : '0',
            });

            setSubmitting(false);

            if (!res.ok || !res.data.run) {
                setFieldErrors(
                    Object.fromEntries(
                        Object.entries(res.data.errors ?? {}).map(
                            ([key, messages]) => [
                                key.replace(/^options\./, ''),
                                messages[0],
                            ],
                        ),
                    ),
                );
                setSubmitError(
                    res.data.message ?? 'Could not start the deployment.',
                );
                return;
            }

            launch.start(
                {
                    id: res.data.run.id,
                    label: res.data.run.label,
                    status: res.data.run.status,
                },
                res.data.tool ?? null,
            );
        })();
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (currentStep < 4) {
            handleNext();
            return;
        }

        if (!selectedServerName || !domain) return;

        if (!confirmCommonsRestart) {
            setShowRestartConfirmDialog(true);
            return;
        }

        executeLaunch(true);
    };

    // A successful run changed cluster state this drawer's host page may
    // already have rendered (the tools list, domain status, …) — refresh it
    // silently rather than making "Done" look like nothing happened.
    const handleClose = () => {
        if (launchedRun?.status === 'succeeded') {
            router.reload();
        }
        onClose();
    };

    return (
        <div
            className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
            onClick={handleClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                className={cn(
                    'flex h-full w-full max-w-xl flex-col overflow-hidden bg-card shadow-2xl ring-1 ring-border transition-transform duration-300 ease-out',
                    slidIn ? 'translate-x-0' : 'translate-x-full',
                )}
                onClick={(e) => e.stopPropagation()}
            >
                {/* Stepper Header */}
                <div className="flex items-center justify-between border-b border-border px-5 py-4 sm:px-6">
                    <div className="flex items-center gap-2.5">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                            <Zap className="size-5" />
                        </div>
                        <div>
                            <h2 className="text-base font-semibold text-foreground">
                                Quick Launch
                            </h2>
                            <p className="text-xs text-muted-foreground">
                                {launchedRun ? (
                                    launchedRun.status === 'running' ? (
                                        `Deploying ${currentApp.name}…`
                                    ) : launchedRun.status === 'succeeded' ? (
                                        `${currentApp.name} is live`
                                    ) : (
                                        'Deployment failed'
                                    )
                                ) : (
                                    <>
                                        Step {currentStep} of {STEPS.length}:{' '}
                                        {STEPS[currentStep - 1].label.replace(
                                            /^\d+\.\s*/,
                                            '',
                                        )}
                                    </>
                                )}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        aria-label="Close dialog"
                        className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                {/* Stepper Navigation Progress Bar */}
                {!launchedRun && (
                    <div className="border-b border-border/70 bg-muted/50 px-4 py-2 sm:px-6">
                        <nav
                            aria-label="Progress"
                            className="flex items-center justify-between"
                        >
                            {STEPS.map((step, idx) => {
                                const stepNum = idx + 1;
                                const isCompleted = stepNum < currentStep;
                                const isCurrent = stepNum === currentStep;
                                const isClickable =
                                    stepNum <= highestReachedStep;

                                return (
                                    <button
                                        key={step.id}
                                        type="button"
                                        disabled={!isClickable}
                                        onClick={() =>
                                            isClickable &&
                                            setCurrentStep(stepNum)
                                        }
                                        className={cn(
                                            'flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition',
                                            isCurrent
                                                ? 'text-primary'
                                                : isCompleted
                                                  ? 'cursor-pointer text-foreground hover:text-primary'
                                                  : 'cursor-not-allowed text-muted-foreground',
                                        )}
                                    >
                                        <span
                                            className={cn(
                                                'flex size-5 items-center justify-center rounded-full text-xs font-bold transition',
                                                isCurrent
                                                    ? 'bg-primary text-primary-foreground shadow-2xs'
                                                    : isCompleted
                                                      ? 'bg-success text-white'
                                                      : 'bg-muted text-muted-foreground',
                                            )}
                                        >
                                            {isCompleted ? '✓' : stepNum}
                                        </span>
                                        <span className="hidden sm:inline">
                                            {step.short}
                                        </span>
                                    </button>
                                );
                            })}
                        </nav>
                    </div>
                )}

                {launchedRun ? (
                    <ToolLaunchProgress
                        run={launchedRun}
                        tool={launch.tool}
                        appName={currentApp.name}
                        adminPath={currentApp.adminPath}
                        credentials={launch.credentials}
                        credentialsLoading={launch.credentialsLoading}
                        onClose={handleClose}
                        onRetry={launch.reset}
                    />
                ) : (
                    <form
                        onSubmit={handleSubmit}
                        onKeyDown={(event) => {
                            // Enter anywhere in the wizard must never trigger the
                            // actual (irreversible) launch — at most it advances
                            // like clicking "Next" would, same validation gates
                            // included; on Review it does nothing, Launch needs
                            // an explicit click.
                            if (
                                event.key !== 'Enter' ||
                                (event.target as HTMLElement).tagName ===
                                    'TEXTAREA'
                            ) {
                                return;
                            }
                            event.preventDefault();
                            if (currentStep < 4) {
                                handleNext();
                            }
                        }}
                        className="flex h-full flex-col overflow-hidden"
                    >
                        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
                            {/* STEP 1: APPLICATION SELECTION */}
                            {currentStep === 1 && (
                                <div className="space-y-4">
                                    <div>
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Choose Application
                                        </h3>
                                        <p className="text-xs text-muted-foreground">
                                            Select a production-grade companion
                                            workload to deploy to your fleet.
                                        </p>
                                    </div>

                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                        {APPS.map((app) => {
                                            const isSelected =
                                                selectedAppId === app.id;
                                            return (
                                                <button
                                                    key={app.id}
                                                    type="button"
                                                    onClick={() =>
                                                        setSelectedAppId(app.id)
                                                    }
                                                    className={cn(
                                                        'flex flex-col justify-between rounded-xl p-3.5 text-left ring-1 transition',
                                                        isSelected
                                                            ? 'bg-primary/5 shadow-xs ring-2 ring-primary'
                                                            : 'bg-muted/60 ring-border/70 hover:bg-card hover:ring-border',
                                                    )}
                                                >
                                                    <div className="space-y-2">
                                                        <div className="flex items-center justify-between">
                                                            <ToolLogo
                                                                tool={{
                                                                    tool: app.id,
                                                                    icon: '*',
                                                                    label: app.name,
                                                                    brand: app.name,
                                                                    installed: false,
                                                                    instance:
                                                                        '',
                                                                    namespace:
                                                                        '',
                                                                    host: null,
                                                                    url: null,
                                                                    installedAt:
                                                                        null,
                                                                    sso: '—',
                                                                    mail: 'N/A',
                                                                    vpn: 'N/A',
                                                                    sync: 'N/A',
                                                                    rotation:
                                                                        'N/A',
                                                                }}
                                                                size="md"
                                                            />
                                                            {isSelected && (
                                                                <span className="flex size-4.5 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                                                                    ✓
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div>
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <h4 className="text-xs font-bold text-foreground">
                                                                    {app.name}
                                                                </h4>
                                                                {untested.tools.includes(
                                                                    app.id,
                                                                ) && (
                                                                    <ExperimentalBadge />
                                                                )}
                                                            </div>
                                                            <p className="text-xs text-muted-foreground">
                                                                {app.tagline}
                                                            </p>
                                                        </div>
                                                        <p className="line-clamp-2 min-h-[30px] text-xs leading-relaxed text-muted-foreground">
                                                            {app.description}
                                                        </p>
                                                        <CommonsCapabilityPills
                                                            capabilities={
                                                                app.capabilities
                                                            }
                                                            activeCommonsServices={
                                                                activeCommonsServices
                                                            }
                                                            compact
                                                        />
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    {/* App Feature Highlight */}
                                    <div className="rounded-xl border border-border/60 bg-muted/50 p-3 text-xs">
                                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                                            <Sparkles className="size-3.5 text-primary" />
                                            <span>
                                                {currentApp.name} Overview
                                            </span>
                                        </div>
                                        <p className="mt-1 leading-relaxed text-muted-foreground">
                                            {currentApp.description}
                                            {(currentApp.capabilities.databases
                                                ?.length ?? 0) > 1 ? (
                                                <>
                                                    {' '}
                                                    Database engine is
                                                    configurable in step 3.
                                                </>
                                            ) : null}
                                        </p>
                                    </div>
                                </div>
                            )}

                            {/* STEP 2: TARGET SERVER SELECTION */}
                            {currentStep === 2 && (
                                <div className="space-y-4">
                                    <div>
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Choose Target Cluster
                                        </h3>
                                        <p className="text-xs text-muted-foreground">
                                            Select the running Kubernetes server
                                            that will host {currentApp.name}.
                                        </p>
                                    </div>

                                    {readyServers.length > 0 ? (
                                        <div className="space-y-2.5">
                                            <div className="grid grid-cols-1 gap-2.5">
                                                {readyServers.map((s) => {
                                                    const isSelected =
                                                        selectedServerName ===
                                                        s.name;
                                                    return (
                                                        <button
                                                            key={s.name}
                                                            type="button"
                                                            onClick={() =>
                                                                setSelectedServerName(
                                                                    s.name,
                                                                )
                                                            }
                                                            className={cn(
                                                                'flex items-center justify-between rounded-xl p-3.5 text-left ring-1 transition',
                                                                isSelected
                                                                    ? 'bg-primary/5 shadow-xs ring-2 ring-primary'
                                                                    : 'bg-muted/60 ring-border/70 hover:bg-card hover:ring-border',
                                                            )}
                                                        >
                                                            <div className="flex items-center gap-3">
                                                                <ProviderLogo
                                                                    provider={
                                                                        s.provider
                                                                    }
                                                                    size="sm"
                                                                />
                                                                <div>
                                                                    <div className="flex items-center gap-2">
                                                                        <span className="text-xs font-semibold text-foreground">
                                                                            {
                                                                                s.name
                                                                            }
                                                                        </span>
                                                                        <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                                                                            {
                                                                                s.provider
                                                                            }
                                                                        </span>
                                                                        {s.region && (
                                                                            <span className="text-xs text-muted-foreground">
                                                                                ·{' '}
                                                                                {
                                                                                    s.region
                                                                                }
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                                                                        {s.ip ? (
                                                                            <>
                                                                                IP:{' '}
                                                                                <Redactable
                                                                                    value={
                                                                                        s.ip
                                                                                    }
                                                                                    kind="ip"
                                                                                />
                                                                            </>
                                                                        ) : (
                                                                            serverEndpointLabel(
                                                                                s,
                                                                            )
                                                                        )}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                {(serverDnsOverrides[
                                                                    s.name
                                                                ] ??
                                                                s.hasExternalDns) ? (
                                                                    <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success dark:bg-emerald-500/20 dark:text-emerald-300">
                                                                        <Sparkles className="size-2.5" />
                                                                        ExternalDNS
                                                                        Active
                                                                        <InfoTooltip
                                                                            align="right"
                                                                            side="bottom"
                                                                        >
                                                                            This
                                                                            cluster
                                                                            manages
                                                                            a
                                                                            connected
                                                                            domain
                                                                            itself:
                                                                            DNS
                                                                            records
                                                                            and
                                                                            SSL
                                                                            certificates
                                                                            are
                                                                            created
                                                                            automatically
                                                                            when
                                                                            you
                                                                            deploy,
                                                                            no
                                                                            manual
                                                                            setup
                                                                            needed.
                                                                        </InfoTooltip>
                                                                    </span>
                                                                ) : (
                                                                    // Same slot, always present — an empty one here (not
                                                                    // just omitting the pill) is what keeps every row's
                                                                    // "Ready" badge landing at the same x position. Spelled
                                                                    // out with a label + its own info icon, not a bare
                                                                    // circle: that read as an unexplained decoration.
                                                                    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                                                        <Circle className="size-2.5" />
                                                                        Manual
                                                                        DNS
                                                                        <InfoTooltip
                                                                            align="right"
                                                                            side="bottom"
                                                                        >
                                                                            This
                                                                            cluster
                                                                            has
                                                                            no
                                                                            domain
                                                                            connected
                                                                            to
                                                                            ExternalDNS
                                                                            yet.
                                                                            After
                                                                            launching,
                                                                            you'll
                                                                            add
                                                                            a
                                                                            DNS
                                                                            A
                                                                            record
                                                                            yourself
                                                                            at
                                                                            your
                                                                            registrar.
                                                                        </InfoTooltip>
                                                                    </span>
                                                                )}
                                                                <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
                                                                    <Check className="size-3" />{' '}
                                                                    Ready
                                                                </span>
                                                                {/* Always present, selected or not — otherwise every
                                                                    badge to its left shifts left/right as rows are
                                                                    clicked, which is what looked "wrong" about it. */}
                                                                <span
                                                                    className={cn(
                                                                        'flex size-4.5 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors',
                                                                        isSelected
                                                                            ? 'bg-primary text-primary-foreground'
                                                                            : 'text-border ring-1 ring-border',
                                                                    )}
                                                                >
                                                                    {isSelected
                                                                        ? '✓'
                                                                        : ''}
                                                                </span>
                                                            </div>
                                                        </button>
                                                    );
                                                })}
                                            </div>

                                            {/* Action to create a new server */}
                                            <div className="mt-3 flex items-center justify-between rounded-xl border border-border/80 bg-muted/40 p-3 text-xs">
                                                <span className="text-muted-foreground">
                                                    Need a fresh server or
                                                    different cloud provider?
                                                </span>
                                                <Link
                                                    href={createServer().url}
                                                    className={buttonClass(
                                                        'secondary',
                                                        'sm',
                                                        'gap-1.5',
                                                    )}
                                                >
                                                    <Plus className="size-3.5" />
                                                    <span>
                                                        Create New Server
                                                    </span>
                                                </Link>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="rounded-xl border border-warning/30 bg-warning/10 p-5 text-xs text-foreground ring-1 ring-warning/20">
                                            <div className="flex items-start gap-3">
                                                <AlertCircle className="mt-0.5 size-5 shrink-0 text-warning" />
                                                <div className="flex-1 space-y-2">
                                                    <p className="text-sm font-semibold text-warning">
                                                        No ready Kubernetes
                                                        servers available
                                                    </p>
                                                    <p className="text-xs leading-relaxed text-muted-foreground">
                                                        To deploy companion
                                                        applications, you need
                                                        an active cluster.
                                                        LaraKube provisions
                                                        hardened single-node
                                                        Kubernetes (k3s)
                                                        clusters on
                                                        DigitalOcean, Hetzner,
                                                        AWS, GCP, or locally in
                                                        minutes.
                                                    </p>
                                                    <div className="pt-2">
                                                        <Link
                                                            href={
                                                                createServer()
                                                                    .url
                                                            }
                                                            className={buttonClass(
                                                                'primary',
                                                                'sm',
                                                                'gap-1.5',
                                                            )}
                                                        >
                                                            <Plus className="size-3.5" />
                                                            <span>
                                                                Create a Server
                                                                (Hetzner, DO,
                                                                AWS)
                                                            </span>
                                                        </Link>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* STEP 3: CONFIGURATION & DOMAIN */}
                            {currentStep === 3 && (
                                <div className="space-y-4">
                                    <div>
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Configure {currentApp.name}
                                        </h3>
                                        <p className="text-xs text-muted-foreground">
                                            Set your routing address, database
                                            engine, and administrator
                                            credentials.
                                        </p>
                                    </div>

                                    {/* Domain Section */}
                                    <HostPicker
                                        value={domain}
                                        onChange={(resolvedHost, meta) => {
                                            setDomain(resolvedHost);
                                            setHostMeta(meta);
                                        }}
                                        serverName={selectedServerName}
                                        serverIp={currentServer?.ip ?? null}
                                        defaultSubdomain={
                                            currentApp.defaultSubdomain
                                        }
                                        isLocal={isLocalServer}
                                        localTld={activeLocalTld}
                                        checkDns
                                        onDomainsLoaded={handleDomainsLoaded}
                                    />

                                    <CustomEnvFields
                                        fields={fields}
                                        answers={options}
                                        onChange={setOptions}
                                    />

                                    {/* ADR 0010: this app's own deploy options, live from the CLI — not a hand-curated picker. Rendered by CustomEnvFields above instead of this generic fallback. */}
                                    {genericOptionFields.length > 0 && (
                                        <FrameworkFields
                                            fields={genericOptionFields}
                                            answers={options}
                                            errors={fieldErrors}
                                            errorPrefix="options"
                                            onChange={setOptions}
                                        />
                                    )}

                                    {/* Admin Email */}
                                    {needsAdminEmail && (
                                        <div>
                                            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                                Administrator Email
                                            </label>
                                            <div className="relative">
                                                <input
                                                    type="email"
                                                    value={adminEmail}
                                                    onChange={(e) =>
                                                        setAdminEmail(
                                                            e.target.value,
                                                        )
                                                    }
                                                    placeholder="admin@example.com"
                                                    className="w-full rounded-xl border-0 bg-card py-2.5 pr-3 pl-9 text-sm text-foreground ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                                                />
                                                <Mail className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
                                            </div>
                                        </div>
                                    )}

                                    {/* Integrations & Wiring */}
                                    {!appSupportsMail && !appSupportsSso ? (
                                        <div className="rounded-xl border border-border/70 bg-muted/30 p-3.5 text-xs">
                                            <div className="flex items-center gap-2 font-medium text-foreground">
                                                <Sparkles className="size-3.5 text-primary" />
                                                <span>
                                                    Standalone Deployment
                                                </span>
                                            </div>
                                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                                {currentApp.name} operates 100%
                                                self-contained with built-in
                                                authentication
                                                {usesSqliteStorage
                                                    ? ', embedded SQLite storage,'
                                                    : ''}{' '}
                                                and automatic Traefik SSL
                                                routing. No external mail relay
                                                or SSO provider needed.
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="space-y-2.5 rounded-xl bg-muted/40 p-3.5 ring-1 ring-border/50">
                                            <span className="block text-xs font-semibold text-foreground">
                                                Companion Integrations
                                            </span>
                                            <div className="flex flex-col gap-2.5">
                                                {appSupportsMail &&
                                                    (clusterHasMail ? (
                                                        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-foreground">
                                                            <input
                                                                type="checkbox"
                                                                checked={
                                                                    wireMail
                                                                }
                                                                onChange={(e) =>
                                                                    setWireMail(
                                                                        e.target
                                                                            .checked,
                                                                    )
                                                                }
                                                                className="mt-0.5 rounded border-border text-primary focus:ring-primary"
                                                            />
                                                            <div>
                                                                <span className="font-medium">
                                                                    Connect
                                                                    Stalwart
                                                                    Mail Relay
                                                                    (SMTP)
                                                                </span>
                                                                <p className="text-xs text-muted-foreground">
                                                                    Stalwart
                                                                    detected on
                                                                    cluster.
                                                                    Automates
                                                                    transactional
                                                                    and
                                                                    notification
                                                                    emails.
                                                                </p>
                                                            </div>
                                                        </label>
                                                    ) : (
                                                        <div className="flex items-start gap-2 rounded-lg bg-card/70 p-2.5 text-xs text-muted-foreground ring-1 ring-border/60">
                                                            <Mail className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                                                            <div>
                                                                <span className="font-medium text-foreground">
                                                                    Stalwart
                                                                    Mail Relay:
                                                                    Not
                                                                    installed
                                                                </span>
                                                                <p className="text-xs text-muted-foreground">
                                                                    {
                                                                        currentApp.name
                                                                    }{' '}
                                                                    will use
                                                                    local
                                                                    mail/fallback.
                                                                    You can
                                                                    install
                                                                    Stalwart
                                                                    anytime from
                                                                    Tools.
                                                                </p>
                                                            </div>
                                                        </div>
                                                    ))}

                                                {appSupportsSso &&
                                                    (clusterHasSso ? (
                                                        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-foreground">
                                                            <input
                                                                type="checkbox"
                                                                checked={
                                                                    wireSso
                                                                }
                                                                onChange={(e) =>
                                                                    setWireSso(
                                                                        e.target
                                                                            .checked,
                                                                    )
                                                                }
                                                                className="mt-0.5 rounded border-border text-primary focus:ring-primary"
                                                            />
                                                            <div>
                                                                <span className="font-medium">
                                                                    Connect
                                                                    Zitadel
                                                                    Single
                                                                    Sign-On
                                                                    (OIDC)
                                                                </span>
                                                                <p className="text-xs text-muted-foreground">
                                                                    Zitadel
                                                                    detected on
                                                                    cluster.
                                                                    Registers
                                                                    OAuth2/OIDC
                                                                    client for
                                                                    one-click
                                                                    team login.
                                                                </p>
                                                            </div>
                                                        </label>
                                                    ) : (
                                                        <div className="flex items-start gap-2 rounded-lg bg-card/70 p-2.5 text-xs text-muted-foreground ring-1 ring-border/60">
                                                            <Shield className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                                                            <div>
                                                                <span className="font-medium text-foreground">
                                                                    Zitadel SSO:
                                                                    Not
                                                                    installed
                                                                </span>
                                                                <p className="text-xs text-muted-foreground">
                                                                    App will use
                                                                    standard
                                                                    administrator
                                                                    login
                                                                    credentials.
                                                                </p>
                                                            </div>
                                                        </div>
                                                    ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* STEP 4: REVIEW & DEPLOY */}
                            {currentStep === 4 && (
                                <div className="space-y-4">
                                    <div>
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Review Deployment
                                        </h3>
                                        <p className="text-xs text-muted-foreground">
                                            Double-check your parameters before
                                            launching to the cluster.
                                        </p>
                                    </div>

                                    <div className="space-y-3.5 rounded-xl border border-border bg-muted/60 p-4">
                                        <div className="flex items-center gap-3 border-b border-border/60 pb-3">
                                            <ToolLogo
                                                tool={{
                                                    tool: currentApp.id,
                                                    icon: '*',
                                                    label: currentApp.name,
                                                    brand: currentApp.name,
                                                    installed: false,
                                                    instance: '',
                                                    namespace: '',
                                                    host: null,
                                                    url: null,
                                                    installedAt: null,
                                                    sso: '—',
                                                    mail: 'N/A',
                                                    vpn: 'N/A',
                                                    sync: 'N/A',
                                                    rotation: 'N/A',
                                                }}
                                                size="lg"
                                            />
                                            <div>
                                                <h4 className="text-sm font-bold text-foreground">
                                                    {currentApp.name}
                                                </h4>
                                                <p className="text-xs text-muted-foreground">
                                                    {currentApp.tagline}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-3 text-xs">
                                            <div>
                                                <span className="block text-xs text-muted-foreground">
                                                    Target Cluster
                                                </span>
                                                <span className="font-semibold text-foreground">
                                                    {currentServer?.name} (
                                                    {currentServer?.provider.toUpperCase()}
                                                    )
                                                </span>
                                                <span className="block font-mono text-xs text-muted-foreground">
                                                    {currentServer?.ip ? (
                                                        <>
                                                            IP:{' '}
                                                            <Redactable
                                                                value={
                                                                    currentServer.ip
                                                                }
                                                                kind="ip"
                                                            />
                                                        </>
                                                    ) : (
                                                        serverEndpointLabel(
                                                            currentServer,
                                                        )
                                                    )}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="block text-xs text-muted-foreground">
                                                    Live Address
                                                </span>
                                                <span className="font-mono font-semibold text-primary">
                                                    https://{domain}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="block text-xs text-muted-foreground">
                                                    Routing & DNS
                                                </span>
                                                <span className="font-semibold text-foreground">
                                                    {hasExternalDns ? (
                                                        <span className="inline-flex items-center gap-1 text-success dark:text-emerald-400">
                                                            <Check className="size-3" />{' '}
                                                            ExternalDNS
                                                            Auto-Sync
                                                        </span>
                                                    ) : (
                                                        'Manual A-Record'
                                                    )}
                                                </span>
                                                <span className="block text-xs text-muted-foreground">
                                                    {hasExternalDns ? (
                                                        'Cloudflare managed'
                                                    ) : currentServer?.ip ? (
                                                        <>
                                                            Points to{' '}
                                                            <Redactable
                                                                value={
                                                                    currentServer.ip
                                                                }
                                                                kind="ip"
                                                            />
                                                        </>
                                                    ) : (
                                                        'Points to server'
                                                    )}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="block text-xs text-muted-foreground">
                                                    Database Engine
                                                </span>
                                                <span className="font-semibold text-foreground">
                                                    {databaseEngineLabel}
                                                </span>
                                            </div>
                                            {needsAdminEmail && (
                                                <div className="col-span-2">
                                                    <span className="block text-xs text-muted-foreground">
                                                        Admin Email
                                                    </span>
                                                    <span className="font-semibold text-foreground">
                                                        {adminEmail ||
                                                            `admin@${domain}`}
                                                    </span>
                                                </div>
                                            )}
                                        </div>

                                        {(wireMail || wireSso) && (
                                            <div className="border-t border-border/60 pt-2.5 text-xs">
                                                <span className="block text-xs text-muted-foreground">
                                                    Active Integrations
                                                </span>
                                                <div className="mt-1 flex flex-wrap gap-1.5">
                                                    {wireMail && (
                                                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
                                                            ✉️ Stalwart SMTP
                                                            Mail
                                                        </span>
                                                    )}
                                                    {wireSso && (
                                                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
                                                            🔑 Zitadel SSO
                                                            (OIDC)
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Shared Commons Services Notice */}
                                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 text-xs">
                                        <div className="flex items-start gap-2.5">
                                            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                                            <div className="flex-1 space-y-1.5">
                                                <div className="flex items-center justify-between">
                                                    <span className="font-semibold text-foreground">
                                                        Shared Commons Services
                                                    </span>
                                                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                                                        Valkey / Databases
                                                    </span>
                                                </div>
                                                <p className="text-xs leading-relaxed text-muted-foreground">
                                                    Deploying companion apps
                                                    that join the shared Commons
                                                    may restart shared cluster
                                                    services (like Valkey). Any
                                                    running companion apps
                                                    sharing Valkey on this
                                                    server may briefly
                                                    disconnect and reset
                                                    in-memory cache/sessions.
                                                </p>
                                                <label className="flex cursor-pointer items-center gap-2 pt-1 select-none">
                                                    <input
                                                        type="checkbox"
                                                        checked={
                                                            confirmCommonsRestart
                                                        }
                                                        onChange={(e) =>
                                                            setConfirmCommonsRestart(
                                                                e.target
                                                                    .checked,
                                                            )
                                                        }
                                                        className="size-4 rounded border-border text-primary focus:ring-primary"
                                                    />
                                                    <span className="text-xs font-medium text-foreground">
                                                        I confirm and allow
                                                        Commons service restarts
                                                        if required
                                                    </span>
                                                </label>
                                            </div>
                                        </div>
                                    </div>

                                    {fitBlocked && fitAssessment && (
                                        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3.5 text-xs">
                                            <p className="font-semibold text-rose-500">
                                                Won&apos;t fit on{' '}
                                                {selectedServerName}
                                            </p>
                                            <p className="mt-1 text-xs text-muted-foreground">
                                                Needs{' '}
                                                <strong className="text-foreground">
                                                    {formatMemoryBytes(
                                                        fitAssessment.demand
                                                            ?.memory_bytes ?? 0,
                                                    )}
                                                </strong>{' '}
                                                RAM · Free:{' '}
                                                <strong className="text-foreground">
                                                    {formatMemoryBytes(
                                                        fitAssessment.node
                                                            .free_memory_bytes,
                                                    )}
                                                </strong>
                                            </p>

                                            {(fitAssessment.pause_candidates
                                                ?.length ?? 0) > 0 && (
                                                <div className="mt-3 space-y-1.5">
                                                    <p className="text-xs font-medium text-foreground">
                                                        1. Pause unused apps
                                                    </p>
                                                    {fitAssessment.pause_candidates?.map(
                                                        (candidate) => (
                                                            <div
                                                                key={`${candidate.tool}-${candidate.instance ?? ''}`}
                                                                className="flex items-center justify-between rounded-lg border border-border bg-card px-2.5 py-1.5"
                                                            >
                                                                <span className="text-xs text-foreground">
                                                                    {
                                                                        candidate.label
                                                                    }{' '}
                                                                    <span className="font-mono text-muted-foreground">
                                                                        (
                                                                        {formatMemoryBytes(
                                                                            candidate.memory_bytes,
                                                                        )}
                                                                        )
                                                                    </span>
                                                                </span>
                                                                <Button
                                                                    type="button"
                                                                    variant="secondary"
                                                                    size="sm"
                                                                    disabled={
                                                                        pausingCandidate ===
                                                                        candidate.tool
                                                                    }
                                                                    onClick={() =>
                                                                        void handlePauseCandidate(
                                                                            candidate.tool,
                                                                            candidate.instance,
                                                                        )
                                                                    }
                                                                >
                                                                    <Pause className="size-3.5" />
                                                                    <span>
                                                                        {pausingCandidate ===
                                                                        candidate.tool
                                                                            ? 'Pausing…'
                                                                            : 'Pause'}
                                                                    </span>
                                                                </Button>
                                                            </div>
                                                        ),
                                                    )}
                                                </div>
                                            )}

                                            <div className="mt-3 flex flex-wrap items-center gap-2">
                                                <Link
                                                    href={`/servers/${encodeURIComponent(selectedServerName)}?tab=settings&step=resize`}
                                                    className={buttonClass(
                                                        'secondary',
                                                        'sm',
                                                    )}
                                                >
                                                    <ArrowUpCircle className="size-3.5" />
                                                    <span>Upsize server</span>
                                                </Link>
                                                {fitAssessment.alternatives_that_fit?.map(
                                                    (alt) => {
                                                        const supportedAlt =
                                                            APPS.find(
                                                                (a) =>
                                                                    a.id ===
                                                                    alt.tool,
                                                            );
                                                        if (!supportedAlt)
                                                            return null;

                                                        return (
                                                            <Button
                                                                key={alt.tool}
                                                                type="button"
                                                                variant="secondary"
                                                                size="sm"
                                                                onClick={() =>
                                                                    setSelectedAppId(
                                                                        supportedAlt.id,
                                                                    )
                                                                }
                                                            >
                                                                <Zap className="size-3.5" />
                                                                <span>
                                                                    Try{' '}
                                                                    {alt.label}{' '}
                                                                    (
                                                                    {formatMemoryBytes(
                                                                        alt.memory_bytes,
                                                                    )}
                                                                    )
                                                                </span>
                                                            </Button>
                                                        );
                                                    },
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Readiness Notice */}
                                    <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
                                        <p className="font-medium text-foreground">
                                            Ready to deploy?
                                        </p>
                                        <p className="mt-0.5 text-xs leading-relaxed">
                                            Clicking{' '}
                                            <strong className="text-foreground">
                                                Launch
                                            </strong>{' '}
                                            triggers LaraKube's orchestrator to
                                            deploy FrankenPHP pods, configure
                                            Traefik ingress, mount persistent
                                            PVC volumes, and auto-sync
                                            credentials to OpenBao.
                                        </p>
                                    </div>
                                </div>
                            )}
                        </div>

                        {submitError && (
                            <div className="mx-5 mb-3 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive sm:mx-6">
                                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                                <span>{submitError}</span>
                            </div>
                        )}

                        {/* Modal Footer Actions */}
                        <div className="flex items-center justify-between border-t border-border px-5 py-4 sm:px-6">
                            <div>
                                {currentStep > 1 ? (
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        onClick={handlePrev}
                                    >
                                        <ArrowLeft className="size-3.5" />
                                        <span>Back</span>
                                    </Button>
                                ) : (
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        onClick={handleClose}
                                    >
                                        <X className="size-3.5" />
                                        <span>Cancel</span>
                                    </Button>
                                )}
                            </div>

                            <div className="flex items-center gap-2">
                                {/* Distinct keys: one reused <button> would turn type="submit" while its own
                                    "Next: Review" click is still being handled, and the browser then submits
                                    the form, so the click skipped Review and started the launch. */}
                                {currentStep < 4 ? (
                                    <Button
                                        key="next"
                                        type="button"
                                        variant="primary"
                                        disabled={
                                            (currentStep === 2 &&
                                                readyServers.length === 0) ||
                                            (currentStep === 3 && !domain)
                                        }
                                        onClick={handleNext}
                                    >
                                        <span>
                                            {currentStep === 1
                                                ? 'Next: Select Cluster'
                                                : currentStep === 2
                                                  ? 'Next: Configuration'
                                                  : 'Next: Review'}
                                        </span>
                                        <ArrowRight className="size-3.5" />
                                    </Button>
                                ) : (
                                    <Button
                                        key="launch"
                                        type="submit"
                                        variant="primary"
                                        disabled={
                                            submitting ||
                                            readyServers.length === 0 ||
                                            !domain ||
                                            fitBlocked
                                        }
                                    >
                                        <Rocket className="size-3.5" />
                                        <span>
                                            {readyServers.length === 0
                                                ? 'Server Required'
                                                : submitting
                                                  ? 'Deploying…'
                                                  : `Launch ${currentApp.name}`}
                                        </span>
                                    </Button>
                                )}
                            </div>
                        </div>
                    </form>
                )}
            </div>

            {showRestartConfirmDialog && (
                <div
                    className="fixed inset-0 z-60 flex items-center justify-center bg-black/50 p-6 backdrop-blur-xs"
                    onClick={() => setShowRestartConfirmDialog(false)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        className="w-full max-w-[460px] rounded-xl border border-border bg-card p-6 shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center gap-3">
                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500">
                                <AlertTriangle className="size-5" />
                            </div>
                            <div>
                                <h3 className="text-base font-bold text-foreground">
                                    Restart Shared Services?
                                </h3>
                                <p className="text-xs text-muted-foreground">
                                    Shared Commons services may restart
                                </p>
                            </div>
                        </div>

                        <div className="mt-4 space-y-2 rounded-xl border border-border bg-muted/60 p-3.5 text-xs leading-relaxed text-muted-foreground">
                            <p>
                                Deploying{' '}
                                <strong className="text-foreground">
                                    {currentApp.name}
                                </strong>{' '}
                                onto{' '}
                                <strong className="text-foreground">
                                    {currentServer?.name}
                                </strong>{' '}
                                joins the cluster's shared Commons
                                infrastructure (e.g. <strong>Valkey</strong> or
                                databases).
                            </p>
                            <p className="text-xs text-muted-foreground">
                                ⚠️ <strong>Notice:</strong> If this deployment
                                requires updating or restarting Valkey, any
                                companion apps sharing Valkey on this cluster
                                will briefly disconnect and in-memory caches and
                                active sessions will be reset.
                            </p>
                        </div>

                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={() =>
                                    setShowRestartConfirmDialog(false)
                                }
                            >
                                <XCircle className="size-4" />
                                <span>Cancel</span>
                            </Button>
                            <Button
                                type="button"
                                variant="primary"
                                onClick={() => {
                                    setConfirmCommonsRestart(true);
                                    setShowRestartConfirmDialog(false);
                                    executeLaunch(true);
                                }}
                            >
                                <RotateCw className="size-4" />
                                <span>Allow Restart & Launch</span>
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

/** One live address check on the ready panel: green when it passes, amber while it is still pending. */
