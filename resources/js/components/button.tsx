import type { ButtonHTMLAttributes } from 'react';
import type { VariantProps } from 'class-variance-authority';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type CloudButtonVariant = NonNullable<
    VariantProps<typeof buttonVariants>['variant']
>;
type CloudButtonSize = NonNullable<VariantProps<typeof buttonVariants>['size']>;

export type ButtonVariant =
    | 'primary'
    | 'secondary'
    | 'ghost'
    | 'danger'
    | 'dangerFill'
    | 'dark'
    | 'tools';

export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

/** Desktop's variant names, mapped onto Cloud's `buttonVariants`. */
const variants: Record<
    ButtonVariant,
    { variant: CloudButtonVariant; className?: string }
> = {
    primary: { variant: 'default' },
    secondary: { variant: 'outline' },
    ghost: { variant: 'ghost' },
    danger: { variant: 'destructive' },
    dangerFill: { variant: 'destructive' },
    tools: { variant: 'default' },
    dark: {
        variant: 'default',
        className: 'bg-term text-term-bright hover:bg-term/85',
    },
};

const sizes: Record<ButtonSize, { size: CloudButtonSize; className?: string }> =
    {
        xs: { size: 'sm', className: 'h-6 px-2 text-xs' },
        sm: { size: 'sm' },
        md: { size: 'default' },
        lg: { size: 'lg' },
    };

/** Shared by <Button> and Inertia <Link> so both look identical. */
export function buttonClass(
    variant: ButtonVariant = 'primary',
    size: ButtonSize = 'md',
    className?: string,
): string {
    const variantStyle = variants[variant];
    const sizeStyle = sizes[size];

    return cn(
        buttonVariants({ variant: variantStyle.variant, size: sizeStyle.size }),
        sizeStyle.className,
        variantStyle.className,
        className,
    );
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
};

export default function Button({
    variant = 'primary',
    size = 'md',
    className,
    type = 'button',
    ...props
}: Props) {
    return (
        <button
            type={type}
            className={buttonClass(variant, size, className)}
            {...props}
        />
    );
}
