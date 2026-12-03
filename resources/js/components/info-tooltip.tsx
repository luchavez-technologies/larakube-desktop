import { Info } from 'lucide-react';
import type { ReactNode } from 'react';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type Props = {
    children: ReactNode;
    className?: string;
    /** What's hovered/focused to reveal the panel. Defaults to a small "i" icon — pass a bigger element (a badge, an icon) to make that itself the trigger, instead of adding a separate "i" next to it. */
    trigger?: ReactNode;
    /** Which edge of the trigger the panel hangs from when `side` is 'top' or 'bottom' — pick 'right' when the trigger sits near a right-hand edge (a drawer, a narrow column) so the panel only grows leftward. Ignored when `side` is 'left' or 'right', since those already pick a horizontal direction. */
    align?: 'center' | 'right';
    /** Which side of the trigger the panel opens toward. Pick 'bottom' when the trigger sits near the top of its scroll area (a page heading, a list's first row). Pick 'right' or 'left' when the trigger sits in a column too narrow for the panel's own width (a sidebar), so it opens into the wider area beside the column instead of clipping within it. */
    side?: 'top' | 'bottom' | 'right' | 'left';
    /** Set true when `trigger` is itself an interactive control (such as a `<Button>`), so the tooltip wrapper does not add `role="button"` or intercept clicks. */
    interactive?: boolean;
};

/**
 * A small "?" info affordance for explaining a badge or label inline, without
 * needing a real nested <button> (so it's safe inside already-clickable rows).
 * Built on the Cloud tooltip primitive, so the panel renders in a portal and is
 * never clipped by a narrow or `overflow` ancestor.
 */
export default function InfoTooltip({
    children,
    trigger,
    className,
    align = 'center',
    side = 'top',
    interactive = false,
}: Props) {
    return (
        <TooltipProvider>
            <span
                className={cn('relative inline-flex', className)}
                onClick={
                    interactive ? undefined : (event) => event.stopPropagation()
                }
            >
                <Tooltip>
                    <TooltipTrigger asChild>
                        <span
                            tabIndex={interactive ? undefined : 0}
                            role={interactive ? undefined : 'button'}
                            aria-label={
                                interactive ? undefined : 'More information'
                            }
                            className={cn(
                                'inline-flex items-center outline-none',
                                interactive ? undefined : 'cursor-help',
                                trigger || interactive
                                    ? undefined
                                    : 'size-3.5 justify-center rounded-full text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {trigger ?? <Info className="size-3.5" />}
                        </span>
                    </TooltipTrigger>
                    <TooltipContent
                        side={side}
                        align={align === 'right' ? 'end' : 'center'}
                        className="w-52 leading-relaxed whitespace-normal"
                    >
                        {children}
                    </TooltipContent>
                </Tooltip>
            </span>
        </TooltipProvider>
    );
}
