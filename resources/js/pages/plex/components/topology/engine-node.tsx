import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import { Users } from 'lucide-react';
import ToolLogo from '@/components/tool-logo';
import { cn } from '@/lib/utils';
import type { TopologyEngineNodeData } from './types';

function EngineNodeComponent({
    data,
}: NodeProps & { data: TopologyEngineNodeData }) {
    const {
        driver,
        label,
        categoryLabel,
        port,
        ready,
        tenantsCount,
        isSelected,
    } = data;

    const normalizedDriver = driver.toLowerCase();
    const compMetrics =
        data.podMetrics?.components?.[normalizedDriver] ||
        data.podMetrics?.components?.[normalizedDriver.replace('fs', '')] ||
        (normalizedDriver.includes('chrome') ||
        normalizedDriver.includes('headless')
            ? data.podMetrics?.components?.['headless-shell'] ||
              data.podMetrics?.components?.['chrome']
            : null);

    return (
        <div
            onClick={data.onClick}
            className={cn(
                'group relative flex w-[240px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 shadow-md backdrop-blur-md transition-all duration-200 select-none',
                isSelected
                    ? 'z-20 scale-102 border-primary bg-card shadow-xl ring-2 ring-primary/50'
                    : 'border-border bg-card/95 hover:border-primary/40 hover:shadow-lg',
            )}
        >
            {/* Input Handle for Conduits */}
            <Handle
                type="target"
                position={Position.Left}
                className={cn(
                    '!size-2.5 !border-2 !border-card transition-colors',
                    isSelected
                        ? '!bg-primary'
                        : '!bg-border group-hover:!bg-primary/60',
                )}
            />

            {/* Engine Brand Logo */}
            <ToolLogo slug={driver} size="md" className="shrink-0 shadow-2xs" />

            {/* Details */}
            <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-bold text-foreground">
                        {label}
                    </span>
                    <span
                        className={cn(
                            'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-xs font-medium',
                            ready
                                ? 'bg-success/10 text-success'
                                : 'bg-muted/50 text-muted-foreground',
                        )}
                    >
                        <span
                            className={cn(
                                'size-1.5 rounded-full',
                                ready
                                    ? 'animate-pulse bg-success'
                                    : 'bg-muted-foreground',
                            )}
                        />
                        {ready ? 'Ready' : 'Standby'}
                    </span>
                </div>

                <div className="mt-0.5 flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                        {categoryLabel}
                    </span>
                    {port && (
                        <span className="py-0.2 rounded bg-muted/50 px-1 font-mono text-xs text-muted-foreground">
                            :{port}
                        </span>
                    )}
                </div>

                {/* Tenants Connected Counter & Resource Metrics */}
                <div className="mt-2 flex items-center justify-between text-xs font-medium text-muted-foreground">
                    <div className="flex items-center gap-1">
                        <Users className="size-3 text-muted-foreground" />
                        <span>
                            {tenantsCount === 1
                                ? '1 consumer'
                                : `${tenantsCount} consumers`}
                        </span>
                    </div>

                    {compMetrics && (
                        <span
                            className="font-mono text-xs text-muted-foreground"
                            title={`Pod CPU: ${compMetrics.cpu}, Memory: ${compMetrics.memory}`}
                        >
                            {compMetrics.cpu} · {compMetrics.memory}
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}

export const EngineNode = memo(EngineNodeComponent);
