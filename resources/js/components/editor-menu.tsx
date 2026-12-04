import { useEffect, useRef } from 'react';
import { Link, usePage } from '@inertiajs/react';
import { ChevronDown, Code2, FolderOpen, Sparkles } from 'lucide-react';
import { buttonClass } from '@/components/button';
import EditorLogo from '@/components/editor-logo';
import { cn } from '@/lib/utils';
import { editor as openEditor } from '@/routes/projects';
import type { Editor, Project } from '@/types/larakube';

export default function EditorMenu({
    project,
    editors,
    defaultEditor,
    compact = false,
    showFullLabel = false,
    align = 'right',
    className,
    folderUrl,
}: {
    project: Pick<Project, 'id'> & Partial<Project>;
    editors?: Editor[];
    defaultEditor?: string;
    compact?: boolean;
    showFullLabel?: boolean;
    align?: 'left' | 'right';
    className?: string;
    /** When set, the full-size menu becomes "Open" and leads with the folder itself. */
    folderUrl?: string;
}) {
    const pageProps = usePage().props as { errors?: Record<string, string> };
    const errors = pageProps.errors ?? {};
    const detailsRef = useRef<HTMLDetailsElement>(null);

    useEffect(() => {
        function handleClickOutside(e: MouseEvent) {
            if (
                detailsRef.current &&
                !detailsRef.current.contains(e.target as Node)
            ) {
                detailsRef.current.removeAttribute('open');
            }
        }
        document.addEventListener('click', handleClickOutside);
        return () => document.removeEventListener('click', handleClickOutside);
    }, []);

    if (!folderUrl && (!editors || editors.length === 0)) {
        return null;
    }

    editors = editors ?? [];

    const agents = editors.filter((e) => e.category === 'agent');
    const codeEditors = editors.filter((e) => e.category !== 'agent');

    const preferred =
        (defaultEditor && editors.find((e) => e.slug === defaultEditor)) ||
        editors[0];

    if (compact) {
        if (editors.length === 1) {
            return (
                <Link
                    href={openEditor(project.id).url}
                    method="post"
                    data={{ editor: editors[0].slug }}
                    as="button"
                    preserveScroll
                    className={cn(
                        'inline-flex h-7 items-center justify-center rounded-md text-foreground ring-1 ring-border transition ring-inset hover:bg-muted/50',
                        showFullLabel
                            ? 'gap-2 px-2.5 text-xs font-medium'
                            : 'px-1.5 text-muted-foreground hover:text-foreground',
                        className,
                    )}
                    title={`Open in ${editors[0].label}`}
                >
                    <EditorLogo slug={editors[0].slug} size="xs" />
                    {showFullLabel && (
                        <span className="max-w-[130px] truncate">
                            {editors[0].label}
                        </span>
                    )}
                </Link>
            );
        }

        return (
            <div
                className={cn(
                    'relative inline-flex items-stretch rounded-md bg-card shadow-2xs ring-1 ring-border ring-inset',
                    className,
                )}
            >
                {/* Direct Action: Launches preferred editor/agent */}
                <Link
                    href={openEditor(project.id).url}
                    method="post"
                    data={{ editor: preferred.slug }}
                    as="button"
                    preserveScroll
                    className={cn(
                        'inline-flex h-7 items-center rounded-l-md text-foreground transition hover:bg-muted/50 focus:outline-none',
                        showFullLabel
                            ? 'gap-2 px-2.5 text-xs font-medium'
                            : 'px-1.5 text-muted-foreground hover:text-foreground',
                    )}
                    title={`Open in ${preferred.label}`}
                >
                    <EditorLogo slug={preferred.slug} size="xs" />
                    {showFullLabel && (
                        <span className="max-w-[130px] truncate">
                            {preferred.label}
                        </span>
                    )}
                </Link>

                {/* Dropdown Toggle: Separated by vertical border-l */}
                <details
                    ref={detailsRef}
                    className="group relative flex items-stretch"
                >
                    <summary
                        className="flex h-7 w-6 cursor-pointer list-none items-center justify-center rounded-r-md border-l border-border text-muted-foreground transition hover:bg-muted/50 hover:text-foreground focus:outline-none"
                        title="Choose code editor or AI agent"
                        aria-label="Choose code editor or AI agent"
                    >
                        <ChevronDown className="size-2.5 transition-transform group-open:rotate-180" />
                    </summary>
                    <div
                        className={cn(
                            'absolute top-full z-40 mt-1.5 w-52 rounded-xl bg-card p-1 shadow-lg ring-1 ring-border',
                            align === 'left' ? 'left-0' : 'right-0',
                        )}
                    >
                        {agents.length > 0 && (
                            <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                                AI Coding Agents
                            </div>
                        )}
                        {agents.map((agent) => (
                            <Link
                                key={agent.slug}
                                href={openEditor(project.id).url}
                                method="post"
                                data={{ editor: agent.slug }}
                                as="button"
                                preserveScroll
                                onClick={() =>
                                    detailsRef.current?.removeAttribute('open')
                                }
                                className={cn(
                                    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/50',
                                    agent.slug === preferred.slug &&
                                        'bg-accent',
                                )}
                            >
                                <EditorLogo slug={agent.slug} size="xs" />
                                <span className="truncate">{agent.label}</span>
                                {agent.slug === defaultEditor && (
                                    <span className="ml-auto text-xs font-normal text-muted-foreground">
                                        Default
                                    </span>
                                )}
                            </Link>
                        ))}
                        {agents.length > 0 && codeEditors.length > 0 && (
                            <div className="my-1 border-t border-border/60" />
                        )}
                        {codeEditors.length > 0 && (
                            <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                                Code Editors
                            </div>
                        )}
                        {codeEditors.map((editor) => (
                            <Link
                                key={editor.slug}
                                href={openEditor(project.id).url}
                                method="post"
                                data={{ editor: editor.slug }}
                                as="button"
                                preserveScroll
                                onClick={() =>
                                    detailsRef.current?.removeAttribute('open')
                                }
                                className={cn(
                                    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/50',
                                    editor.slug === preferred.slug &&
                                        'bg-accent',
                                )}
                            >
                                <EditorLogo slug={editor.slug} size="xs" />
                                <span className="truncate">{editor.label}</span>
                                {editor.slug === defaultEditor && (
                                    <span className="ml-auto text-xs font-normal text-muted-foreground">
                                        Default
                                    </span>
                                )}
                            </Link>
                        ))}
                    </div>
                </details>
            </div>
        );
    }

    const triggerLabel = folderUrl
        ? 'Open'
        : codeEditors.length === 0
          ? 'Open in AI agent'
          : agents.length === 0
            ? 'Open in editor'
            : 'Open in editor / agent';

    const TriggerIcon = codeEditors.length === 0 ? Sparkles : Code2;

    /** The default from Settings, when it is installed, opens in one click. */
    const primary = folderUrl
        ? editors.find((e) => e.slug === defaultEditor)
        : undefined;

    return (
        <div className={cn('relative', className)}>
            {editors.length === 1 && !folderUrl ? (
                <Link
                    href={openEditor(project.id).url}
                    method="post"
                    data={{ editor: editors[0].slug }}
                    as="button"
                    preserveScroll
                    className={cn(buttonClass('secondary'), 'gap-2')}
                >
                    <EditorLogo slug={editors[0].slug} size="xs" />
                    <span>Open in {editors[0].label}</span>
                </Link>
            ) : (
                <div className="flex">
                    {primary && (
                        <Link
                            href={openEditor(project.id).url}
                            method="post"
                            data={{ editor: primary.slug }}
                            as="button"
                            preserveScroll
                            className={cn(
                                buttonClass('secondary'),
                                'rounded-r-none',
                            )}
                            title={`Open in ${primary.label}`}
                        >
                            <EditorLogo slug={primary.slug} size="xs" />
                            <span>Open in {primary.label}</span>
                        </Link>
                    )}
                    <details ref={detailsRef} className="group">
                        <summary
                            className={cn(
                                buttonClass('secondary'),
                                'cursor-pointer list-none',
                                primary
                                    ? '-ml-px rounded-l-none px-2.5'
                                    : 'gap-2',
                            )}
                            aria-label={
                                primary ? 'More ways to open' : undefined
                            }
                        >
                            {!primary && (
                                <>
                                    <TriggerIcon className="size-4 text-muted-foreground" />
                                    <span>{triggerLabel}</span>
                                </>
                            )}
                            <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
                        </summary>
                        <div
                            className={cn(
                                'absolute top-full z-50 mt-1 w-56 rounded-md border bg-popover p-1 text-popover-foreground shadow-md',
                                align === 'left' ? 'left-0' : 'right-0',
                            )}
                        >
                            {folderUrl && (
                                <>
                                    <Link
                                        href={folderUrl}
                                        method="post"
                                        as="button"
                                        preserveScroll
                                        onClick={() =>
                                            detailsRef.current?.removeAttribute(
                                                'open',
                                            )
                                        }
                                        className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                                    >
                                        <span className="flex size-5 items-center justify-center">
                                            <FolderOpen className="size-4 text-muted-foreground" />
                                        </span>
                                        <span>{fileManagerLabel()}</span>
                                    </Link>
                                    {editors.length > 0 && (
                                        <div className="my-1 border-t border-border/60" />
                                    )}
                                </>
                            )}
                            {agents.length > 0 && (
                                <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                                    AI Coding Agents
                                </div>
                            )}
                            {agents.map((agent) => (
                                <Link
                                    key={agent.slug}
                                    href={openEditor(project.id).url}
                                    method="post"
                                    data={{ editor: agent.slug }}
                                    as="button"
                                    preserveScroll
                                    onClick={() =>
                                        detailsRef.current?.removeAttribute(
                                            'open',
                                        )
                                    }
                                    className={cn(
                                        'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
                                        agent.slug === defaultEditor &&
                                            'bg-accent',
                                    )}
                                >
                                    <EditorLogo slug={agent.slug} size="xs" />
                                    <span className="truncate">
                                        {agent.label}
                                    </span>
                                    {agent.slug === defaultEditor && (
                                        <span className="ml-auto text-xs font-normal text-muted-foreground">
                                            Default
                                        </span>
                                    )}
                                </Link>
                            ))}
                            {agents.length > 0 && codeEditors.length > 0 && (
                                <div className="my-1 border-t border-border/60" />
                            )}
                            {codeEditors.length > 0 && agents.length > 0 && (
                                <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                                    Code Editors
                                </div>
                            )}
                            {codeEditors.map((editor) => (
                                <Link
                                    key={editor.slug}
                                    href={openEditor(project.id).url}
                                    method="post"
                                    data={{ editor: editor.slug }}
                                    as="button"
                                    preserveScroll
                                    onClick={() =>
                                        detailsRef.current?.removeAttribute(
                                            'open',
                                        )
                                    }
                                    className={cn(
                                        'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
                                        editor.slug === defaultEditor &&
                                            'bg-accent',
                                    )}
                                >
                                    <EditorLogo slug={editor.slug} size="xs" />
                                    <span className="truncate">
                                        {editor.label}
                                    </span>
                                    {editor.slug === defaultEditor && (
                                        <span className="ml-auto text-xs font-normal text-muted-foreground">
                                            Default
                                        </span>
                                    )}
                                </Link>
                            ))}
                        </div>
                    </details>
                </div>
            )}
            {errors.editor && (
                <p className="absolute right-0 mt-1.5 w-56 text-right text-xs text-destructive">
                    {errors.editor}
                </p>
            )}
        </div>
    );
}

/** The OS file manager's name, for the "Show in …" item. */
function fileManagerLabel(): string {
    const platform =
        typeof navigator === 'undefined' ? '' : navigator.userAgent;

    if (/Mac/i.test(platform)) {
        return 'Show in Finder';
    }

    if (/Win/i.test(platform)) {
        return 'Show in File Explorer';
    }

    return 'Show in file manager';
}
