import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import {
    Laptop,
    Shield,
    Network,
    Layers,
    Cpu,
    Database,
    AlertTriangle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { SimulatorHop } from '../types';

export type InfrastructureNodeData = {
    hop: SimulatorHop;
    isActive: boolean;
    isVisited: boolean;
    isFailed?: boolean;
    onClick?: () => void;
};

const ICON_MAP = {
    Laptop,
    Shield,
    Network,
    Layers,
    Cpu,
    Database,
    AlertTriangle,
};

function InfrastructureNodeComponent({
    data,
}: NodeProps & { data: InfrastructureNodeData }) {
    const { hop, isActive, isVisited, isFailed } = data;
    const IconComponent = ICON_MAP[hop.icon as keyof typeof ICON_MAP] ?? Layers;

    return (
        <div
            onClick={data.onClick}
            className={cn(
                'group relative flex max-w-[210px] min-w-[190px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 shadow-md backdrop-blur-md transition-all duration-300',
                isActive
                    ? 'z-10 scale-105 border-primary bg-card shadow-xl ring-2 ring-primary/40'
                    : isFailed
                      ? 'border-rose-500/80 bg-rose-500/10 ring-1 ring-rose-500/30'
                      : isVisited
                        ? 'border-success/40 bg-card/90 hover:border-primary/50'
                        : 'border-border bg-card/80 hover:border-muted-foreground/40',
            )}
        >
            {/* Input Port */}
            <Handle
                type="target"
                position={Position.Left}
                className={cn(
                    '!size-2 !border-2 !border-card transition-colors',
                    isActive
                        ? '!bg-primary'
                        : isVisited
                          ? '!bg-success'
                          : '!bg-border',
                )}
            />

            {/* Icon Avatar with Active Ping */}
            <div className="relative flex shrink-0 items-center justify-center">
                {isActive && (
                    <span className="absolute inline-flex size-full animate-ping rounded-xl bg-primary opacity-60" />
                )}
                <div
                    className={cn(
                        'flex size-9 items-center justify-center rounded-xl transition-colors',
                        isActive
                            ? 'bg-primary text-primary-foreground shadow-xs'
                            : isFailed
                              ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400'
                              : isVisited
                                ? 'bg-success/15 text-success'
                                : 'bg-muted text-muted-foreground group-hover:text-foreground',
                    )}
                >
                    <IconComponent className="size-4.5" />
                </div>
            </div>

            {/* Text Information */}
            <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-medium text-muted-foreground">
                        {hop.layer}
                    </span>
                    <span
                        className={cn(
                            'py-0.2 rounded px-1.5 font-mono text-xs leading-tight font-medium',
                            isFailed
                                ? 'bg-rose-500/15 font-semibold text-rose-600 dark:text-rose-400'
                                : isActive
                                  ? 'bg-primary/15 font-semibold text-primary'
                                  : isVisited
                                    ? 'bg-success/15 text-success'
                                    : 'bg-muted/50 text-muted-foreground',
                        )}
                    >
                        {hop.badge}
                    </span>
                </div>

                <div className="mt-0.5 truncate text-xs font-semibold text-foreground group-hover:text-primary">
                    {hop.title}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                    {hop.subtitle}
                </div>
            </div>

            {/* Output Port */}
            <Handle
                type="source"
                position={Position.Right}
                className={cn(
                    '!size-2 !border-2 !border-card transition-colors',
                    isActive
                        ? '!bg-primary'
                        : isVisited
                          ? '!bg-success'
                          : '!bg-border',
                )}
            />
        </div>
    );
}

export const InfrastructureNode = memo(InfrastructureNodeComponent);
