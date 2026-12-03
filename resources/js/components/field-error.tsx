import { cn } from '@/lib/utils';

export function fieldInputClass(
    isInvalid: boolean | undefined,
    baseClass: string,
): string {
    return cn(
        baseClass,
        isInvalid &&
            'border-destructive focus:border-destructive focus:ring-destructive',
    );
}

export default function FieldError({ message }: { message?: string | null }) {
    if (!message) {
        return null;
    }

    return (
        <p role="alert" className="mt-1 text-xs font-medium text-destructive">
            {message}
        </p>
    );
}
