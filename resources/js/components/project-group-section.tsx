import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { router } from '@inertiajs/react';
import {
    ArrowUpCircle,
    Check,
    Copy,
    Edit2,
    FolderTree,
    MoreHorizontal,
    Palette,
    Play,
    PowerOff,
    RotateCw,
    Square,
    X,
} from 'lucide-react';
import { buttonClass } from '@/components/button';
import ConfirmModal from '@/components/confirm-modal';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { GROUP_COLORS, groupColorClasses } from '@/lib/group-colors';
import type { Project } from '@/types/larakube';

type GroupAction = 'up' | 'start' | 'stop' | 'down';

export default function ProjectGroupSection({
    group,
    projects,
    color = null,
    onRenameGroup,
    onColorChange,
    onDropProject,
    renderCard,
}: {
    group: string;
    projects: Project[];
    color?: string | null;
    onRenameGroup: (oldName: string, newName: string) => void;
    onColorChange: (group: string, color: string | null) => void;
    onDropProject: (projectId: number, targetGroup: string) => void;
    renderCard: (project: Project) => ReactNode;
}) {
    const [isEditing, setIsEditing] = useState(false);
    const [name, setName] = useState(group);
    const [isDragOver, setIsDragOver] = useState(false);
    const [isPickingColor, setIsPickingColor] = useState(false);
    const [copiedHost, setCopiedHost] = useState<string | null>(null);
    const [pendingAction, setPendingAction] = useState<GroupAction | null>(
        null,
    );
    const [confirmDownOpen, setConfirmDownOpen] = useState(false);
    const classes = groupColorClasses(color);
    const colorPickerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isPickingColor) return;

        function handleClickOutside(event: MouseEvent) {
            if (
                colorPickerRef.current &&
                !colorPickerRef.current.contains(event.target as Node)
            ) {
                setIsPickingColor(false);
            }
        }

        document.addEventListener('mousedown', handleClickOutside);
        return () =>
            document.removeEventListener('mousedown', handleClickOutside);
    }, [isPickingColor]);

    const handleSaveName = () => {
        const trimmed = name.trim();
        if (trimmed && trimmed !== group) {
            onRenameGroup(group, trimmed);
        } else {
            setName(group);
        }
        setIsEditing(false);
    };

    const handleCopyHost = (host: string) => {
        const url = `https://${host}`;
        void navigator.clipboard.writeText(url);
        setCopiedHost(host);
        window.setTimeout(() => setCopiedHost(null), 2000);
    };

    const anyRunning = projects.some((p) => p.localStatus?.state === 'running');

    const executeGroupAction = (action: GroupAction) => {
        setPendingAction(action);
        router.post(
            `/projects/groups/${encodeURIComponent(group)}/${action}`,
            {},
            {
                preserveScroll: true,
                onFinish: () => setPendingAction(null),
            },
        );
    };

    const runGroupAction = (action: GroupAction) => {
        if (action === 'down') {
            setConfirmDownOpen(true);

            return;
        }

        executeGroupAction(action);
    };

    const groupActions: {
        key: GroupAction;
        label: string;
        hint: string;
        icon: typeof Play;
    }[] = [
        {
            key: 'up',
            label: anyRunning ? 'Rebuild all' : 'Bring all up',
            hint: anyRunning
                ? `Rebuild and restart every codebase in ${group} (larakube up)`
                : `Build and start every codebase in ${group} (larakube up)`,
            icon: ArrowUpCircle,
        },
        {
            key: 'start',
            label: 'Start all',
            hint: `Resume every paused codebase in ${group}`,
            icon: Play,
        },
        {
            key: 'stop',
            label: 'Stop all',
            hint: `Pause every codebase in ${group} to save CPU & RAM`,
            icon: Square,
        },
        {
            key: 'down',
            label: 'Take all down',
            hint: `Tear down every codebase in ${group} (data is kept)`,
            icon: PowerOff,
        },
    ];

    // Filter projects with an active or resolved web domain
    const domainsWithProjects = projects.filter((p) => {
        const host =
            p.webHost ||
            p.localStatus?.domain ||
            p.environments?.local?.webHost;
        return Boolean(host);
    });

    return (
        <section
            onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                const rawId = e.dataTransfer.getData('text/plain');
                if (rawId) {
                    onDropProject(Number(rawId), group);
                }
            }}
            className={cn(
                // backdrop-blur creates a stacking context; lift the section while a card menu inside is open.
                'group/section relative mb-10 rounded-xl transition-colors has-[[data-open=true]]:z-40 has-[details[open]]:z-40',
                isDragOver &&
                    'bg-muted/50 outline-2 outline-offset-8 outline-border outline-dashed',
            )}
        >
            {/* Header: Title, Controls, and Partner Domain Chips */}
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex items-center gap-3">
                    <div
                        className={cn(
                            'flex size-8 shrink-0 items-center justify-center rounded-lg ring-1',
                            classes.icon,
                        )}
                    >
                        <FolderTree className="size-4" />
                    </div>

                    {isEditing ? (
                        <div className="flex items-center gap-1.5">
                            <input
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveName();
                                    if (e.key === 'Escape') {
                                        setName(group);
                                        setIsEditing(false);
                                    }
                                }}
                                autoFocus
                                className="h-8 rounded-lg bg-card px-2.5 text-base font-semibold text-foreground ring-1 ring-primary outline-none"
                            />
                            <button
                                type="button"
                                onClick={handleSaveName}
                                className="rounded-md p-1.5 text-muted-foreground hover:bg-card hover:text-foreground"
                                title="Save name"
                            >
                                <Check className="size-4 text-emerald-500" />
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setName(group);
                                    setIsEditing(false);
                                }}
                                className="rounded-md p-1.5 text-muted-foreground hover:bg-card hover:text-foreground"
                                title="Cancel"
                            >
                                <X className="size-4" />
                            </button>
                        </div>
                    ) : (
                        <div
                            ref={colorPickerRef}
                            className="relative flex items-center gap-2"
                        >
                            <h2 className="text-lg font-semibold tracking-[-0.015em] text-foreground">
                                {group}
                            </h2>
                            <button
                                type="button"
                                onClick={() => setIsEditing(true)}
                                className="rounded p-1 text-muted-foreground opacity-0 transition group-hover/section:opacity-100 hover:bg-card hover:text-foreground"
                                title="Rename project group"
                            >
                                <Edit2 className="size-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setIsPickingColor((v) => !v)}
                                className="rounded p-1 text-muted-foreground opacity-0 transition group-hover/section:opacity-100 hover:bg-card hover:text-foreground"
                                title="Set group color"
                            >
                                <Palette className="size-3.5" />
                            </button>
                            {isPickingColor && (
                                <div className="absolute top-full left-0 z-10 mt-1.5 flex items-center gap-1.5 rounded-xl bg-card p-2 shadow-xl ring-1 ring-border">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onColorChange(group, null);
                                            setIsPickingColor(false);
                                        }}
                                        className="flex size-5 shrink-0 items-center justify-center rounded-full border border-dashed border-border text-muted-foreground hover:border-primary/40 hover:text-primary"
                                        title="No color"
                                    >
                                        <X className="size-3" />
                                    </button>
                                    {GROUP_COLORS.map((c) => (
                                        <button
                                            key={c.key}
                                            type="button"
                                            onClick={() => {
                                                onColorChange(group, c.key);
                                                setIsPickingColor(false);
                                            }}
                                            className={cn(
                                                'size-5 shrink-0 rounded-full transition hover:scale-110',
                                                groupColorClasses(c.key).dot,
                                                color === c.key &&
                                                    'ring-offset-surface ring-2 ring-foreground ring-offset-1',
                                            )}
                                            title={c.label}
                                        />
                                    ))}
                                </div>
                            )}
                            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border/50">
                                {projects.length}{' '}
                                {projects.length === 1
                                    ? 'codebase'
                                    : 'codebases'}
                            </span>
                        </div>
                    )}
                </div>

                {/* Beside the title: bring everything up, the rest in a menu */}
                <div className="flex items-center gap-2">
                    {groupActions
                        .filter(({ key }) => key === 'up')
                        .map(({ key, label, hint, icon: Icon }) => (
                            <button
                                key={key}
                                type="button"
                                onClick={() => runGroupAction(key)}
                                disabled={pendingAction !== null}
                                className={buttonClass('secondary', 'sm')}
                                title={hint}
                            >
                                {pendingAction === key ? (
                                    <RotateCw className="size-3.5 animate-spin" />
                                ) : (
                                    <Icon className="size-3.5" />
                                )}
                                <span>{label}</span>
                            </button>
                        ))}

                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                type="button"
                                disabled={pendingAction !== null}
                                className={buttonClass('secondary', 'sm')}
                                aria-label={`More actions for ${group}`}
                            >
                                {pendingAction !== null &&
                                pendingAction !== 'up' ? (
                                    <RotateCw className="size-3.5 animate-spin" />
                                ) : (
                                    <MoreHorizontal className="size-3.5" />
                                )}
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            {groupActions
                                .filter(({ key }) => key !== 'up')
                                .map(({ key, label, hint, icon: Icon }) => (
                                    <Fragment key={key}>
                                        {key === 'down' && (
                                            <DropdownMenuSeparator />
                                        )}
                                        <DropdownMenuItem
                                            variant={
                                                key === 'down'
                                                    ? 'destructive'
                                                    : 'default'
                                            }
                                            onSelect={() => runGroupAction(key)}
                                            title={hint}
                                        >
                                            <Icon className="size-4" />
                                            {label}
                                        </DropdownMenuItem>
                                    </Fragment>
                                ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            {/* Partner Domain Helper Chips */}
            {domainsWithProjects.length > 1 && (
                <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 px-3.5 py-2 ring-1 ring-border/50">
                    <span className="text-xs font-medium text-muted-foreground">
                        Partner URLs:
                    </span>
                    {domainsWithProjects.map((p) => {
                        const host =
                            p.webHost ||
                            p.localStatus?.domain ||
                            p.environments?.local?.webHost;
                        if (!host) return null;
                        const isCopied = copiedHost === host;

                        return (
                            <button
                                key={p.id}
                                type="button"
                                onClick={() => handleCopyHost(host)}
                                className="group/chip inline-flex items-center gap-1.5 rounded-lg bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground ring-1 ring-border/60 transition hover:bg-card hover:text-foreground hover:ring-primary/50"
                                title={`Click to copy https://${host} for .env`}
                            >
                                <span className="font-sans font-medium text-muted-foreground">
                                    {p.name}:
                                </span>
                                <span className="max-w-[180px] truncate">
                                    {host}
                                </span>
                                {isCopied ? (
                                    <Check className="size-3 text-emerald-500" />
                                ) : (
                                    <Copy className="size-3 text-muted-foreground group-hover/chip:text-primary" />
                                )}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Grid of Grouped Project Cards */}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4">
                {projects.map((project) => renderCard(project))}
            </div>

            <ConfirmModal
                isOpen={confirmDownOpen}
                onClose={() => setConfirmDownOpen(false)}
                onConfirm={() => {
                    setConfirmDownOpen(false);
                    executeGroupAction('down');
                }}
                title={`Take down "${group}"?`}
                description={`Take down all ${projects.length} codebases in "${group}"?`}
                notice="Databases, storage volumes, and local data are kept."
                confirmLabel="Take Down All"
                tone="warn"
                icon={<PowerOff className="size-5" />}
                confirmIcon={<PowerOff className="size-3.5" />}
            />
        </section>
    );
}
