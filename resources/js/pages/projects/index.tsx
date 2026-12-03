import { useState, useEffect } from 'react';
import {
    Deferred,
    Head,
    Link,
    router,
    usePage,
    usePoll,
} from '@inertiajs/react';
import {
    ChevronRight,
    Database,
    ExternalLink,
    Folder,
    FolderPlus,
    FolderTree,
    GitBranch,
    Globe,
    HardDrive,
    Laptop,
    Plus,
    RotateCw,
    Server,
    Zap,
} from 'lucide-react';
import { buttonClass } from '@/components/button';
import CopyButton from '@/components/copy-button';
import AssignGroupModal from '@/components/assign-group-modal';
import ProjectGroupCombobox from '@/components/project-group-combobox';
import ProjectGroupSection from '@/components/project-group-section';
import CloneModal from '@/components/clone-modal';
import ProviderLogo from '@/components/provider-logo';
import FrameworkLogo, {
    FrameworkBadge,
    resolveFrameworkLabel,
} from '@/components/framework-logo';
import PageHeader from '@/components/page-header';
import ProjectActions from '@/components/project-actions';
import SelectMenu from '@/components/select-menu';
import StatusPill from '@/components/status-pill';
import type { Tone } from '@/components/status-pill';
import QrCodePopover from '@/components/qr-code-popover';
import ViewToggle, { type ViewMode } from '@/components/view-toggle';
import WakeUpButton from '@/components/wake-up-button';
import { cn } from '@/lib/utils';
import { show as showDevBox } from '@/routes/devboxes';
import { show as showBoxProject } from '@/routes/devboxes/projects';
import { create, index, show, store } from '@/routes/projects';
import { show as showServer } from '@/routes/servers';
import EditorMenu from '@/components/editor-menu';
import BoxProjectActions from '@/components/box-project-actions';
import type { DevBoxProject, Editor, Project } from '@/types/larakube';
import {
    NativeEvents,
    useNativeEventReload,
    useRunReload,
} from '@/lib/native-events';

export default function ProjectsIndex({
    projects,
    groupColors = {},
    hasActiveRuns = false,
    localAsleep = false,
    devBoxes,
    box = null,
    boxProjects,
    defaultParent = '',
    editors = [],
    defaultEditor,
}: {
    projects: Project[];
    groupColors?: Record<string, string | null>;
    hasActiveRuns?: boolean;
    localAsleep?: boolean;
    devBoxes?: string[];
    box?: string | null;
    boxProjects?: DevBoxProject[] | null;
    defaultParent?: string;
    editors?: Editor[];
    defaultEditor?: string;
}) {
    const { errors } = usePage().props as { errors: Record<string, string> };

    useRunReload(['projects', 'hasActiveRuns'], (run) => run.project !== null);
    useNativeEventReload(NativeEvents.localWorkloadsSynced, ['projects']);

    // Follow a running up, down, start or stop until it finishes.
    usePoll(
        10000,
        { only: ['projects', 'hasActiveRuns'] },
        { autoStart: hasActiveRuns, keepAlive: false },
    );
    const [viewMode, setViewMode] = useState<ViewMode>('cards');
    const [isCloneOpen, setIsCloneOpen] = useState(false);
    const [isAddingFolder, setIsAddingFolder] = useState(false);
    const [selectedProjectForGroup, setSelectedProjectForGroup] =
        useState<Project | null>(null);
    const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);

    // Extract unique existing groups
    const existingGroups = Array.from(
        new Set(
            projects
                .map((p) => p.group)
                .filter((g): g is string => Boolean(g && g.trim() !== '')),
        ),
    );

    const handleUpdateProjectGroup = (
        projectId: number,
        group: string | null,
    ) => {
        router.post(
            `/projects/${projectId}/group`,
            { group },
            { preserveScroll: true },
        );
    };

    const handleRenameGroup = (oldName: string, newName: string) => {
        router.post(
            `/projects/groups/${encodeURIComponent(oldName)}/rename`,
            { name: newName },
            { preserveScroll: true },
        );
    };

    const handleGroupColorChange = (group: string, color: string | null) => {
        router.post(
            `/projects/groups/${encodeURIComponent(group)}/color`,
            { color },
            { preserveScroll: true },
        );
    };

    const handleDropOnCard = (draggedId: number, targetProject: Project) => {
        if (draggedId === targetProject.id) return;
        if (targetProject.group) {
            handleUpdateProjectGroup(draggedId, targetProject.group);
        } else {
            const newGroup = targetProject.name;
            handleUpdateProjectGroup(targetProject.id, newGroup);
            handleUpdateProjectGroup(draggedId, newGroup);
        }
    };

    // Grouping
    const grouped = new Map<string, Project[]>();
    const ungrouped: Project[] = [];

    for (const project of projects) {
        if (project.group && project.group.trim() !== '') {
            const list = grouped.get(project.group) ?? [];
            list.push(project);
            grouped.set(project.group, list);
        } else {
            ungrouped.push(project);
        }
    }

    const handleAddFolder = () => {
        if (isAddingFolder) return;
        setIsAddingFolder(true);
        router.post(
            store().url,
            {},
            {
                onError: () => setIsAddingFolder(false),
                onFinish: () => setIsAddingFolder(false),
            },
        );
    };

    useEffect(() => {
        const saved = localStorage.getItem('larakube_view_mode_projects');
        if (saved === 'cards' || saved === 'table') {
            setViewMode(saved);
        }
    }, []);

    const handleViewModeChange = (mode: ViewMode) => {
        setViewMode(mode);
        localStorage.setItem('larakube_view_mode_projects', mode);
    };

    return (
        <>
            <Head title="Projects" />
            <PageHeader
                title="Projects"
                subtitle="Your app folders. Link one to a server and deploy it: Laravel, Statamic, WordPress, Next.js, Vite, Astro and Docusaurus."
                actions={
                    <div className="flex items-center gap-2.5">
                        <ViewToggle
                            mode={viewMode}
                            onChange={handleViewModeChange}
                        />
                        {!box && (
                            <button
                                type="button"
                                onClick={handleAddFolder}
                                disabled={isAddingFolder}
                                className={buttonClass('secondary')}
                            >
                                <FolderPlus className="size-4" />
                                <span>
                                    {isAddingFolder
                                        ? 'Adding…'
                                        : 'Add existing folder'}
                                </span>
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setIsCloneOpen(true)}
                            className={buttonClass('secondary')}
                        >
                            <GitBranch className="size-4" />
                            <span>Clone repository</span>
                        </button>
                        <Link
                            href={
                                create(box ? { query: { box } } : undefined).url
                            }
                            className={buttonClass('primary')}
                        >
                            <Plus className="size-4" />
                            <span>New project</span>
                        </Link>
                    </div>
                }
            />
            {errors.path && (
                <p className="mb-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {errors.path}
                </p>
            )}
            {localAsleep && !box && (
                <div className="mb-4 flex items-center justify-between gap-4 rounded-xl bg-muted/50 px-4 py-3 ring-1 ring-border ring-inset">
                    <div>
                        <p className="text-sm font-medium text-foreground">
                            LaraKube Linux is asleep
                        </p>
                        <p className="text-xs text-muted-foreground">
                            WSL stopped it while idle, so your local projects
                            are offline. Waking it starts k3s again and keeps it
                            awake while LaraKube Desktop is open.
                        </p>
                    </div>
                    <WakeUpButton size="sm" />
                </div>
            )}
            <Deferred data="devBoxes" fallback={<></>}>
                {devBoxes && devBoxes.length > 0 ? (
                    <LocationSwitch devBoxes={devBoxes} box={box} />
                ) : null}
            </Deferred>
            {box ? (
                <Deferred
                    data="boxProjects"
                    fallback={
                        <div className="h-40 animate-pulse rounded-xl bg-card ring-1 ring-border" />
                    }
                >
                    <BoxProjectList
                        box={box}
                        projects={boxProjects}
                        viewMode={viewMode}
                    />
                </Deferred>
            ) : projects.length === 0 ? (
                <div className="rounded-xl bg-card px-8 py-14 text-center ring-1 ring-border ring-inset">
                    <p className="text-lg font-semibold tracking-[-0.015em]">
                        No projects yet
                    </p>
                    <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground">
                        Start a new Laravel, Next.js, Vite, Astro or Docusaurus
                        app, or add the folder of one you already have.
                    </p>
                </div>
            ) : viewMode === 'cards' ? (
                /* Card View: Groups + Standalone */
                <div className="space-y-6">
                    {/* Render Group Sections */}
                    {Array.from(grouped.entries()).map(
                        ([groupName, groupProjects]) => (
                            <ProjectGroupSection
                                key={groupName}
                                group={groupName}
                                projects={groupProjects}
                                color={groupColors[groupName] ?? null}
                                onRenameGroup={handleRenameGroup}
                                onColorChange={handleGroupColorChange}
                                onDropProject={handleUpdateProjectGroup}
                                renderCard={(project) => (
                                    <ProjectCard
                                        key={project.id}
                                        project={project}
                                        editors={editors}
                                        defaultEditor={defaultEditor}
                                        existingGroups={existingGroups}
                                        onDropOnCard={handleDropOnCard}
                                        onUpdateGroup={handleUpdateProjectGroup}
                                        onOpenGroupModal={(p) => {
                                            setSelectedProjectForGroup(p);
                                            setIsGroupModalOpen(true);
                                        }}
                                    />
                                )}
                            />
                        ),
                    )}

                    {/* Standalone Codebases Grid */}
                    {ungrouped.length > 0 && (
                        <div>
                            {grouped.size > 0 && (
                                <div className="mb-3 flex items-center justify-between">
                                    <h3 className="text-sm font-semibold tracking-[-0.01em] text-muted-foreground">
                                        Standalone Codebases
                                    </h3>
                                    <span className="text-xs text-muted-foreground">
                                        Drag onto another card or group to link
                                        them
                                    </span>
                                </div>
                            )}
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4">
                                {ungrouped.map((project) => (
                                    <ProjectCard
                                        key={project.id}
                                        project={project}
                                        editors={editors}
                                        defaultEditor={defaultEditor}
                                        existingGroups={existingGroups}
                                        onDropOnCard={handleDropOnCard}
                                        onUpdateGroup={handleUpdateProjectGroup}
                                        onOpenGroupModal={(p) => {
                                            setSelectedProjectForGroup(p);
                                            setIsGroupModalOpen(true);
                                        }}
                                    />
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                /* Table View */
                <div className="overflow-x-auto rounded-xl bg-card px-5.5 ring-1 ring-border ring-inset">
                    <table className="w-full text-left text-sm">
                        <thead>
                            <tr className="text-xs text-muted-foreground">
                                {[
                                    'Name',
                                    'Group',
                                    'Framework',
                                    'Host',
                                    'IDE / Agent',
                                    '',
                                ].map((heading, i) => (
                                    <th
                                        key={heading}
                                        className={cn(
                                            'py-3 font-medium whitespace-nowrap',
                                            i === 0 ? 'pr-3 pl-0' : 'px-3',
                                            heading === '' &&
                                                'pr-0 pl-3 text-right',
                                        )}
                                    >
                                        {heading}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {projects.map((project) => {
                                const [statusLabel, statusTone] =
                                    projectStatus(project);
                                const framework =
                                    project.framework ??
                                    project.detectedFramework ??
                                    (project.exists ? 'Unknown' : '—');
                                const serverTarget =
                                    project.serverName ?? project.serverIp;
                                const serverDisplay =
                                    project.serverName ?? project.serverIp;

                                return (
                                    <tr
                                        key={project.id}
                                        className="border-t border-border"
                                    >
                                        <td className="py-3.5 pr-3 pl-0 font-medium">
                                            <div className="flex max-w-[320px] min-w-0 flex-col gap-1">
                                                <div className="flex items-center justify-between gap-2">
                                                    <Link
                                                        href={
                                                            show(project.id).url
                                                        }
                                                        className="truncate font-semibold hover:underline"
                                                        title={project.name}
                                                    >
                                                        {project.name}
                                                    </Link>
                                                    {statusLabel ===
                                                    'Running' ? (
                                                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
                                                            <span className="relative flex size-1.5">
                                                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                                                                <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
                                                            </span>
                                                            Running
                                                        </span>
                                                    ) : statusTone ===
                                                      'busy' ? (
                                                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-600 ring-1 ring-amber-500/20 dark:text-amber-400">
                                                            <RotateCw className="size-2.5 animate-spin" />
                                                            {statusLabel}
                                                        </span>
                                                    ) : (
                                                        <StatusPill
                                                            tone={statusTone}
                                                            className="shrink-0 px-2 py-0.5 text-xs"
                                                        >
                                                            {statusLabel}
                                                        </StatusPill>
                                                    )}
                                                </div>
                                                <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground">
                                                    <Folder className="size-3 shrink-0 text-muted-foreground" />
                                                    <span
                                                        className="truncate font-mono"
                                                        title={project.path}
                                                    >
                                                        {project.path}
                                                    </span>
                                                    <CopyButton
                                                        value={project.path}
                                                        label=""
                                                        copiedLabel=""
                                                        size="xs"
                                                        variant="ghost"
                                                        className="h-5 w-5 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                                                        title="Copy path"
                                                    />
                                                </div>
                                                {project.exists &&
                                                    project.initialized && (
                                                        <div className="pt-1">
                                                            <ProjectActions
                                                                project={
                                                                    project
                                                                }
                                                            />
                                                        </div>
                                                    )}
                                            </div>
                                        </td>
                                        <td className="px-3 py-3.5 whitespace-nowrap">
                                            <ProjectGroupCombobox
                                                project={project}
                                                existingGroups={existingGroups}
                                                onAssign={
                                                    handleUpdateProjectGroup
                                                }
                                            />
                                        </td>
                                        <td className="px-3 py-3.5 whitespace-nowrap">
                                            <FrameworkBadge slug={framework} />
                                        </td>
                                        <td className="max-w-[260px] px-3 py-3.5 font-mono text-xs text-muted-foreground">
                                            {project.webHost ||
                                            serverDisplay ? (
                                                <div className="flex max-w-[240px] min-w-0 flex-col gap-0.5">
                                                    {project.webHost ? (
                                                        <div className="flex min-w-0 items-center justify-between gap-1.5">
                                                            <div className="flex min-w-0 items-center gap-1.5 truncate">
                                                                <Globe className="size-3 shrink-0 text-primary" />
                                                                <a
                                                                    href={`https://${project.webHost}`}
                                                                    target="_blank"
                                                                    rel="noreferrer"
                                                                    className="truncate hover:text-primary hover:underline"
                                                                    title={`https://${project.webHost}`}
                                                                >
                                                                    https://
                                                                    {
                                                                        project.webHost
                                                                    }
                                                                </a>
                                                            </div>
                                                            <QrCodePopover
                                                                url={`https://${project.webHost}`}
                                                                title={
                                                                    project.name
                                                                }
                                                                description="Scan with your phone to preview your project"
                                                            />
                                                        </div>
                                                    ) : (
                                                        <span className="text-xs text-muted-foreground">
                                                            —
                                                        </span>
                                                    )}
                                                    {serverDisplay ? (
                                                        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                                                            <ProviderLogo
                                                                provider={
                                                                    project.serverProvider
                                                                }
                                                                size="xs"
                                                                className="size-4.5 shrink-0 rounded p-0.5 [&_svg]:size-3"
                                                            />
                                                            {serverTarget ? (
                                                                <Link
                                                                    href={
                                                                        showServer(
                                                                            serverTarget,
                                                                        ).url
                                                                    }
                                                                    className="truncate text-muted-foreground hover:text-primary hover:underline"
                                                                    title={
                                                                        project.serverName
                                                                            ? `Server: ${project.serverName}`
                                                                            : `Server: ${project.serverIp}`
                                                                    }
                                                                >
                                                                    {
                                                                        serverDisplay
                                                                    }
                                                                </Link>
                                                            ) : (
                                                                <span className="truncate">
                                                                    {
                                                                        serverDisplay
                                                                    }
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : null}
                                                </div>
                                            ) : (
                                                <span className="text-xs text-muted-foreground">
                                                    —
                                                </span>
                                            )}
                                        </td>

                                        <td className="px-3 py-2 whitespace-nowrap">
                                            {project.exists ? (
                                                <EditorMenu
                                                    project={project}
                                                    editors={editors}
                                                    defaultEditor={
                                                        defaultEditor
                                                    }
                                                    compact
                                                    showFullLabel
                                                />
                                            ) : (
                                                <span className="text-xs text-muted-foreground">
                                                    —
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3.5 pr-0 pl-3 text-right whitespace-nowrap">
                                            <Link
                                                href={show(project.id).url}
                                                className="inline-flex p-1 text-muted-foreground transition-colors hover:text-foreground"
                                                aria-label={`Open ${project.name}`}
                                            >
                                                <ChevronRight className="size-4" />
                                            </Link>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            <CloneModal
                isOpen={isCloneOpen}
                onClose={() => setIsCloneOpen(false)}
                devBoxes={devBoxes}
                initialBox={box}
                defaultParent={defaultParent}
            />
            <AssignGroupModal
                project={selectedProjectForGroup}
                isOpen={isGroupModalOpen}
                onClose={() => {
                    setIsGroupModalOpen(false);
                    setSelectedProjectForGroup(null);
                }}
                existingGroups={existingGroups}
                onAssign={handleUpdateProjectGroup}
            />
        </>
    );
}

/** Where the projects are: this computer or one of the dev boxes. Tabs for a few, a menu for many. */
function LocationSwitch({
    devBoxes,
    box,
}: {
    devBoxes: string[];
    box: string | null;
}) {
    const go = (name: string | null) =>
        router.get(index(name ? { query: { box: name } } : undefined).url);

    if (devBoxes.length > 3) {
        return (
            <div className="mb-4 inline-flex items-center gap-2 rounded-xl bg-card px-3 py-1.5 ring-1 ring-border ring-inset">
                {box ? (
                    <Server className="size-4 text-muted-foreground" />
                ) : (
                    <Laptop className="size-4 text-muted-foreground" />
                )}
                <SelectMenu
                    value={box ?? ''}
                    aria-label="Where the projects are"
                    triggerClassName="h-7 bg-transparent px-1 ring-0 hover:ring-0"
                    onChange={(value) => go(value || null)}
                    options={[
                        { value: '', label: 'This computer' },
                        ...devBoxes.map((name) => ({
                            value: name,
                            label: name,
                            group: 'Dev boxes',
                        })),
                    ]}
                />
            </div>
        );
    }

    const options = [
        { name: null, label: 'This computer', Icon: Laptop },
        ...devBoxes.map((name) => ({ name, label: name, Icon: Server })),
    ];

    return (
        <div
            className="mb-4 inline-flex flex-wrap gap-1 rounded-xl bg-card p-1 ring-1 ring-border ring-inset"
            role="tablist"
            aria-label="Where the projects are"
        >
            {options.map(({ name, label, Icon }) => (
                <Link
                    key={name ?? 'local'}
                    href={
                        index(name ? { query: { box: name } } : undefined).url
                    }
                    role="tab"
                    aria-selected={box === name}
                    className={cn(
                        'inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition',
                        box === name
                            ? 'bg-primary text-primary-foreground shadow-xs'
                            : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                    )}
                >
                    <Icon className="size-4" />
                    <span>{label}</span>
                </Link>
            ))}
        </div>
    );
}

/** The apps on one dev box, as the box reports them, in the same table or cards as the local list. */
function BoxProjectList({
    box,
    projects,
    viewMode,
}: {
    box: string;
    projects?: DevBoxProject[] | null;
    viewMode: ViewMode;
}) {
    if (projects == null) {
        return (
            <p className="rounded-xl bg-card px-8 py-10 text-center text-sm text-muted-foreground ring-1 ring-border ring-inset">
                {box} did not answer, so its projects can&apos;t be listed now.
                Check the box is running, then reload.
            </p>
        );
    }

    if (projects.length === 0) {
        return (
            <div className="rounded-xl bg-card px-8 py-14 text-center ring-1 ring-border ring-inset">
                <p className="text-lg font-semibold tracking-[-0.015em]">
                    No projects on {box} yet
                </p>
                <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground">
                    Create one with New project. Apps outside ~/projects on the
                    box are not listed.
                </p>
            </div>
        );
    }

    if (viewMode === 'cards') {
        return (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4">
                {projects.map((project) => (
                    <BoxProjectCard
                        key={project.path}
                        box={box}
                        project={project}
                    />
                ))}
            </div>
        );
    }

    return (
        <div className="overflow-hidden rounded-xl bg-card px-5.5 ring-1 ring-border ring-inset">
            <table className="w-full text-left text-sm">
                <thead>
                    <tr className="text-xs text-muted-foreground">
                        {['Name', 'Framework', 'Host', 'Quick actions', ''].map(
                            (heading, i) => (
                                <th
                                    key={heading}
                                    className={cn(
                                        'py-3 font-medium whitespace-nowrap',
                                        i === 0 ? 'pr-3 pl-0' : 'px-3',
                                        heading === '' &&
                                            'pr-0 pl-3 text-right',
                                    )}
                                >
                                    {heading}
                                </th>
                            ),
                        )}
                    </tr>
                </thead>
                <tbody>
                    {projects.map((project) => {
                        const host = project.environments[0]?.host;
                        return (
                            <tr
                                key={project.path}
                                className="border-t border-border"
                            >
                                <td className="py-3.5 pr-3 pl-0 font-medium">
                                    <div className="flex max-w-[280px] min-w-0 flex-col gap-0.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <Link
                                                href={
                                                    showBoxProject({
                                                        box,
                                                        project: project.name,
                                                    }).url
                                                }
                                                className="truncate font-semibold hover:underline"
                                                title={project.name}
                                            >
                                                {project.name}
                                            </Link>
                                            <StatusPill
                                                tone={
                                                    boxProjectStatus(project)[1]
                                                }
                                                className="shrink-0 px-2 py-0.5 text-xs"
                                            >
                                                {boxProjectStatus(project)[0]}
                                            </StatusPill>
                                        </div>
                                        <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground">
                                            <Folder className="size-3 shrink-0 text-muted-foreground" />
                                            <span
                                                className="truncate font-mono"
                                                title={project.path}
                                            >
                                                {project.path}
                                            </span>
                                            <CopyButton
                                                value={project.path}
                                                label=""
                                                copiedLabel=""
                                                size="xs"
                                                variant="ghost"
                                                className="h-5 w-5 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                                                title="Copy path"
                                            />
                                        </div>
                                    </div>
                                </td>
                                <td className="px-3 py-3.5 whitespace-nowrap">
                                    <FrameworkBadge slug={project.framework} />
                                </td>
                                <td className="max-w-[260px] px-3 py-3.5 font-mono text-xs text-muted-foreground">
                                    <div className="flex max-w-[240px] min-w-0 flex-col gap-0.5">
                                        {host ? (
                                            <div className="flex min-w-0 items-center gap-1.5">
                                                <Globe className="size-3 shrink-0 text-primary" />
                                                <span
                                                    className="truncate font-mono"
                                                    title={host}
                                                >
                                                    {host}
                                                </span>
                                            </div>
                                        ) : (
                                            <span className="text-xs text-muted-foreground">
                                                —
                                            </span>
                                        )}
                                        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                                            <ProviderLogo
                                                provider="vps"
                                                size="xs"
                                                className="size-4.5 shrink-0 rounded p-0.5 [&_svg]:size-3"
                                            />
                                            <Link
                                                href={showDevBox({ box }).url}
                                                className="truncate text-muted-foreground hover:text-primary hover:underline"
                                                title={`Dev Box: ${box}`}
                                            >
                                                {box}
                                            </Link>
                                        </div>
                                    </div>
                                </td>
                                <td className="px-3 py-2 whitespace-nowrap">
                                    <BoxProjectActions
                                        box={box}
                                        project={project}
                                    />
                                </td>
                                <td className="py-3.5 pr-0 pl-3 text-right whitespace-nowrap">
                                    <Link
                                        href={
                                            showBoxProject({
                                                box,
                                                project: project.name,
                                            }).url
                                        }
                                        className="inline-flex p-1 text-muted-foreground transition-colors hover:text-foreground"
                                        aria-label={`Open ${project.name}`}
                                    >
                                        <ChevronRight className="size-4" />
                                    </Link>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

/** A missing folder is explained by its create run: still going, failed, or gone. */
function projectStatus(project: Project): [string, Tone] {
    if (!project.exists) {
        if (project.scaffoldStatus === 'running') return ['Creating…', 'busy'];
        if (
            project.scaffoldStatus === 'failed' ||
            project.scaffoldStatus === 'cancelled'
        )
            return ["Couldn't be created", 'bad'];
        return ['Missing', 'bad'];
    }

    if (project.localStatus) {
        if (project.localStatus.state === 'running') return ['Running', 'ok'];
        if (
            project.localStatus.state === 'starting' ||
            project.localStatus.state === 'stopping'
        ) {
            return [project.localStatus.label, 'busy'];
        }
        if (
            project.localStatus.state === 'paused' ||
            project.localStatus.state === 'down' ||
            project.localStatus.state === 'uninitialized'
        ) {
            return ['Paused', 'muted'];
        }
    }

    return ['Paused', 'muted'];
}

function boxProjectStatus(project: DevBoxProject): [string, Tone] {
    return project.local === 'running'
        ? ['Running', 'ok']
        : ['Paused', 'muted'];
}

function ProjectCard({
    project,
    editors,
    defaultEditor,
    existingGroups = [],
    onDropOnCard,
    onUpdateGroup,
    onOpenGroupModal,
}: {
    project: Project;
    editors?: Editor[];
    defaultEditor?: string;
    existingGroups?: string[];
    onDropOnCard?: (draggedId: number, targetProject: Project) => void;
    onUpdateGroup?: (projectId: number, group: string | null) => void;
    onOpenGroupModal?: (project: Project) => void;
}) {
    const [statusLabel, statusTone] = projectStatus(project);
    const [isDragOver, setIsDragOver] = useState(false);
    const frameworkSlug =
        project.framework ?? project.detectedFramework ?? 'code';
    const effectiveHost =
        project.webHost ||
        project.localStatus?.domain ||
        project.environments?.local?.webHost;
    const isRunning =
        project.localStatus?.state === 'running' || statusLabel === 'Running';
    const isBusy = statusTone === 'busy';

    return (
        <div
            draggable={true}
            onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', String(project.id));
                e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragOver(false);
                const rawId = e.dataTransfer.getData('text/plain');
                if (rawId && Number(rawId) !== project.id) {
                    onDropOnCard?.(Number(rawId), project);
                }
            }}
            className={cn(
                // An open IDE menu (<details open>) or group combobox (data-open) lifts the
                // whole card above its neighbours: the hover transform makes each card its
                // own stacking context, so a z-index on the dropdown alone can't escape it.
                'group relative flex cursor-grab flex-col justify-between rounded-xl bg-card p-5 shadow-2xs ring-1 ring-border transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-border active:cursor-grabbing has-[[data-open=true]]:z-40 has-[details[open]]:z-40',
                isDragOver &&
                    'bg-primary/5 shadow-md ring-2 ring-primary ring-offset-2',
            )}
        >
            <div>
                {/* Header: Framework Logo, Project Name, and Status */}
                <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/60 p-2 shadow-2xs ring-1 ring-border/60 transition-transform group-hover:scale-105">
                            <FrameworkLogo slug={frameworkSlug} size="md" />
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-1.5 truncate">
                                <Link
                                    href={show(project.id).url}
                                    className="block truncate text-base font-semibold text-foreground transition-colors group-hover:text-primary"
                                >
                                    {project.name}
                                </Link>
                            </div>
                            <span className="block truncate text-xs text-muted-foreground">
                                {resolveFrameworkLabel(frameworkSlug)}
                            </span>
                        </div>
                    </div>

                    {isRunning ? (
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
                            <span className="relative flex size-2">
                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
                            </span>
                            Running
                        </span>
                    ) : isBusy ? (
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-600 ring-1 ring-amber-500/20 dark:text-amber-400">
                            <RotateCw className="size-3 animate-spin" />
                            {statusLabel}
                        </span>
                    ) : (
                        <StatusPill tone={statusTone} className="shrink-0">
                            {statusLabel}
                        </StatusPill>
                    )}
                </div>

                {/* Host Preview Strip */}
                {effectiveHost ? (
                    <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2 ring-1 ring-border/60 transition group-hover:bg-muted/80">
                        <div className="flex min-w-0 items-center gap-2 truncate font-mono text-xs font-medium text-foreground">
                            <Globe className="size-3.5 shrink-0 text-primary" />
                            <a
                                href={`https://${effectiveHost}`}
                                target="_blank"
                                rel="noreferrer"
                                className="truncate hover:text-primary hover:underline"
                                title={`Open https://${effectiveHost}`}
                            >
                                https://{effectiveHost}
                            </a>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                            <QrCodePopover
                                url={`https://${effectiveHost}`}
                                title={project.name}
                                description="Scan with your phone to preview your project"
                            />
                            <a
                                href={`https://${effectiveHost}`}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded p-1 text-muted-foreground transition hover:bg-card hover:text-foreground"
                                title="Open in browser"
                            >
                                <ExternalLink className="size-3.5" />
                            </a>
                        </div>
                    </div>
                ) : null}

                {/* Path */}
                <div className="mt-3 flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground">
                    <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate" title={project.path}>
                        {folderName(project.path)}
                    </span>
                    <CopyButton
                        value={project.path}
                        label=""
                        copiedLabel=""
                        size="xs"
                        variant="ghost"
                        className="h-5 w-5 shrink-0 p-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground"
                        title="Copy path"
                    />
                </div>

                {/* Git remote */}
                {project.git?.repoSlug && (
                    <div className="mt-2.5 flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground">
                        <GitBranch className="size-3.5 shrink-0 text-muted-foreground" />
                        {gitWebHost(project.git) ? (
                            <a
                                href={`https://${gitWebHost(project.git)}/${project.git.repoSlug}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="truncate hover:text-primary hover:underline"
                                title={`Open ${gitWebHost(project.git)}/${project.git.repoSlug}`}
                            >
                                {project.git.repoSlug}
                            </a>
                        ) : (
                            <span
                                className="truncate"
                                title={project.git.repoSlug}
                            >
                                {project.git.repoSlug}
                            </span>
                        )}
                    </div>
                )}

                {/* Server info if assigned */}
                {(project.serverName || project.serverIp) && (
                    <div className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <ProviderLogo
                            provider={project.serverProvider}
                            size="xs"
                            className="size-4 shrink-0 rounded p-0.5 [&_svg]:size-2.5"
                        />
                        <Link
                            href={
                                showServer(
                                    project.serverName ??
                                        project.serverIp ??
                                        '',
                                ).url
                            }
                            className="truncate font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
                            title={
                                project.serverName
                                    ? `Server: ${project.serverName}`
                                    : `Server: ${project.serverIp}`
                            }
                        >
                            {project.serverName ?? project.serverIp}
                        </Link>
                    </div>
                )}

                {/* Backing Services Chips */}
                {(project.database ||
                    project.cacheDriver ||
                    project.objectStorage) && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        {project.database && (
                            <span
                                className="inline-flex items-center gap-1 rounded-md bg-muted/50 px-2 py-0.5 text-xs font-medium text-muted-foreground capitalize ring-1 ring-border/50"
                                title={`Database: ${project.database}`}
                            >
                                <Database className="size-3 text-muted-foreground" />
                                {project.database}
                            </span>
                        )}
                        {project.cacheDriver && (
                            <span
                                className="inline-flex items-center gap-1 rounded-md bg-muted/50 px-2 py-0.5 text-xs font-medium text-muted-foreground capitalize ring-1 ring-border/50"
                                title={`Cache: ${project.cacheDriver}`}
                            >
                                <Zap className="size-3 text-muted-foreground" />
                                {project.cacheDriver}
                            </span>
                        )}
                        {project.objectStorage && (
                            <span
                                className="inline-flex items-center gap-1 rounded-md bg-muted/50 px-2 py-0.5 text-xs font-medium text-muted-foreground capitalize ring-1 ring-border/50"
                                title={`Storage: ${project.objectStorage}`}
                            >
                                <HardDrive className="size-3 text-muted-foreground" />
                                {project.objectStorage}
                            </span>
                        )}
                    </div>
                )}
            </div>

            {/* Footer: Quick Actions + Group Button + Manage Link */}
            <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3">
                <div className="flex items-center gap-1.5">
                    {project.exists && project.initialized ? (
                        <ProjectActions project={project} compact />
                    ) : (
                        <span className="text-xs text-muted-foreground">
                            {!project.exists
                                ? 'Folder missing'
                                : 'Setup needed'}
                        </span>
                    )}
                    {project.exists && (
                        <EditorMenu
                            project={project}
                            editors={editors}
                            defaultEditor={defaultEditor}
                            compact
                            align="left"
                        />
                    )}
                    {onUpdateGroup ? (
                        <ProjectGroupCombobox
                            project={project}
                            existingGroups={existingGroups}
                            onAssign={onUpdateGroup}
                            variant="icon"
                            align="left"
                        />
                    ) : onOpenGroupModal ? (
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onOpenGroupModal(project);
                            }}
                            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted/50 hover:text-foreground"
                            title={
                                project.group
                                    ? `Group: ${project.group} (Click to change)`
                                    : 'Assign to project group'
                            }
                        >
                            <FolderTree className="size-3.5" />
                        </button>
                    ) : null}
                </div>
                <Link
                    href={show(project.id).url}
                    className="ml-auto inline-flex shrink-0 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                    aria-label={`Open ${project.name}`}
                >
                    <ChevronRight className="size-4" />
                </Link>
            </div>
        </div>
    );
}

function BoxProjectCard({
    box,
    project,
}: {
    box: string;
    project: DevBoxProject;
}) {
    const isRunning = project.local === 'running';
    const frameworkSlug = project.framework ?? 'code';
    const host = project.environments?.[0]?.host;

    return (
        <div className="group relative flex flex-col justify-between rounded-xl bg-card p-5 shadow-2xs ring-1 ring-border transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:ring-border">
            <div>
                {/* Header: Framework Logo, Project Name, and Status */}
                <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted/60 p-2 shadow-2xs ring-1 ring-border/60 transition-transform group-hover:scale-105">
                            <FrameworkLogo slug={frameworkSlug} size="md" />
                        </div>
                        <div className="min-w-0">
                            <Link
                                href={
                                    showBoxProject({
                                        box,
                                        project: project.name,
                                    }).url
                                }
                                className="block truncate text-base font-semibold text-foreground transition-colors group-hover:text-primary"
                            >
                                {project.name}
                            </Link>
                            <span className="block truncate text-xs text-muted-foreground">
                                {resolveFrameworkLabel(frameworkSlug)}
                            </span>
                        </div>
                    </div>

                    {isRunning ? (
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
                            <span className="relative flex size-2">
                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
                            </span>
                            Running
                        </span>
                    ) : (
                        <StatusPill tone="muted" className="shrink-0">
                            Stopped
                        </StatusPill>
                    )}
                </div>

                {/* Host Preview Strip */}
                {host ? (
                    <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2 ring-1 ring-border/60 transition group-hover:bg-muted/80">
                        <div className="flex min-w-0 items-center gap-2 truncate font-mono text-xs font-medium text-foreground">
                            <Globe className="size-3.5 shrink-0 text-primary" />
                            <a
                                href={`https://${host}`}
                                target="_blank"
                                rel="noreferrer"
                                className="truncate hover:text-primary hover:underline"
                                title={`Open https://${host}`}
                            >
                                https://{host}
                            </a>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                            <QrCodePopover
                                url={`https://${host}`}
                                title={project.name}
                                description="Scan with your phone to preview your project"
                            />
                            <a
                                href={`https://${host}`}
                                target="_blank"
                                rel="noreferrer"
                                className="rounded p-1 text-muted-foreground transition hover:bg-card hover:text-foreground"
                                title="Open in browser"
                            >
                                <ExternalLink className="size-3.5" />
                            </a>
                        </div>
                    </div>
                ) : null}

                {/* Path and Dev Box info */}
                <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5 truncate font-mono text-xs text-muted-foreground">
                        <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate" title={project.path}>
                            {project.path}
                        </span>
                        <CopyButton
                            value={project.path}
                            label=""
                            copiedLabel=""
                            size="xs"
                            variant="ghost"
                            className="h-5 w-5 shrink-0 p-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground"
                            title="Copy path"
                        />
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 font-mono text-xs text-muted-foreground ring-1 ring-border/50">
                        <Server className="size-2.5 text-muted-foreground" />
                        <span>{box}</span>
                    </span>
                </div>
            </div>

            {/* Footer: Quick Actions + Manage Link */}
            <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3">
                <BoxProjectActions box={box} project={project} compact />
                <Link
                    href={
                        showBoxProject({
                            box,
                            project: project.name,
                        }).url
                    }
                    className="ml-auto inline-flex shrink-0 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                    aria-label={`Open ${project.name}`}
                >
                    <ChevronRight className="size-4" />
                </Link>
            </div>
        </div>
    );
}

/** The web host of a project's repository, from its matching remote or the remote URL. */
function gitWebHost(git: {
    remote: string | null;
    repoSlug: string | null;
    remotes?: { host: string; repoSlug: string }[];
}): string | null {
    const match = git.remotes?.find((r) => r.repoSlug === git.repoSlug);
    if (match?.host) {
        return match.host;
    }

    const host = git.remote?.match(
        /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^:/]+)/i,
    )?.[1];

    return host ?? null;
}

/** The last segment of a folder path; the full path stays in the tooltip. */
function folderName(path: string): string {
    return path.replace(/\/+$/, '').split('/').pop() || path;
}
