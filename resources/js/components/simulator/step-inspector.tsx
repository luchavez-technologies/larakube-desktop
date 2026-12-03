import {
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Code2,
    Database,
    Zap,
} from 'lucide-react';
import Button from '@/components/button';
import { cn } from '@/lib/utils';
import type { SimulatorHop } from './types';

export default function StepInspector({
    hop,
    stepIndex,
    totalSteps,
    onNext,
    onPrev,
    hasNext,
    hasPrev,
    isFailed,
}: {
    hop: SimulatorHop;
    stepIndex: number;
    totalSteps: number;
    onNext: () => void;
    onPrev: () => void;
    hasNext: boolean;
    hasPrev: boolean;
    isFailed?: boolean;
}) {
    return (
        <div className="flex h-full flex-col bg-card select-text">
            {/* Top Header Bar */}
            <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
                <div className="flex items-center gap-2">
                    <span
                        className={cn(
                            'rounded-md px-2 py-0.5 font-mono text-xs font-bold text-white shadow-2xs',
                            isFailed ? 'bg-rose-600' : 'bg-primary',
                        )}
                    >
                        Hop {stepIndex + 1}/{totalSteps}
                    </span>
                    <span className="text-xs font-medium text-muted-foreground">
                        {hop.layer}
                    </span>
                </div>

                <div className="flex items-center gap-1">
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={onPrev}
                        disabled={!hasPrev}
                        title="Previous step"
                    >
                        <ChevronLeft className="size-3.5" />
                        <span>Prev</span>
                    </Button>
                    <Button
                        variant="primary"
                        size="sm"
                        onClick={onNext}
                        disabled={!hasNext}
                        title="Next step"
                    >
                        <span>Next</span>
                        <ChevronRight className="size-3.5" />
                    </Button>
                </div>
            </div>

            {/* Scrollable Content Body */}
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {/* Title & Role */}
                <div>
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-bold text-foreground">
                            {hop.title}
                        </h3>
                        <span
                            className={cn(
                                'rounded px-2 py-0.5 font-mono text-xs font-medium',
                                isFailed
                                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                    : 'bg-muted text-muted-foreground',
                            )}
                        >
                            {hop.badge}
                        </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        {hop.subtitle}
                    </p>
                </div>

                {/* Plain-English Summary */}
                <div className="rounded-xl border border-border bg-muted/60 p-3">
                    <p className="text-xs leading-relaxed font-medium text-foreground">
                        {hop.summary}
                    </p>
                </div>

                {/* Mechanics List */}
                <div className="space-y-1.5">
                    <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                        <Zap className="size-3 text-primary" /> Mechanics
                    </span>
                    <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/30 p-2.5">
                        {hop.mechanics.map((item, idx) => (
                            <div
                                key={idx}
                                className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"
                            >
                                <span className="font-bold text-primary">
                                    •
                                </span>
                                <span>{item}</span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Technical Parameters Grid */}
                <div className="grid grid-cols-3 gap-2">
                    <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-muted/40 p-2.5 text-center">
                        <span className="text-xs font-medium text-muted-foreground">
                            Protocol
                        </span>
                        <div className="mt-1 font-mono text-xs font-medium text-foreground">
                            {hop.technicalDetails.protocol}
                        </div>
                    </div>
                    <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-muted/40 p-2.5 text-center">
                        <span className="text-xs font-medium text-muted-foreground">
                            Port
                        </span>
                        <div className="mt-1 font-mono text-xs font-medium text-foreground">
                            {hop.technicalDetails.port}
                        </div>
                    </div>
                    <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-muted/40 p-2.5 text-center">
                        <span className="text-xs font-medium text-muted-foreground">
                            Latency
                        </span>
                        <div className="mt-1 text-xs font-medium text-foreground">
                            {hop.technicalDetails.latencyMs} ms
                        </div>
                    </div>
                </div>

                {/* Expandable Details for Headers and Query */}
                {(hop.technicalDetails.headers ||
                    hop.technicalDetails.query ||
                    hop.technicalDetails.payload) && (
                    <details className="group rounded-xl border border-border bg-muted/30 p-2.5 text-xs transition">
                        <summary className="flex cursor-pointer items-center justify-between font-medium text-muted-foreground hover:text-foreground">
                            <span className="flex items-center gap-1.5 text-xs font-medium">
                                <Code2 className="size-3 text-primary" />
                                <span>Payload & Headers</span>
                            </span>
                            <ChevronDown className="size-3.5 transition-transform duration-200 group-open:rotate-180" />
                        </summary>

                        <div className="mt-2.5 space-y-2.5 border-t border-border/60 pt-2">
                            {hop.technicalDetails.query && (
                                <div>
                                    <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                                        <Database className="size-3 text-primary" />{' '}
                                        SQL Query
                                    </span>
                                    <pre className="mt-1 overflow-x-auto rounded-lg border border-border bg-term p-2 font-mono text-xs text-term-text">
                                        <code>
                                            {hop.technicalDetails.query}
                                        </code>
                                    </pre>
                                </div>
                            )}

                            {hop.technicalDetails.payload && (
                                <div>
                                    <span className="text-xs font-medium text-muted-foreground">
                                        Payload Output
                                    </span>
                                    <div className="mt-1 rounded-lg border border-border bg-term p-2 font-mono text-xs text-term-bright">
                                        {hop.technicalDetails.payload}
                                    </div>
                                </div>
                            )}

                            {hop.technicalDetails.headers && (
                                <div>
                                    <span className="text-xs font-medium text-muted-foreground">
                                        HTTP Headers
                                    </span>
                                    <div className="mt-1 max-h-28 overflow-y-auto rounded-lg border border-border bg-term p-2 font-mono text-xs">
                                        {Object.entries(
                                            hop.technicalDetails.headers,
                                        ).map(([key, val]) => (
                                            <div key={key} className="truncate">
                                                <span className="text-term-dim">
                                                    {key}:{' '}
                                                </span>
                                                <span className="text-term-bright">
                                                    {val}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </details>
                )}
            </div>
        </div>
    );
}
