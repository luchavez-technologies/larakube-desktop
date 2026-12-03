import type { ReactNode } from 'react';
import Card from '@/components/card';
import { cn } from '@/lib/utils';
import type { BackingService, BackingServices } from '@/types/larakube';

const MODE_LABEL: Record<BackingService['mode'], string> = {
    commons: 'Plex Commons',
    managed: 'Cloud managed',
    pod: 'Own pod',
    file: 'Local file',
    none: 'Not used',
};

/**
 * Where a project's or a tool's database, cache and storage run, and how it
 * reaches them. `footer` holds what only that page can do: reveal secrets and
 * join or leave the Commons for a project, a note for a tool.
 */
export default function BackingServicesCard({
    label,
    services,
    hasCommons,
    pendingCommons = false,
    footer,
}: {
    label: string;
    /** undefined while loading, null when it could not be read. */
    services?: BackingServices | null;
    hasCommons: boolean;
    pendingCommons?: boolean;
    footer?: ReactNode;
}) {
    const hasConnectedCommons = services
        ? services.services.some(
              (service) => service.mode === 'commons' && !service.pending,
          )
        : hasCommons;
    const hasPendingCommons = services
        ? services.services.some(
              (service) =>
                  service.mode === 'commons' && Boolean(service.pending),
          )
        : pendingCommons;

    return (
        <Card
            label={label}
            action={
                hasConnectedCommons && hasPendingCommons ? (
                    <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs font-medium text-primary ring-1 ring-primary/20">
                        🟣 Plex Commons · Partial
                    </span>
                ) : hasConnectedCommons ? (
                    <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs font-medium text-primary ring-1 ring-primary/20">
                        🟣 Plex Commons Active
                    </span>
                ) : hasPendingCommons ? (
                    <span className="inline-flex items-center gap-1 rounded bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning ring-1 ring-warning/25">
                        🟣 Plex Commons · Pending
                    </span>
                ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-border/60 px-2 py-0.5 text-xs text-muted-foreground">
                        Standalone Services
                    </span>
                )
            }
        >
            <div className="space-y-4">
                {services === undefined ? (
                    <div className="h-32 animate-pulse rounded-xl bg-muted/50" />
                ) : services === null ? (
                    <p className="text-xs text-warning">
                        This LaraKube CLI can&apos;t describe the services yet.
                        Update it from Setup.
                    </p>
                ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {services.services.map((service) => (
                            <div
                                key={service.kind}
                                className="rounded-xl border border-border bg-muted/60 p-3"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <span className="text-xs font-medium text-muted-foreground">
                                            {service.label}
                                        </span>
                                        <div className="mt-1 text-xs font-semibold text-foreground">
                                            {service.name ?? 'None'}
                                        </div>
                                    </div>
                                    <span
                                        className={cn(
                                            'shrink-0 rounded px-2 py-0.5 font-mono text-xs ring-1 ring-inset',
                                            service.mode === 'commons'
                                                ? service.pending
                                                    ? 'bg-warning/10 text-warning ring-warning/25'
                                                    : 'bg-muted text-primary ring-primary/20'
                                                : 'bg-muted/50 text-muted-foreground ring-border',
                                        )}
                                    >
                                        {service.mode === 'commons' &&
                                        service.pending
                                            ? 'Plex Commons · Pending'
                                            : MODE_LABEL[service.mode]}
                                    </span>
                                </div>
                                {service.mode === 'commons' &&
                                    service.pending && (
                                        <p className="mt-1.5 text-xs text-muted-foreground">
                                            Will join Plex Commons on next
                                            deploy or CI configure.
                                        </p>
                                    )}
                                {!(
                                    service.mode === 'commons' &&
                                    service.pending
                                ) &&
                                    service.details.length > 0 && (
                                        <dl className="mt-3 space-y-1 text-xs">
                                            {service.details.map((row) => (
                                                <div
                                                    key={row.label}
                                                    className="flex justify-between gap-3"
                                                >
                                                    <dt className="shrink-0 text-muted-foreground">
                                                        {row.label}
                                                    </dt>
                                                    <dd className="min-w-0 truncate font-mono text-foreground">
                                                        {row.value ??
                                                            '••••••••'}
                                                    </dd>
                                                </div>
                                            ))}
                                        </dl>
                                    )}
                            </div>
                        ))}
                    </div>
                )}
                {footer}
            </div>
        </Card>
    );
}
