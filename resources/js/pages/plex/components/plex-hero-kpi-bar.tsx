import { Activity, Database, Layers, Server } from 'lucide-react';
import type { ReactNode } from 'react';
import StatusPill from '@/components/status-pill';
import { brandIcon } from '@/components/tool-logo';
import { cn } from '@/lib/utils';
import type {
    NodeMetrics,
    PlexCommonsServicesReport,
    PlexStatus,
    PodMetrics,
} from '@/types/larakube';

/** Status colour only: green below 70%, amber to 89%, red from 90%. */
function usageFill(percent: number): string {
    if (percent >= 90) {
        return 'bg-destructive';
    }

    return percent >= 70 ? 'bg-warning' : 'bg-success';
}

function UsageBar({
    percent,
    fillClassName,
}: {
    percent: number;
    fillClassName?: string;
}) {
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
                className={cn(
                    'h-full rounded-full',
                    fillClassName ?? usageFill(clamped),
                )}
                style={{ width: `${clamped}%` }}
            />
        </div>
    );
}

function KpiTile({
    label,
    icon,
    aside,
    value,
    detail,
    percent,
    fillClassName,
    children,
}: {
    label: string;
    icon?: ReactNode;
    aside?: ReactNode;
    value: ReactNode;
    detail: ReactNode;
    percent?: number | null;
    fillClassName?: string;
    children?: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-5">
            <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-muted-foreground">{label}</span>
                {aside}
                {icon}
            </div>
            <div className="min-w-0">
                <p className="text-2xl font-semibold tabular-nums">{value}</p>
                <p className="truncate text-xs text-muted-foreground">
                    {detail}
                </p>
            </div>
            {percent !== null && percent !== undefined && (
                <UsageBar percent={percent} fillClassName={fillClassName} />
            )}
            {children}
        </div>
    );
}

export default function PlexHeroKpiBar({
    plex,
    services,
    podMetrics,
    nodeMetrics,
}: {
    plex: PlexStatus;
    services?: PlexCommonsServicesReport | null;
    podMetrics?: PodMetrics | null;
    nodeMetrics?: NodeMetrics | null;
}) {
    const toolTenants = plex.tenants?.tool ?? [];
    const projectTenants = plex.tenants?.project ?? [];
    const customTenants = plex.tenants?.custom ?? [];
    const allTenants = [...toolTenants, ...projectTenants, ...customTenants];

    // Compute active engines and unique drivers
    const allOptions = services?.categories.flatMap((c) => c.options) ?? [];
    const activeOptions = allOptions.filter((o) => o.enabled);
    const activeEnginesCount = activeOptions.length;
    const totalEnginesCount = allOptions.length;
    const activePercentage = Math.round(
        (activeEnginesCount / (totalEnginesCount || 1)) * 100,
    );

    // Compute resource allocations across all tenants
    const dbCount = allTenants.filter((t) => Boolean(t.database)).length;
    const redisCount = allTenants.filter(
        (t) => t.redisIndex !== null && t.redisIndex !== undefined,
    ).length;
    const s3Count = allTenants.filter((t) => Boolean(t.s3Bucket)).length;
    const totalSlices = dbCount + redisCount + s3Count;

    // Compute live footprint from pod metrics
    const components = podMetrics?.components
        ? Object.entries(podMetrics.components)
        : [];
    const hasMetrics = podMetrics?.available && components.length > 0;

    let totalCpuMilli = 0;
    let totalMemoryMiB = 0;
    for (const [, stat] of components) {
        if (stat.cpu) {
            const m = parseInt(stat.cpu.replace('m', ''), 10);
            if (!isNaN(m)) totalCpuMilli += m;
        }
        if (stat.memory) {
            const mem = stat.memory.toLowerCase();
            if (mem.endsWith('mi')) {
                const val = parseFloat(mem.replace('mi', ''));
                if (!isNaN(val)) totalMemoryMiB += val;
            } else if (mem.endsWith('gi')) {
                const val = parseFloat(mem.replace('gi', ''));
                if (!isNaN(val)) totalMemoryMiB += val * 1024;
            }
        }
    }

    const formattedCpu = totalCpuMilli > 0 ? `${totalCpuMilli}m` : null;
    const formattedMem =
        totalMemoryMiB > 0 ? `${Math.round(totalMemoryMiB)} MiB` : null;
    const memoryPercent = nodeMetrics?.memoryPercent ?? null;

    return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {/* 1. Active Engines */}
            <KpiTile
                label="Backing Engines"
                aside={<StatusPill tone="ok">Healthy</StatusPill>}
                value={activeEnginesCount}
                detail={`of ${totalEnginesCount} catalog engines`}
                percent={activePercentage}
                fillClassName="bg-success"
            >
                <div className="flex flex-wrap items-center gap-1.5">
                    {activeOptions.map((opt) => (
                        <span
                            key={opt.driver}
                            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-foreground"
                            title={opt.label}
                        >
                            {brandIcon(opt.driver) ?? (
                                <Server className="size-3 text-muted-foreground" />
                            )}
                        </span>
                    ))}
                </div>
            </KpiTile>

            {/* 2. Connected Tenants */}
            <KpiTile
                label="Connected Tenants"
                icon={<Layers className="size-4 text-muted-foreground" />}
                value={allTenants.length}
                detail={[
                    `${toolTenants.length} tools`,
                    `${projectTenants.length} apps`,
                    ...(customTenants.length > 0
                        ? [`${customTenants.length} custom`]
                        : []),
                ].join(' · ')}
            />

            {/* 3. Allocated Slices */}
            <KpiTile
                label="Resource Slices"
                icon={<Database className="size-4 text-muted-foreground" />}
                value={totalSlices}
                detail={`${dbCount} DBs · ${redisCount} Valkey · ${s3Count} S3`}
            />

            {/* 4. Live Footprint */}
            <KpiTile
                label="Live Footprint"
                icon={<Activity className="size-4 text-muted-foreground" />}
                value={
                    <>
                        {formattedMem ?? nodeMetrics?.memoryUsage ?? '—'}
                        {formattedCpu && (
                            <span className="text-sm font-normal text-muted-foreground">
                                {' '}
                                / {formattedCpu}
                            </span>
                        )}
                    </>
                }
                detail={
                    hasMetrics
                        ? `Across ${components.length} Commons workloads`
                        : memoryPercent !== null
                          ? `${memoryPercent}% RAM load on cluster`
                          : 'Pod metrics streaming live'
                }
                percent={memoryPercent}
            />
        </div>
    );
}
