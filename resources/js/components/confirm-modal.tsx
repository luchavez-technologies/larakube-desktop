import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import Button from '@/components/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export type ConfirmModalTone = 'brand' | 'warn' | 'danger';

export type ConfirmModalProps = {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title: string;
    description: ReactNode;
    notice?: ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    tone?: ConfirmModalTone;
    icon?: ReactNode;
    confirmIcon?: ReactNode;
    processing?: boolean;
};

const toneStyles: Record<
    ConfirmModalTone,
    { badge: string; defaultIcon: ReactNode; confirmClassName?: string }
> = {
    brand: {
        badge: 'bg-primary/10 text-primary',
        defaultIcon: <Info className="size-5" />,
    },
    warn: {
        badge: 'bg-warning-soft text-warning',
        defaultIcon: <AlertTriangle className="size-5" />,
        confirmClassName: 'bg-warning text-white hover:bg-warning/90',
    },
    danger: {
        badge: 'bg-destructive/10 text-destructive',
        defaultIcon: <AlertTriangle className="size-5" />,
    },
};

export default function ConfirmModal({
    isOpen,
    onClose,
    onConfirm,
    title,
    description,
    notice,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    tone = 'brand',
    icon,
    confirmIcon,
    processing = false,
}: ConfirmModalProps) {
    const styles = toneStyles[tone];

    return (
        <Dialog
            open={isOpen}
            onOpenChange={(open) => {
                if (!open && !processing) {
                    onClose();
                }
            }}
        >
            <DialogContent className="max-w-md">
                <DialogHeader className="flex-row items-start gap-3.5 text-left">
                    <div
                        className={cn(
                            'flex size-10 shrink-0 items-center justify-center rounded-xl',
                            styles.badge,
                        )}
                    >
                        {icon ?? styles.defaultIcon}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                        <DialogTitle className="text-base font-semibold">
                            {title}
                        </DialogTitle>
                        <DialogDescription asChild>
                            <div className="text-sm leading-relaxed text-muted-foreground">
                                {description}
                            </div>
                        </DialogDescription>
                        {notice && (
                            <div className="rounded-md border border-warning-border bg-warning-soft p-2.5 text-sm leading-relaxed text-foreground">
                                {notice}
                            </div>
                        )}
                    </div>
                </DialogHeader>

                <DialogFooter className="gap-2 sm:flex-row sm:justify-end">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={processing}
                        onClick={onClose}
                    >
                        <XCircle className="size-3.5" />
                        <span>{cancelLabel}</span>
                    </Button>
                    <Button
                        type="button"
                        variant={tone === 'danger' ? 'dangerFill' : 'primary'}
                        size="sm"
                        className={styles.confirmClassName}
                        disabled={processing}
                        onClick={onConfirm}
                    >
                        {confirmIcon ?? <CheckCircle2 className="size-3.5" />}
                        <span>{confirmLabel}</span>
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
