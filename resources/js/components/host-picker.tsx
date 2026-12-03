import { useState, useEffect, useRef, useMemo, type ReactNode } from 'react';
import { usePage } from '@inertiajs/react';
import { Check, ChevronDown, Globe, Plus, Sparkles, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ServerDomain } from '@/types/larakube';
import CopyButton from '@/components/copy-button';
import Redactable from '@/components/redactable';

export type HostPickerMeta = {
    subdomain: string;
    baseDomain: string;
    useCustomDomain: boolean;
    hasExternalDns: boolean;
    matchedZone?: ServerDomain;
};

export type HostPickerProps = {
    /** The form field name for a hidden input (e.g. "host") to participate in Inertia Form submit */
    name?: string;
    /** Current full host value (controlled) */
    value?: string;
    /** Default or initial host value when uncontrolled */
    defaultValue?: string | null;
    /** Callback fired whenever the resolved host string changes */
    onChange?: (resolvedHost: string, meta: HostPickerMeta) => void;
    /** Connected cluster domains */
    domains?: ServerDomain[] | null;
    /** Target server name (fetches domains if domains prop is not provided or empty) */
    serverName?: string | null;
    /** Server public IP for manual DNS guidance */
    serverIp?: string | null;
    /** Default subdomain fallback (e.g. project name) */
    defaultSubdomain?: string;
    /** Whether target server is local dev (.kube or .dev.test) */
    isLocal?: boolean;
    /** Custom local TLD override (defaults to global settings / Inertia page prop) */
    localTld?: string;
    /** Disabled state */
    disabled?: boolean;
    /** Header label text, defaults to "Domain / Host Address" */
    label?: string;
    /** Hide the header label row */
    hideLabel?: boolean;
    /** Show ExternalDNS Auto-Sync banner and DNS guidance cards (default: true) */
    showBanners?: boolean;
    /**
     * Live-check whether the resolved host's A record already points at
     * `serverIp` (debounced `GET /servers/{serverName}/check-dns`), for
     * surfaces that deploy straight onto a domain with no ExternalDNS zone
     * and want to say so before the user clicks deploy. Requires `serverName`.
     */
    checkDns?: boolean;
    /**
     * Fires once with the raw `GET /servers/{serverName}/domains` response,
     * whenever this picker fetches it on the caller's behalf (i.e. no
     * `domains` prop was given). Lets a caller that also needs
     * `activeCommonsServices`/`isLocal` off that same response read it here
     * instead of issuing a second, duplicate fetch.
     */
    onDomainsLoaded?: (data: {
        domains: ServerDomain[];
        activeCommonsServices?: string[];
        localTld?: string;
        isLocal?: boolean;
    }) => void;
    /** Custom extra content or actions inside the picker */
    children?: ReactNode;
    className?: string;
};

function parseInitialHost(
    host: string | null | undefined,
    domains: ServerDomain[],
    defaultSubdomain: string,
    isLocal: boolean,
    localTld: string = 'kube',
): {
    useCustomDomain: boolean;
    subdomain: string;
    baseDomain: string;
    customDomain: string;
} {
    const raw = (host ?? '').trim().toLowerCase();

    // 1. If an existing host string is supplied:
    if (raw) {
        // Check if raw matches or ends with any known domain in domains
        const matched = domains.find(
            (d) => raw === d.domain || raw.endsWith(`.${d.domain}`),
        );

        if (matched) {
            const isApex = raw === matched.domain;
            const sub = isApex
                ? ''
                : raw.slice(0, -(matched.domain.length + 1));

            return {
                useCustomDomain: false,
                subdomain: sub,
                baseDomain: matched.domain,
                customDomain: raw,
            };
        }

        // Host does not fall under any known domain -> Custom domain mode
        const bestBase =
            domains.find((d) => d.externalDns)?.domain ??
            domains[0]?.domain ??
            (isLocal ? localTld : '');
        const dotIndex = raw.indexOf('.');
        const sub = dotIndex > 0 ? raw.slice(0, dotIndex) : defaultSubdomain;

        return {
            useCustomDomain: true,
            subdomain: sub || defaultSubdomain,
            baseDomain: bestBase,
            customDomain: raw,
        };
    }

    // 2. Empty host -> defaults
    if (domains.length > 0) {
        const best =
            domains.find((d) => d.externalDns)?.domain ?? domains[0].domain;

        return {
            useCustomDomain: false,
            subdomain: defaultSubdomain,
            baseDomain: best,
            customDomain: defaultSubdomain
                ? `${defaultSubdomain}.${best}`
                : best,
        };
    }

    if (isLocal) {
        return {
            useCustomDomain: false,
            subdomain: defaultSubdomain,
            baseDomain: localTld,
            customDomain: defaultSubdomain
                ? `${defaultSubdomain}.${localTld}`
                : localTld,
        };
    }

    return {
        useCustomDomain: true,
        subdomain: defaultSubdomain,
        baseDomain: '',
        customDomain: '',
    };
}

export default function HostPicker({
    name,
    value,
    defaultValue,
    onChange,
    domains,
    serverName,
    serverIp,
    defaultSubdomain = 'app',
    isLocal,
    localTld: propLocalTld,
    disabled = false,
    label = 'Domain / Host Address',
    hideLabel = false,
    showBanners = true,
    checkDns = false,
    onDomainsLoaded,
    children,
    className,
}: HostPickerProps) {
    const onDomainsLoadedRef = useRef(onDomainsLoaded);
    useEffect(() => {
        onDomainsLoadedRef.current = onDomainsLoaded;
    });

    const pageLocalTld =
        (usePage().props as { localTld?: string }).localTld || 'kube';
    const [serverLocalTld, setServerLocalTld] = useState<string | null>(null);
    const activeLocalTld =
        propLocalTld || serverLocalTld || pageLocalTld || 'kube';

    const isLocalServer = Boolean(
        isLocal ||
        (serverIp && ['127.0.0.1', 'localhost', 'local'].includes(serverIp)) ||
        (!serverIp && !serverName),
    );

    const [fetchedDomains, setFetchedDomains] = useState<ServerDomain[] | null>(
        null,
    );
    const [loadingDomains, setLoadingDomains] = useState(false);
    const lastFetchedServerRef = useRef<string | null>(null);

    const hasDomainsProp = Boolean(domains && domains.length > 0);

    // Fetch domains dynamically if not passed via props but serverName is available
    useEffect(() => {
        if (hasDomainsProp || !serverName) {
            setLoadingDomains(false);

            return;
        }
        if (lastFetchedServerRef.current === serverName) {
            return;
        }
        lastFetchedServerRef.current = serverName;

        let cancelled = false;
        setLoadingDomains(true);

        const url = onDomainsLoadedRef.current
            ? `/servers/${encodeURIComponent(serverName)}/domains`
            : `/servers/${encodeURIComponent(serverName)}/domains?domains_only=1`;

        fetch(url)
            .then((res) => (res.ok ? res.json() : { domains: [] }))
            .then(
                (data: {
                    domains?: ServerDomain[];
                    activeCommonsServices?: string[];
                    localTld?: string;
                    isLocal?: boolean;
                }) => {
                    if (cancelled) return;
                    const fetched = data.domains ?? [];
                    if (Array.isArray(data.domains)) {
                        setFetchedDomains(fetched);
                    }
                    if (data.localTld) {
                        setServerLocalTld(data.localTld);
                    }
                    onDomainsLoadedRef.current?.({
                        domains: fetched,
                        activeCommonsServices: data.activeCommonsServices,
                        localTld: data.localTld,
                        isLocal: data.isLocal,
                    });
                },
            )
            .catch(() => {
                if (!cancelled) setFetchedDomains([]);
            })
            .finally(() => {
                if (!cancelled) setLoadingDomains(false);
            });

        return () => {
            cancelled = true;
            setLoadingDomains(false);
        };
    }, [serverName, hasDomainsProp]);

    const activeDomains = useMemo(() => {
        if (domains && domains.length > 0) return domains;
        if (fetchedDomains && fetchedDomains.length > 0) return fetchedDomains;
        return domains ?? [];
    }, [domains, fetchedDomains]);

    const initialParsed = useMemo(
        () =>
            parseInitialHost(
                value !== undefined ? value : defaultValue,
                activeDomains,
                defaultSubdomain,
                isLocalServer,
                activeLocalTld,
            ),
        // Only run on mount / first render
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );

    const [useCustomDomain, setUseCustomDomain] = useState<boolean>(
        initialParsed.useCustomDomain,
    );
    const [subdomain, setSubdomain] = useState<string>(initialParsed.subdomain);
    const [baseDomain, setBaseDomain] = useState<string>(
        initialParsed.baseDomain,
    );
    const [customDomain, setCustomDomain] = useState<string>(
        initialParsed.customDomain,
    );

    const [domainDropdownOpen, setDomainDropdownOpen] = useState(false);
    const domainDropdownRef = useRef<HTMLDivElement>(null);

    const initialResolved = initialParsed.useCustomDomain
        ? initialParsed.customDomain.trim().toLowerCase()
        : initialParsed.baseDomain
          ? initialParsed.subdomain
              ? `${initialParsed.subdomain.trim().toLowerCase()}.${initialParsed.baseDomain.trim().toLowerCase()}`
              : initialParsed.baseDomain.trim().toLowerCase()
          : initialParsed.subdomain.trim().toLowerCase();

    const lastEmittedHostRef = useRef<string | null>(
        value ?? defaultValue ?? initialResolved,
    );
    const onChangeRef = useRef(onChange);
    useEffect(() => {
        onChangeRef.current = onChange;
    });

    // Sync whenever incoming controlled value changes from outside
    useEffect(() => {
        if (value === undefined) return;
        // If the incoming value matches what we already emitted from internal state, skip!
        // This is critical to prevent typing loops from resetting user input.
        if (value === lastEmittedHostRef.current) return;
        lastEmittedHostRef.current = value;
        const parsed = parseInitialHost(
            value,
            activeDomains,
            defaultSubdomain,
            isLocalServer,
            activeLocalTld,
        );
        setUseCustomDomain(parsed.useCustomDomain);
        setSubdomain(parsed.subdomain);
        setBaseDomain(parsed.baseDomain);
        setCustomDomain(parsed.customDomain);
    }, [value, activeDomains, defaultSubdomain, isLocalServer, activeLocalTld]);

    // When activeDomains loads/updates and baseDomain is empty, auto-pick best domain
    useEffect(() => {
        if (!baseDomain && !useCustomDomain) {
            if (activeDomains.length > 0) {
                const best =
                    activeDomains.find((d) => d.externalDns)?.domain ??
                    activeDomains[0].domain;
                setBaseDomain(best);
            } else if (isLocalServer) {
                setBaseDomain(activeLocalTld);
            }
        }
    }, [
        activeDomains,
        baseDomain,
        useCustomDomain,
        isLocalServer,
        activeLocalTld,
    ]);

    // Domains fetched by serverName arrive after the initial mount, by which
    // point `useCustomDomain` has already defaulted to true (nothing was
    // known yet). Switch back to the connected-domains picker once they land
    // — but only while the field is still untouched, so it never clobbers a
    // domain the user already started typing.
    useEffect(() => {
        if (!fetchedDomains || fetchedDomains.length === 0) return;
        if (!useCustomDomain || customDomain.trim() !== '') return;

        const best =
            fetchedDomains.find((d) => d.externalDns)?.domain ??
            fetchedDomains[0].domain;
        setBaseDomain(best);
        setUseCustomDomain(false);
        // Reacts only to the fetch landing, not to the mode/text it then sets.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fetchedDomains]);

    // Close dropdown on outside click or Escape
    useEffect(() => {
        if (!domainDropdownOpen) return;

        function handleClickOutside(event: MouseEvent) {
            if (
                domainDropdownRef.current &&
                !domainDropdownRef.current.contains(event.target as Node)
            ) {
                setDomainDropdownOpen(false);
            }
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setDomainDropdownOpen(false);
            }
        }

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [domainDropdownOpen]);

    const selectedDomainMeta = useMemo(
        () => activeDomains.find((d) => d.domain === baseDomain),
        [activeDomains, baseDomain],
    );

    const matchedExternalDnsDomain = useMemo(() => {
        if (useCustomDomain) {
            const trimmed = customDomain.trim().toLowerCase();
            return trimmed === ''
                ? undefined
                : activeDomains.find(
                      (d) =>
                          d.externalDns &&
                          (trimmed === d.domain ||
                              trimmed.endsWith(`.${d.domain}`)),
                  );
        }
        return selectedDomainMeta?.externalDns ? selectedDomainMeta : undefined;
    }, [useCustomDomain, customDomain, activeDomains, selectedDomainMeta]);

    const hasExternalDns = Boolean(matchedExternalDnsDomain);

    const resolvedDomain = useMemo(() => {
        if (useCustomDomain) {
            return customDomain.trim().toLowerCase();
        }
        const sub = subdomain.trim().toLowerCase();
        const base = baseDomain.trim().toLowerCase();
        if (!base) return sub;
        if (!sub) return base;
        return `${sub}.${base}`;
    }, [useCustomDomain, customDomain, subdomain, baseDomain]);

    // Notify parent of resolved change ONLY when the resolved domain actually changes
    useEffect(() => {
        if (resolvedDomain === lastEmittedHostRef.current) {
            return;
        }
        lastEmittedHostRef.current = resolvedDomain;
        onChangeRef.current?.(resolvedDomain, {
            subdomain,
            baseDomain,
            useCustomDomain,
            hasExternalDns,
            matchedZone: matchedExternalDnsDomain,
        });
    }, [
        resolvedDomain,
        subdomain,
        baseDomain,
        useCustomDomain,
        hasExternalDns,
        matchedExternalDnsDomain,
    ]);

    const [dnsStatus, setDnsStatus] = useState<{
        checking: boolean;
        checked: boolean;
        matches: boolean;
        resolvedIp: string | null;
    }>({ checking: false, checked: false, matches: false, resolvedIp: null });

    useEffect(() => {
        if (!checkDns || !resolvedDomain || !serverName || hasExternalDns) {
            setDnsStatus({
                checking: false,
                checked: false,
                matches: false,
                resolvedIp: null,
            });
            return;
        }

        let cancelled = false;
        setDnsStatus((prev) => ({ ...prev, checking: true }));

        const timer = setTimeout(() => {
            fetch(
                `/servers/${encodeURIComponent(serverName)}/check-dns?domain=${encodeURIComponent(resolvedDomain)}`,
            )
                .then((res) => (res.ok ? res.json() : null))
                .then(
                    (
                        data: {
                            matches?: boolean;
                            resolvedIp?: string | null;
                        } | null,
                    ) => {
                        if (cancelled) return;
                        setDnsStatus({
                            checking: false,
                            checked: true,
                            matches: Boolean(data?.matches),
                            resolvedIp: data?.resolvedIp ?? null,
                        });
                    },
                )
                .catch(() => {
                    if (!cancelled) {
                        setDnsStatus((prev) => ({
                            ...prev,
                            checking: false,
                            checked: false,
                        }));
                    }
                });
        }, 400);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [checkDns, resolvedDomain, serverName, hasExternalDns]);

    const handleToggleCustomDomain = () => {
        if (useCustomDomain) {
            setUseCustomDomain(false);
            // Attempt to decompose customDomain into subdomain and baseDomain if it matches
            const trimmed = customDomain.trim().toLowerCase();
            const matched = activeDomains.find(
                (d) => trimmed === d.domain || trimmed.endsWith(`.${d.domain}`),
            );
            if (matched) {
                setBaseDomain(matched.domain);
                const sub =
                    trimmed === matched.domain
                        ? ''
                        : trimmed.slice(0, -(matched.domain.length + 1));
                setSubdomain(sub);
            }
        } else {
            setUseCustomDomain(true);
            setCustomDomain(resolvedDomain);
        }
    };

    return (
        <div className={cn('space-y-2', className)}>
            {name && <input type="hidden" name={name} value={resolvedDomain} />}

            {/* Header / Actions Row */}
            {!hideLabel && (
                <div className="flex flex-wrap items-center justify-between gap-1">
                    <label className="text-xs font-medium text-muted-foreground">
                        {label}
                    </label>
                    <div className="flex items-center gap-2">
                        {loadingDomains ? (
                            <span className="text-xs text-muted-foreground">
                                Detecting DNS zones…
                            </span>
                        ) : hasExternalDns ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-success dark:text-emerald-400">
                                <Sparkles className="size-3" />
                                <span>ExternalDNS Auto-Sync</span>
                            </span>
                        ) : isLocalServer ? (
                            <button
                                type="button"
                                disabled={disabled}
                                onClick={() => {
                                    setBaseDomain(activeLocalTld);
                                    setUseCustomDomain(false);
                                }}
                                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-45"
                            >
                                <Zap className="size-3" />
                                <span>Use local .{activeLocalTld}</span>
                            </button>
                        ) : null}

                        <button
                            type="button"
                            disabled={disabled}
                            onClick={handleToggleCustomDomain}
                            className="cursor-pointer text-xs font-medium text-primary hover:underline disabled:opacity-45"
                        >
                            {useCustomDomain
                                ? activeDomains.length > 0
                                    ? 'Pick connected base domain'
                                    : 'Use subdomain + domain'
                                : '+ Custom full domain'}
                        </button>
                    </div>
                </div>
            )}

            {/* Inputs Row */}
            {useCustomDomain ? (
                <div className="relative">
                    <input
                        type="text"
                        value={customDomain}
                        disabled={disabled}
                        onChange={(e) =>
                            setCustomDomain(
                                e.target.value
                                    .trim()
                                    .toLowerCase()
                                    .replace(/^https?:\/\//, '')
                                    .replace(/\/.*$/, ''),
                            )
                        }
                        placeholder="app.example.com"
                        className="w-full rounded-xl border-0 bg-card py-2.5 pr-3 pl-9 font-mono text-sm text-foreground ring-1 ring-border outline-none focus:ring-2 focus:ring-primary disabled:opacity-45"
                        required
                    />
                    <Globe className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
                </div>
            ) : (
                <div className="flex items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                        <input
                            type="text"
                            value={subdomain}
                            disabled={disabled}
                            onChange={(e) =>
                                setSubdomain(
                                    e.target.value
                                        .trim()
                                        .toLowerCase()
                                        .replace(/[^a-z0-9-]/g, ''),
                                )
                            }
                            placeholder={defaultSubdomain}
                            className="w-full rounded-xl border-0 bg-card py-2.5 pr-2 pl-9 font-mono text-sm text-foreground ring-1 ring-border outline-none focus:ring-2 focus:ring-primary disabled:opacity-45"
                            required
                        />
                        <Globe className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
                    </div>

                    <span className="shrink-0 text-sm font-semibold text-muted-foreground">
                        .
                    </span>

                    {activeDomains.length > 0 ? (
                        <div
                            ref={domainDropdownRef}
                            className="relative shrink-0"
                        >
                            <button
                                type="button"
                                disabled={disabled}
                                onClick={() =>
                                    setDomainDropdownOpen((prev) => !prev)
                                }
                                className={cn(
                                    'flex h-[42px] cursor-pointer items-center justify-between gap-2 rounded-xl bg-card px-3.5 font-mono text-xs text-foreground ring-1 transition outline-none disabled:cursor-not-allowed disabled:opacity-45',
                                    domainDropdownOpen
                                        ? 'bg-primary/5 shadow-xs ring-2 ring-primary'
                                        : 'ring-border hover:bg-muted/30 hover:ring-primary/50',
                                )}
                            >
                                <div className="flex min-w-0 items-center gap-1.5">
                                    <span className="max-w-[130px] truncate font-semibold sm:max-w-[180px]">
                                        {baseDomain || 'Select domain'}
                                    </span>
                                    {selectedDomainMeta?.externalDns ? (
                                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                            <Sparkles className="size-2.5" />
                                            {selectedDomainMeta.dnsProvider ===
                                            'route53'
                                                ? 'Route 53'
                                                : 'Cloudflare'}
                                        </span>
                                    ) : selectedDomainMeta?.tls ? (
                                        <span className="shrink-0 rounded-full bg-blue-500/10 px-1.5 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-300">
                                            TLS
                                        </span>
                                    ) : null}
                                </div>
                                <ChevronDown
                                    className={cn(
                                        'size-3.5 shrink-0 text-muted-foreground transition-transform duration-200',
                                        domainDropdownOpen &&
                                            'rotate-180 text-primary',
                                    )}
                                />
                            </button>

                            {domainDropdownOpen && (
                                <div className="absolute top-full right-0 z-50 mt-1.5 w-72 animate-in overflow-hidden rounded-xl bg-card p-1.5 shadow-2xl ring-1 ring-border duration-100 zoom-in-95 fade-in sm:w-80">
                                    <div className="px-2.5 py-1.5 text-xs font-medium text-muted-foreground">
                                        Cluster Domains & Zones
                                    </div>
                                    <div className="flex flex-col gap-0.5">
                                        {activeDomains.map((d) => {
                                            const isSelected =
                                                d.domain === baseDomain;
                                            return (
                                                <button
                                                    key={d.domain}
                                                    type="button"
                                                    onClick={() => {
                                                        setBaseDomain(d.domain);
                                                        setUseCustomDomain(
                                                            false,
                                                        );
                                                        setDomainDropdownOpen(
                                                            false,
                                                        );
                                                    }}
                                                    className={cn(
                                                        'flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition',
                                                        isSelected
                                                            ? 'bg-primary/10 font-semibold text-primary'
                                                            : 'text-foreground hover:bg-muted/60',
                                                    )}
                                                >
                                                    <div className="flex min-w-0 items-center gap-2">
                                                        <span className="truncate font-mono text-xs">
                                                            {d.domain}
                                                        </span>
                                                        {d.externalDns ? (
                                                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                                                <Sparkles className="size-2.5" />
                                                                ExternalDNS
                                                            </span>
                                                        ) : d.tls ? (
                                                            <span className="shrink-0 rounded-full bg-blue-500/10 px-1.5 py-0.5 text-xs font-medium text-blue-700 dark:text-blue-300">
                                                                TLS
                                                            </span>
                                                        ) : null}
                                                    </div>
                                                    {isSelected && (
                                                        <Check className="size-3.5 shrink-0 text-primary" />
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <div className="my-1 border-t border-border/60" />

                                    <button
                                        type="button"
                                        onClick={() => {
                                            setUseCustomDomain(true);
                                            setCustomDomain(resolvedDomain);
                                            setDomainDropdownOpen(false);
                                        }}
                                        className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
                                    >
                                        <Plus className="size-3.5 text-muted-foreground" />
                                        <span>Enter custom full domain…</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <input
                            type="text"
                            value={baseDomain}
                            disabled={disabled}
                            onChange={(e) => setBaseDomain(e.target.value)}
                            placeholder={
                                isLocalServer ? activeLocalTld : 'example.com'
                            }
                            className="w-48 rounded-xl border-0 bg-card px-3 py-2.5 font-mono text-sm text-foreground ring-1 ring-border outline-none focus:ring-2 focus:ring-primary disabled:opacity-45"
                            required
                        />
                    )}
                </div>
            )}

            {/* Live Address & Indicator */}
            <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                <span className="truncate">
                    Live address:{' '}
                    <span className="font-mono font-semibold text-foreground">
                        https://{resolvedDomain || '…'}
                    </span>
                </span>
                {hasExternalDns ? (
                    <span className="inline-flex shrink-0 items-center gap-1 font-medium text-success dark:text-emerald-400">
                        <Check className="size-3" /> ExternalDNS Auto-Sync
                    </span>
                ) : checkDns && dnsStatus.checking ? (
                    <span className="shrink-0 text-muted-foreground">
                        Checking DNS…
                    </span>
                ) : checkDns && dnsStatus.checked && dnsStatus.matches ? (
                    <span className="inline-flex shrink-0 items-center gap-1 font-medium text-success dark:text-emerald-400">
                        <Check className="size-3" /> A record points to{' '}
                        {serverIp}
                    </span>
                ) : null}
            </div>

            {/* Banners */}
            {showBanners && (
                <>
                    {hasExternalDns ? (
                        <div className="mt-2.5 rounded-xl border border-success/30 bg-success-soft/70 p-3.5 text-xs ring-1 ring-success/20 dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-500/30">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 font-semibold text-emerald-950 dark:text-emerald-200">
                                    <Sparkles className="size-3.5 text-success dark:text-emerald-400" />
                                    <span>
                                        ExternalDNS Auto-Sync (
                                        {matchedExternalDnsDomain?.dnsProvider ===
                                        'route53'
                                            ? 'Route 53'
                                            : 'Cloudflare'}
                                        ) Active
                                    </span>
                                </div>
                                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                                    Zero Config
                                </span>
                            </div>
                            <p className="mt-1.5 text-xs leading-relaxed text-emerald-800/90 dark:text-emerald-300/80">
                                This cluster manages{' '}
                                <strong className="font-mono text-emerald-950 dark:text-emerald-100">
                                    {matchedExternalDnsDomain?.domain ??
                                        baseDomain}
                                </strong>{' '}
                                via ExternalDNS. An A-record for{' '}
                                <strong className="font-mono text-emerald-950 dark:text-emerald-100">
                                    {resolvedDomain}
                                </strong>{' '}
                                will be synchronized automatically once
                                deployed. Traefik automatically handles
                                Let&rsquo;s Encrypt SSL certificates.
                            </p>
                        </div>
                    ) : serverIp &&
                      !['127.0.0.1', 'localhost', 'local'].includes(
                          serverIp,
                      ) ? (
                        <div className="mt-2.5 rounded-xl border border-border bg-muted/60 p-3 text-xs">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 font-medium text-foreground">
                                    <Globe className="size-3.5 text-muted-foreground" />
                                    <span>
                                        DNS for GoDaddy, Namecheap &amp;
                                        External Registrars
                                    </span>
                                </div>
                                <CopyButton
                                    value={serverIp}
                                    label="Copy Server IP"
                                    className="text-xs font-medium text-primary hover:underline"
                                />
                            </div>
                            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                {checkDns &&
                                dnsStatus.checked &&
                                dnsStatus.matches ? (
                                    <>
                                        Traffic already resolves to{' '}
                                        <strong className="font-mono text-foreground">
                                            <Redactable
                                                value={serverIp}
                                                kind="ip"
                                            />
                                        </strong>{' '}
                                        — ready to go.
                                    </>
                                ) : (
                                    <>
                                        Create an{' '}
                                        <strong className="text-foreground">
                                            A-record
                                        </strong>{' '}
                                        for{' '}
                                        <strong className="font-mono text-foreground">
                                            {resolvedDomain || 'your host'}
                                        </strong>{' '}
                                        pointing to{' '}
                                        <strong className="font-mono text-foreground">
                                            {serverIp}
                                        </strong>
                                        .
                                    </>
                                )}
                            </p>
                        </div>
                    ) : null}
                </>
            )}

            {children}
        </div>
    );
}
