import { useState, useRef, useEffect } from 'react';
import {
    Check,
    ChevronsUpDown,
    FolderMinus,
    FolderTree,
    Plus,
    Search,
    X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Project } from '@/types/larakube';

export default function ProjectGroupCombobox({
    project,
    existingGroups = [],
    onAssign,
    variant = 'table',
    align = 'left',
    className,
}: {
    project: Project;
    existingGroups?: string[];
    onAssign: (projectId: number, group: string | null) => void;
    variant?: 'table' | 'icon';
    align?: 'left' | 'right';
    className?: string;
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [query, setQuery] = useState('');
    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // Auto-focus input when opened
    useEffect(() => {
        if (isOpen) {
            setQuery('');
            setTimeout(() => inputRef.current?.focus(), 50);
        }
    }, [isOpen]);

    // Click outside listener
    useEffect(() => {
        if (!isOpen) return;

        function handleClickOutside(event: MouseEvent) {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target as Node)
            ) {
                setIsOpen(false);
            }
        }

        document.addEventListener('mousedown', handleClickOutside);
        return () =>
            document.removeEventListener('mousedown', handleClickOutside);
    }, [isOpen]);

    // Close on Escape
    useEffect(() => {
        if (!isOpen) return;

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setIsOpen(false);
            }
        }

        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isOpen]);

    const handleSelect = (groupName: string | null) => {
        onAssign(project.id, groupName);
        setIsOpen(false);
    };

    const trimmedQuery = query.trim();
    const filteredGroups = existingGroups.filter((g) =>
        g.toLowerCase().includes(trimmedQuery.toLowerCase()),
    );

    const hasExactMatch = existingGroups.some(
        (g) => g.toLowerCase() === trimmedQuery.toLowerCase(),
    );

    const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (trimmedQuery) {
                if (filteredGroups.length === 1 && hasExactMatch) {
                    handleSelect(filteredGroups[0]);
                } else {
                    handleSelect(trimmedQuery);
                }
            }
        }
    };

    return (
        <div
            ref={containerRef}
            data-open={isOpen ? 'true' : undefined}
            className={cn('relative inline-flex', isOpen && 'z-50', className)}
        >
            {/* Trigger Button */}
            {variant === 'icon' ? (
                <button
                    type="button"
                    onClick={() => setIsOpen(!isOpen)}
                    className={cn(
                        'rounded-lg p-1.5 transition hover:bg-muted/50 focus:outline-none',
                        project.group
                            ? 'text-primary hover:text-primary'
                            : 'text-muted-foreground hover:text-foreground',
                    )}
                    title={
                        project.group
                            ? `Group: ${project.group} (Click to change)`
                            : 'Assign to project group'
                    }
                    aria-label="Assign to project group"
                >
                    <FolderTree className="size-3.5" />
                </button>
            ) : project.group ? (
                <button
                    type="button"
                    onClick={() => setIsOpen(!isOpen)}
                    className="group inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary ring-1 ring-primary/20 transition hover:bg-primary/15 hover:ring-primary/30 focus:outline-none"
                    title={`Group: ${project.group} (Click to change)`}
                >
                    <FolderTree className="size-3 shrink-0" />
                    <span className="max-w-[120px] truncate">
                        {project.group}
                    </span>
                    <ChevronsUpDown className="size-2.5 opacity-60 transition group-hover:opacity-100" />
                </button>
            ) : (
                <button
                    type="button"
                    onClick={() => setIsOpen(!isOpen)}
                    className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-2 py-0.5 text-xs font-normal text-muted-foreground transition hover:border-primary/40 hover:bg-primary/5 hover:text-primary focus:outline-none"
                    title="Add to project group"
                >
                    <Plus className="size-3 shrink-0" />
                    <span>Add group</span>
                </button>
            )}

            {/* Dropdown Combobox Menu */}
            {isOpen && (
                <div
                    className={cn(
                        'absolute top-full z-50 mt-1.5 w-64 animate-in rounded-xl bg-card p-2 shadow-xl ring-1 ring-border duration-100 zoom-in-95 fade-in',
                        align === 'right' ? 'right-0' : 'left-0',
                    )}
                >
                    {/* Search / Input Field */}
                    <div className="relative mb-2">
                        <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                            ref={inputRef}
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onKeyDown={handleInputKeyDown}
                            placeholder="Search or type group…"
                            className="w-full rounded-lg border border-border bg-muted/50 py-1.5 pr-7 pl-8 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary"
                        />
                        {query && (
                            <button
                                type="button"
                                onClick={() => setQuery('')}
                                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                                <X className="size-3" />
                            </button>
                        )}
                    </div>

                    {/* Groups List */}
                    <div className="max-h-48 space-y-0.5 overflow-y-auto">
                        {/* New Group Creation Option */}
                        {trimmedQuery && !hasExactMatch && (
                            <button
                                type="button"
                                onClick={() => handleSelect(trimmedQuery)}
                                className="flex w-full items-center gap-2 rounded-lg bg-primary/5 px-2.5 py-1.5 text-left text-xs font-medium text-primary transition hover:bg-primary/10"
                            >
                                <Plus className="size-3.5 shrink-0" />
                                <span className="truncate">
                                    Create group "{trimmedQuery}"
                                </span>
                            </button>
                        )}

                        {/* Existing Filtered Groups */}
                        {filteredGroups.map((group) => {
                            const isCurrent = project.group === group;
                            return (
                                <button
                                    key={group}
                                    type="button"
                                    onClick={() => handleSelect(group)}
                                    className={cn(
                                        'flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition',
                                        isCurrent
                                            ? 'bg-primary/10 font-semibold text-primary'
                                            : 'text-foreground hover:bg-muted/50',
                                    )}
                                >
                                    <div className="flex min-w-0 items-center gap-2">
                                        <FolderTree className="size-3.5 shrink-0 text-muted-foreground" />
                                        <span className="truncate">
                                            {group}
                                        </span>
                                    </div>
                                    {isCurrent && (
                                        <Check className="size-3.5 shrink-0 text-primary" />
                                    )}
                                </button>
                            );
                        })}

                        {/* No matches and no query */}
                        {filteredGroups.length === 0 && !trimmedQuery && (
                            <p className="px-2.5 py-2 text-center text-xs text-muted-foreground">
                                No groups yet. Type a name above to create one.
                            </p>
                        )}
                    </div>

                    {/* Remove from Group Option */}
                    {project.group && (
                        <div className="mt-1.5 border-t border-border/60 pt-1.5">
                            <button
                                type="button"
                                onClick={() => handleSelect(null)}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-destructive transition hover:bg-destructive/10"
                            >
                                <FolderMinus className="size-3.5 shrink-0" />
                                <span>Remove from group</span>
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
