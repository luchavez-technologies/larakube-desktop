import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** Colour carries status only: a soft tint for each state, neutral for muted. */
const tones = {
    ok: 'bg-success-soft text-success',
    warn: 'bg-warning-soft text-warning',
    bad: 'bg-destructive/10 text-destructive',
    busy: 'bg-info-soft text-info',
    muted: 'bg-muted text-muted-foreground',
} as const;

export type Tone = keyof typeof tones;

export default function StatusPill({
    tone,
    children,
    className,
    title,
}: {
    tone: Tone;
    children: ReactNode;
    className?: string;
    title?: string;
}) {
    const dot = tone === 'ok' || tone === 'bad' || tone === 'busy';

    return (
        <Badge
            title={title}
            className={cn(
                'gap-1.5 rounded-full border-transparent px-2.5 py-0.5 font-medium',
                tones[tone],
                className,
            )}
        >
            {dot && (
                <span
                    className={cn(
                        'size-1.5 rounded-full bg-current',
                        tone === 'busy' && 'animate-pulse',
                    )}
                />
            )}
            {children}
        </Badge>
    );
}
