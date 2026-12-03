import { Check, ChevronDown, Search } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type SelectMenuOption = {
    value: string;
    label: ReactNode;
    description?: ReactNode;
    badge?: ReactNode;
    icon?: ReactNode;
    disabled?: boolean;
    /** Options sharing a group render under one heading — pre-sort so same-group rows are adjacent. */
    group?: string;
};

type Accent = 'brand' | 'servers' | 'tools' | 'setup';

/** Cloud's input focus ring; `accent` is kept for callers but no longer changes the colour. */
const triggerFocus = {
    open: 'border-ring ring-[3px] ring-ring/50',
    hover: 'hover:border-ring/60',
};

type Props = {
    value: string;
    options: SelectMenuOption[];
    onChange: (value: string) => void;
    placeholder?: string;
    /** Small uppercase heading inside the panel, e.g. "CLUSTER DOMAINS & ZONES". */
    panelLabel?: string;
    /** Extra row(s) rendered after the options, below a divider — e.g. "+ Enter custom domain…". */
    footer?: ReactNode;
    accent?: Accent;
    /** Mirrors the selection into a hidden input, so this still participates in an Inertia <Form> POST by name. */
    name?: string;
    disabled?: boolean;
    className?: string;
    triggerClassName?: string;
    panelClassName?: string;
    align?: 'left' | 'right';
    'aria-label'?: string;
    /** Whether the closed trigger repeats the selected option's badge; the list always shows it. */
    triggerBadge?: boolean;
    /** Replaces the trigger's own label and chevron, e.g. a compact icon tile. */
    trigger?: ReactNode;
    /** Where the panel opens: below the trigger (default) or beside it, to the right. */
    side?: 'bottom' | 'right';
    /** Shows a filter box at the top of the panel — turn on once a list is long enough that scanning it beats scrolling it. */
    searchable?: boolean;
};

/**
 * A custom dropdown matching the app's own visual language (rounded rows,
 * checkmark for the selected one, optional badges) instead of the browser's
 * native <select> styling. Generalizes the bespoke domain-picker pattern
 * first built for the Quick Launch wizard.
 */
export default function SelectMenu({
    value,
    options,
    onChange,
    placeholder = 'Select…',
    panelLabel,
    footer,
    name,
    disabled = false,
    className,
    triggerClassName,
    panelClassName,
    align = 'left',
    searchable = false,
    triggerBadge = true,
    trigger,
    side = 'bottom',
    ...rest
}: Props) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const ref = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!open) {
            setQuery('');
            return;
        }

        if (searchable) {
            searchRef.current?.focus();
        }

        function onPointerDown(event: MouseEvent) {
            if (ref.current && !ref.current.contains(event.target as Node)) {
                setOpen(false);
            }
        }
        function onKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setOpen(false);
            }
        }

        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open, searchable]);

    const selected = options.find((option) => option.value === value);
    let lastGroup: string | undefined;

    const needle = query.trim().toLowerCase();
    const visibleOptions =
        searchable && needle !== ''
            ? options.filter((option) => {
                  const haystack =
                      `${option.value} ${typeof option.label === 'string' ? option.label : ''}`.toLowerCase();

                  return haystack.includes(needle);
              })
            : options;

    return (
        <div ref={ref} className={cn('relative', className)}>
            {name && <input type="hidden" name={name} value={value} />}

            <button
                type="button"
                disabled={disabled}
                onClick={(event) => {
                    event.stopPropagation();
                    setOpen((prev) => !prev);
                }}
                aria-label={rest['aria-label']}
                aria-expanded={open}
                aria-haspopup="listbox"
                className={cn(
                    'flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-left text-sm shadow-xs transition-[color,box-shadow] outline-none disabled:cursor-not-allowed disabled:opacity-50',
                    open ? triggerFocus.open : triggerFocus.hover,
                    triggerClassName,
                )}
            >
                {trigger ?? (
                    <>
                        <span className="flex min-w-0 items-center gap-1.5 truncate">
                            {selected ? (
                                <>
                                    {selected.icon}
                                    <span className="truncate">
                                        {selected.label}
                                    </span>
                                    {triggerBadge && selected.badge}
                                </>
                            ) : (
                                <span className="text-muted-foreground">
                                    {placeholder}
                                </span>
                            )}
                        </span>
                        <ChevronDown
                            className={cn(
                                'size-3.5 shrink-0 text-muted-foreground transition-transform duration-200',
                                open && 'rotate-180',
                            )}
                        />
                    </>
                )}
            </button>

            {open && (
                <div
                    onClick={(event) => event.stopPropagation()}
                    className={cn(
                        'absolute z-50 max-h-80 min-w-max overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
                        side === 'right'
                            ? 'top-0 left-full ml-2 w-64'
                            : cn(
                                  'top-full mt-1.5 w-full',
                                  align === 'right' ? 'right-0' : 'left-0',
                              ),
                        panelClassName,
                    )}
                >
                    {searchable && (
                        <div className="sticky top-0 z-10 mb-1 flex h-8 items-center gap-1.5 rounded-md border border-input bg-transparent px-2">
                            <Search className="size-3.5 shrink-0 text-muted-foreground" />
                            <input
                                ref={searchRef}
                                type="text"
                                value={query}
                                onChange={(event) =>
                                    setQuery(event.target.value)
                                }
                                onClick={(event) => event.stopPropagation()}
                                placeholder="Filter…"
                                className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                            />
                        </div>
                    )}

                    {panelLabel && (
                        <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                            {panelLabel}
                        </div>
                    )}

                    {searchable && visibleOptions.length === 0 && (
                        <p className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                            No matches for "{query}".
                        </p>
                    )}

                    <div className="flex flex-col gap-0.5">
                        {visibleOptions.map((option) => {
                            const showGroupHeader =
                                option.group !== undefined &&
                                option.group !== lastGroup;
                            lastGroup = option.group;
                            const isSelected = option.value === value;

                            return (
                                <div key={option.value}>
                                    {showGroupHeader && (
                                        <div className="mt-1 px-2 py-1 text-xs font-medium text-muted-foreground first:mt-0">
                                            {option.group}
                                        </div>
                                    )}
                                    <button
                                        type="button"
                                        disabled={option.disabled}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            if (option.disabled) {
                                                return;
                                            }
                                            onChange(option.value);
                                            setOpen(false);
                                        }}
                                        className={cn(
                                            'flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50',
                                            isSelected
                                                ? 'bg-accent font-medium text-accent-foreground'
                                                : 'text-foreground hover:bg-accent hover:text-accent-foreground',
                                        )}
                                    >
                                        <div className="flex min-w-0 items-center gap-2.5">
                                            {option.icon}
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="truncate">
                                                        {option.label}
                                                    </span>
                                                    {option.badge}
                                                </div>
                                                {option.description && (
                                                    <div className="mt-0.5 truncate font-mono text-xs font-normal text-muted-foreground">
                                                        {option.description}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        {isSelected && (
                                            <Check className="size-3.5 shrink-0 text-primary" />
                                        )}
                                    </button>
                                </div>
                            );
                        })}
                    </div>

                    {footer && (
                        <>
                            <div className="my-1 border-t border-border/60" />
                            {footer}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
