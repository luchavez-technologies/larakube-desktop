import type { ReactNode } from 'react';
import { Card as UiCard, CardContent, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const tones = {
    default: '',
    danger: 'border-destructive/30',
    error: 'border-destructive/30 bg-destructive/10',
    warn: 'border-warning-border bg-warning-soft',
} as const;

const labelTones = {
    default: 'text-foreground',
    danger: 'text-destructive',
    error: 'text-destructive',
    warn: 'text-warning',
} as const;

export default function Card({
    label,
    action,
    tone = 'default',
    className,
    children,
}: {
    label?: ReactNode;
    action?: ReactNode;
    tone?: keyof typeof tones;
    className?: string;
    children: ReactNode;
}) {
    return (
        <UiCard className={cn('gap-4 py-4', tones[tone], className)}>
            {(label || action) && (
                <CardHeader className="flex-row items-center justify-between gap-3 px-5">
                    {label ? (
                        <h2
                            className={cn(
                                'text-base leading-none font-semibold',
                                labelTones[tone],
                            )}
                        >
                            {label}
                        </h2>
                    ) : (
                        <div />
                    )}
                    {action}
                </CardHeader>
            )}
            <CardContent className="px-5">{children}</CardContent>
        </UiCard>
    );
}
