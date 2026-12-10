import { useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Code2, Copy, ExternalLink, Filter, Server } from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import { brandIcon } from '@/components/tool-logo';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { ExternalLinkButton } from '@/lib/open-external';
import { cn } from '@/lib/utils';
import type {
    CompanionApp,
    PlexServiceCategoryDetail,
    PlexServiceOptionDetail,
    PlexTenant,
    PodMetrics,
    Server as ServerRecord,
} from '@/types/larakube';
import ImageRef from '@/components/image-ref';
import StatusPill from '@/components/status-pill';
import PlexPauseButton from './plex-pause-button';
import PlexPublicAddress from './plex-public-address';
import PlexUpdateButton, { type CommonsChange } from './plex-update-button';

/**
 * The companion GUI that makes sense for this engine's driver, if it's
 * installed and running — mirrors the CLI's own driver → companion mapping
 * (ensureProjectCompanions()/companionAccessRows()), so "Open in pgAdmin"
 * only appears where the CLI itself would wire that companion up.
 */
function companionForDriver(
    driver: string,
    companions?: CompanionApp[] | null,
): CompanionApp | null {
    if (!companions || companions.length === 0) return null;

    const d = driver.toLowerCase();
    const find = (slug: string) =>
        companions.find((c) => c.slug === slug && c.installed && c.running) ??
        null;

    if (d.includes('postgres')) return find('pgadmin') ?? find('adminer');
    if (d.includes('mysql') || d.includes('maria')) {
        return find('phpmyadmin') ?? find('adminer');
    }
    if (d.includes('sqlite')) return find('adminer');
    if (d.includes('redis')) return find('redisinsight');
    if (d.includes('mongo')) return find('mongo-express');

    return null;
}

function parseMemoryToMiB(str?: string | null): number {
    if (!str) return 0;
    const clean = str.trim().toLowerCase();
    if (clean.endsWith('gi')) {
        return (parseFloat(clean.replace('gi', '')) || 0) * 1024;
    }
    if (clean.endsWith('mi')) {
        return parseFloat(clean.replace('mi', '')) || 0;
    }
    if (clean.endsWith('ki')) {
        return (parseFloat(clean.replace('ki', '')) || 0) / 1024;
    }
    return parseFloat(clean) || 0;
}

function parseCpuToMilli(str?: string | null): number {
    if (!str) return 0;
    const clean = str.trim().toLowerCase();
    if (clean.endsWith('m')) {
        return parseFloat(clean.replace('m', '')) || 0;
    }
    return (parseFloat(clean) || 0) * 1000;
}

type EngineSpec = {
    memoryLimitMiB: number;
    cpuLimitMilli: number;
    maxCapacity: number;
    capacityLabel: string;
    capacityUnit: string;
};

function getEngineSpec(driver: string): EngineSpec {
    const d = driver.toLowerCase();
    if (d.includes('redis')) {
        return {
            memoryLimitMiB: 256,
            cpuLimitMilli: 250,
            maxCapacity: 16,
            capacityLabel: 'DB Slots',
            capacityUnit: 'slots',
        };
    }
    if (d.includes('postgres') || d.includes('mysql')) {
        return {
            memoryLimitMiB: 512,
            cpuLimitMilli: 500,
            maxCapacity: 100,
            capacityLabel: 'Connections',
            capacityUnit: 'conn',
        };
    }
    if (d.includes('meili')) {
        return {
            memoryLimitMiB: 512,
            cpuLimitMilli: 500,
            maxCapacity: 50,
            capacityLabel: 'Indices',
            capacityUnit: 'idx',
        };
    }
    if (d.includes('seaweed') || d.includes('garage')) {
        return {
            memoryLimitMiB: 512,
            cpuLimitMilli: 500,
            maxCapacity: 100,
            capacityLabel: 'S3 Buckets',
            capacityUnit: 'buckets',
        };
    }
    if (
        d.includes('chrome') ||
        d.includes('render') ||
        d.includes('headless')
    ) {
        return {
            memoryLimitMiB: 512,
            cpuLimitMilli: 500,
            maxCapacity: 5,
            capacityLabel: 'Workers',
            capacityUnit: 'workers',
        };
    }
    return {
        memoryLimitMiB: 512,
        cpuLimitMilli: 500,
        maxCapacity: 50,
        capacityLabel: 'Capacity',
        capacityUnit: 'slots',
    };
}

/** Status colour only: green below 70%, amber to 89%, red from 90%. */
function usageFill(percent: number): string {
    if (percent >= 90) {
        return 'bg-destructive';
    }

    return percent >= 70 ? 'bg-warning' : 'bg-success';
}

function UsageBar({ percent }: { percent: number }) {
    const clamped = Math.min(100, Math.max(0, percent));

    return (
        <div
            role="meter"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={clamped}
            className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
        >
            <div
                className={cn('h-full rounded-full', usageFill(clamped))}
                style={{ width: `${clamped}%` }}
            />
        </div>
    );
}

function UsageStat({
    label,
    value,
    left,
    percent,
}: {
    label: string;
    value: string;
    left: string;
    percent: number | null;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <span className="truncate text-xs text-muted-foreground">
                {label}
            </span>
            <span className="text-sm font-medium tabular-nums">{value}</span>
            {percent !== null && <UsageBar percent={percent} />}
            <span className="text-xs text-muted-foreground">{left}</span>
        </div>
    );
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-center gap-3">
            <dt className="w-20 shrink-0 text-xs text-muted-foreground">
                {label}
            </dt>
            <dd className="flex min-w-0 flex-1 items-center gap-2">
                {children}
            </dd>
        </div>
    );
}

export default function PlexServiceEngineCard({
    category,
    option,
    podMetrics,
    tenants,
    onFilterByEngine,
    onQuickConnect,
    companions,
    server,
    image = null,
    changes = [],
    paused = false,
}: {
    category: PlexServiceCategoryDetail;
    option: PlexServiceOptionDetail;
    podMetrics?: PodMetrics | null;
    tenants: PlexTenant[];
    onFilterByEngine: (driver: string) => void;
    onQuickConnect: (driver: string) => void;
    companions?: CompanionApp[] | null;
    server: ServerRecord;
    /** The image the engine runs, from the Commons spec. */
    image?: string | null;
    /** What this CLI build would change on the Commons (`plex:outdated`). */
    changes?: CommonsChange[];
    paused?: boolean;
}) {
    const change =
        changes.find((candidate) => candidate.service === option.driver) ??
        null;
    const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
    const companion = companionForDriver(option.driver, companions);

    const mark = brandIcon(option.driver);

    // Look up telemetry for this component
    const normalizedDriver = option.driver.toLowerCase();
    const componentMetrics =
        podMetrics?.components?.[normalizedDriver] ||
        podMetrics?.components?.[normalizedDriver.replace('fs', '')] ||
        (normalizedDriver.includes('chrome') ||
        normalizedDriver.includes('render')
            ? podMetrics?.components?.['headless-shell'] ||
              podMetrics?.components?.['chrome']
            : null);

    // Calculate tenant / slice footprint for this engine
    let allocationDetail = '';
    let allocationCount = 0;
    if (category.key === 'database') {
        const dbs = tenants.filter(
            (t) =>
                Boolean(t.database) &&
                (!t.databaseService || t.databaseService === option.driver),
        );
        allocationCount = dbs.length;
        allocationDetail = `${allocationCount} ${allocationCount === 1 ? 'Database' : 'Databases'}`;
    } else if (category.key === 'cache') {
        const redisTenants = tenants.filter(
            (t) => t.redisIndex !== null && t.redisIndex !== undefined,
        );
        allocationCount = redisTenants.length;
        allocationDetail = `${allocationCount} Valkey DB ${allocationCount === 1 ? 'Index' : 'Indices'}`;
    } else if (category.key === 'storage') {
        const s3Tenants = tenants.filter((t) => Boolean(t.s3Bucket));
        allocationCount = s3Tenants.length;
        allocationDetail = `${allocationCount} S3 ${allocationCount === 1 ? 'Bucket' : 'Buckets'}`;
    } else {
        allocationDetail = 'Dedicated Service';
    }

    const spec = getEngineSpec(option.driver);

    // RAM calculation
    const usedMemMiB = parseMemoryToMiB(componentMetrics?.memory);
    const ramPercent = componentMetrics?.memory
        ? Math.min(100, Math.round((usedMemMiB / spec.memoryLimitMiB) * 100))
        : null;
    const memRemainingMiB = Math.max(
        0,
        spec.memoryLimitMiB - Math.round(usedMemMiB),
    );

    // CPU calculation
    const usedCpuMilli = parseCpuToMilli(componentMetrics?.cpu);
    const cpuPercent = componentMetrics?.cpu
        ? Math.min(100, Math.round((usedCpuMilli / spec.cpuLimitMilli) * 100))
        : null;
    const cpuRemainingMilli = Math.max(
        0,
        spec.cpuLimitMilli - Math.round(usedCpuMilli),
    );

    // Capacity / Connections calculation
    const isChrome =
        option.driver.toLowerCase().includes('chrome') ||
        option.driver.toLowerCase().includes('render');
    const usedCapacity = isChrome ? 1 : allocationCount;
    const capPercent = Math.min(
        100,
        Math.round((usedCapacity / spec.maxCapacity) * 100),
    );
    const capRemaining = Math.max(0, spec.maxCapacity - usedCapacity);

    const copyToClipboard = (text: string, label: string) => {
        void navigator.clipboard.writeText(text);
        setCopiedLabel(label);
        setTimeout(() => setCopiedLabel(null), 2000);
    };

    const internalDetail = option.details.find((d) => d.label === 'Internal');
    const publicDetail = option.details.find(
        (d) => d.label === 'Public' || d.label === 'Console',
    );
    const hasAddressRows = Boolean(
        image || internalDetail || publicDetail?.value,
    );

    return (
        <Card className="h-full gap-5 p-5">
            <header className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/40">
                        {mark ?? (
                            <Server className="size-4 text-muted-foreground" />
                        )}
                    </span>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-medium text-foreground">
                                {option.label}
                            </h3>
                            <Badge variant="secondary">{category.label}</Badge>
                        </div>
                        <p className="text-sm text-muted-foreground">
                            {allocationDetail}
                        </p>
                    </div>
                </div>
                {paused ? (
                    <StatusPill tone="warn">Paused</StatusPill>
                ) : (
                    <StatusPill tone="ok">Active</StatusPill>
                )}
            </header>

            <div className="grid grid-cols-3 gap-4">
                <UsageStat
                    label="RAM"
                    value={usedMemMiB > 0 ? `${Math.round(usedMemMiB)}Mi` : '—'}
                    left={
                        usedMemMiB > 0 ? `${memRemainingMiB}Mi left` : 'Optimal'
                    }
                    percent={ramPercent}
                />
                <UsageStat
                    label="CPU"
                    value={
                        usedCpuMilli > 0 ? `${Math.round(usedCpuMilli)}m` : '—'
                    }
                    left={
                        usedCpuMilli > 0
                            ? `${cpuRemainingMilli}m left`
                            : 'Optimal'
                    }
                    percent={cpuPercent}
                />
                <UsageStat
                    label={spec.capacityLabel}
                    value={`${usedCapacity} / ${spec.maxCapacity}`}
                    left={`${capRemaining} left`}
                    percent={capPercent}
                />
            </div>

            {hasAddressRows && (
                <dl className="space-y-2.5">
                    {image && (
                        <InfoRow label="Image">
                            <ImageRef
                                container={{
                                    running: image,
                                    available:
                                        change?.to && change.to !== change.from
                                            ? change.to
                                            : null,
                                }}
                                className="flex-1"
                            />
                            {change && change.to === change.from && (
                                <Badge
                                    variant="outline"
                                    className="shrink-0"
                                    title="Same image, new probes, limits or config"
                                >
                                    new settings
                                </Badge>
                            )}
                        </InfoRow>
                    )}

                    {internalDetail && (
                        <InfoRow label="In-cluster">
                            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground select-all">
                                {internalDetail.value}
                            </span>
                            <Button
                                variant="ghost"
                                size="xs"
                                className="size-6 shrink-0 px-0"
                                onClick={() =>
                                    copyToClipboard(
                                        internalDetail.value || '',
                                        'internal',
                                    )
                                }
                                title={`Copy the in-cluster address ${internalDetail.value ?? ''}`}
                                aria-label="Copy in-cluster address"
                            >
                                {copiedLabel === 'internal' ? (
                                    <Check className="size-3.5 text-success" />
                                ) : (
                                    <Copy className="size-3.5" />
                                )}
                            </Button>
                        </InfoRow>
                    )}

                    {publicDetail && publicDetail.value && (
                        <InfoRow label={publicDetail.label}>
                            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground select-all">
                                {publicDetail.value.replace(/^https?:\/\//, '')}
                            </span>
                            <ExternalLinkButton
                                url={publicDetail.value}
                                className={buttonClass(
                                    'ghost',
                                    'xs',
                                    'size-6 shrink-0 px-0',
                                )}
                                title={`Open the ${publicDetail.label.toLowerCase()} address ${publicDetail.value}`}
                                aria-label={`Open the ${publicDetail.label.toLowerCase()} address`}
                            >
                                <ExternalLink className="size-3.5" />
                            </ExternalLinkButton>
                        </InfoRow>
                    )}
                </dl>
            )}

            {option.needsPublicAddress && (
                <PlexPublicAddress server={server} option={option} />
            )}

            {companion?.url && (
                <p className="text-xs leading-snug text-muted-foreground">
                    {companion.name} opens with no connection set up — each
                    tenant has its own credentials. Find yours in the{' '}
                    <span className="font-medium text-foreground">Connect</span>{' '}
                    card on your project&apos;s page.
                </p>
            )}

            <footer className="mt-auto flex flex-wrap items-center gap-2 border-t pt-4">
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => onQuickConnect(option.driver)}
                    className="text-muted-foreground hover:text-foreground"
                >
                    <Code2 className="size-3.5" />
                    <span>Quick Connect</span>
                </Button>

                {allocationCount > 0 && (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onFilterByEngine(option.driver)}
                        className="text-muted-foreground hover:text-foreground"
                    >
                        <Filter className="size-3.5" />
                        <span>Filter {allocationCount} Tenants</span>
                    </Button>
                )}

                {companion?.url && (
                    <ExternalLinkButton
                        url={companion.url}
                        className={buttonClass(
                            'ghost',
                            'sm',
                            'text-muted-foreground hover:text-foreground',
                        )}
                        title={`Opens the shared ${companion.name} tool — it has no connection preset. Add one using your project's own host/user/password, shown in the Connect card on your project's page.`}
                    >
                        <ExternalLink className="size-3.5" />
                        <span>Open in {companion.name}</span>
                    </ExternalLinkButton>
                )}

                <div className="ml-auto flex items-center gap-2">
                    <PlexUpdateButton
                        server={server}
                        changes={changes}
                        service={option.driver}
                        size="sm"
                    />
                    <PlexPauseButton
                        server={server}
                        service={option.driver}
                        label={option.label}
                        paused={paused}
                        tenantCount={allocationCount}
                    />
                </div>
            </footer>
        </Card>
    );
}
