import { useState, type FormEvent } from 'react';
import {
    Deferred,
    Head,
    Link,
    router,
    useForm,
    usePoll,
} from '@inertiajs/react';
import { ExternalLink, Pause, Play, Plus, Trash2 } from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import Card from '@/components/card';
import ConfirmModal from '@/components/confirm-modal';
import CopyButton from '@/components/copy-button';
import { ListRow, TwoLine } from '@/components/list-row';
import PageHeader from '@/components/page-header';
import Redactable from '@/components/redactable';
import SelectMenu from '@/components/select-menu';
import StatusPill from '@/components/status-pill';
import type { Tone } from '@/components/status-pill';
import { ExternalLinkButton } from '@/lib/open-external';
import { create as createServer } from '@/routes/servers';
import {
    destroy,
    index,
    open as openEditor,
    resume,
    store,
    suspend,
} from '@/routes/workspaces';

type ServerOption = {
    name: string;
    kind: string;
    ip: string | null;
    bindings: string[];
};
type DevPort = { name: string; port: number };
type Options = {
    sizes: { value: string; label: string }[];
    runtimes: {
        value: string;
        label: string;
        versions: string[];
        defaultVersion: string;
    }[];
    frameworks: {
        value: string;
        label: string;
        runtime: string;
        available: boolean;
        devCommand: string;
        devPorts: DevPort[];
    }[];
    defaultSize: string;
    defaultFramework: string;
    defaultBranch: string;
};
type Workspace = {
    name: string;
    repo: string;
    branch: string;
    size: string;
    framework: string;
    runtime: string;
    runtimeVersion: string;
    devCommand: string;
    devPorts: DevPort[];
    status: 'running' | 'suspended' | 'starting';
    publicKey: string;
    password?: string | null;
};

const statusTone: Record<Workspace['status'], [string, Tone]> = {
    running: ['Running', 'ok'],
    starting: ['Starting…', 'busy'],
    suspended: ['Suspended', 'muted'],
};

const inputClass =
    'w-full rounded-lg border border-border bg-card px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary';

export default function Workspaces({
    servers,
    server,
    editor,
    options,
    workspaces,
}: {
    servers: ServerOption[];
    server: string | null;
    editor: {
        workspace: string;
        url: string;
        apps: Record<string, number>;
    } | null;
    options?: Options | null;
    workspaces?: Workspace[] | null;
}) {
    const anyStarting = (workspaces ?? []).some((w) => w.status === 'starting');

    usePoll(
        3000,
        { only: ['workspaces'] },
        { autoStart: anyStarting, keepAlive: false },
    );

    return (
        <>
            <Head title="Workspaces" />
            <PageHeader
                title="Workspaces"
                badge={<StatusPill tone="warn">Experimental</StatusPill>}
                subtitle="A browser editor with your repository, running on your own server. Nothing here is hosted by LaraKube. Experimental: it can change or break between releases."
                actions={
                    servers.length > 0 && (
                        <SelectMenu
                            value={server ?? ''}
                            aria-label="Server"
                            onChange={(value) =>
                                router.get(index().url, { server: value })
                            }
                            options={servers.map((s) => ({
                                value: s.name,
                                label: s.ip ? (
                                    <>
                                        {s.name} (
                                        <Redactable value={s.ip} kind="ip" />)
                                    </>
                                ) : (
                                    s.name
                                ),
                            }))}
                        />
                    )
                }
            />

            {servers.length === 0 ? (
                <div className="rounded-xl bg-card px-8 py-14 text-center ring-1 ring-border ring-inset">
                    <p className="text-lg font-semibold tracking-[-0.015em]">
                        You need a server first
                    </p>
                    <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground">
                        A workspace runs on a server of yours. Prefer a separate
                        one for development, not the one that runs your
                        production apps.
                    </p>
                    <Link
                        href={createServer().url}
                        className={buttonClass('primary', 'md', 'mt-5')}
                    >
                        Create a server
                    </Link>
                </div>
            ) : (
                <div className="space-y-5">
                    {(servers.find((s) => s.name === server)?.bindings.length ??
                        0) > 0 && (
                        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
                            {server} already runs{' '}
                            {servers
                                .find((s) => s.name === server)
                                ?.bindings.join(', ')}
                            . A workspace here shares its memory and disk with
                            it. A separate dev server is safer.
                        </p>
                    )}
                    <Deferred
                        data="options"
                        fallback={<Card label="New workspace">Loading…</Card>}
                    >
                        <NewWorkspace
                            server={server}
                            options={options ?? null}
                        />
                    </Deferred>

                    <Deferred
                        data="workspaces"
                        fallback={
                            <Card label="Workspaces on this server">
                                <p className="text-sm text-muted-foreground">
                                    Asking the server…
                                </p>
                            </Card>
                        }
                    >
                        <Card label="Workspaces on this server">
                            {workspaces == null ? (
                                <p className="text-sm text-muted-foreground">
                                    This server did not answer. Check that it is
                                    running, then reload.
                                </p>
                            ) : workspaces.length === 0 ? (
                                <p className="text-sm text-muted-foreground">
                                    None yet. Create one above.
                                </p>
                            ) : (
                                workspaces.map((workspace) => (
                                    <WorkspaceRow
                                        key={workspace.name}
                                        workspace={workspace}
                                        server={server}
                                        editor={
                                            editor?.workspace === workspace.name
                                                ? editor
                                                : null
                                        }
                                    />
                                ))
                            )}
                        </Card>
                    </Deferred>
                </div>
            )}
        </>
    );
}

function NewWorkspace({
    server,
    options,
}: {
    server: string | null;
    options: Options | null;
}) {
    const form = useForm({
        server: server ?? '',
        name: '',
        repo: '',
        branch: options?.defaultBranch ?? 'main',
        size: options?.defaultSize ?? '',
        framework: options?.defaultFramework ?? 'laravel',
        runtimeVersion: '',
    });
    const framework = options?.frameworks.find(
        (f) => f.value === form.data.framework,
    );
    const runtime = options?.runtimes.find(
        (r) => r.value === framework?.runtime,
    );

    function submit(event: FormEvent) {
        event.preventDefault();
        form.transform((data) => ({ ...data, server: server ?? '' }));
        form.post(store().url);
    }

    return (
        <Card label="New workspace">
            <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                    <span className="mb-1 block text-xs font-medium text-muted-foreground">
                        Name
                    </span>
                    <input
                        value={form.data.name}
                        onChange={(e) => form.setData('name', e.target.value)}
                        placeholder="my-app"
                        className={inputClass}
                    />
                    {form.errors.name && (
                        <span className="text-xs text-destructive">
                            Lowercase letters, digits and dashes.
                        </span>
                    )}
                </label>
                <label className="block">
                    <span className="mb-1 block text-xs font-medium text-muted-foreground">
                        Repository
                    </span>
                    <input
                        value={form.data.repo}
                        onChange={(e) => form.setData('repo', e.target.value)}
                        placeholder="https://github.com/you/app"
                        className={inputClass}
                    />
                    {form.errors.repo && (
                        <span className="text-xs text-destructive">
                            Use an https://, git@ or ssh:// repository address.
                            A server of your own with SSH on another port is
                            ssh://git@host:2222/owner/repo.git.
                        </span>
                    )}
                </label>
                <div className="block">
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Framework
                    </label>
                    <SelectMenu
                        value={form.data.framework}
                        triggerClassName={inputClass}
                        onChange={(value) => {
                            form.setData((data) => ({
                                ...data,
                                framework: value,
                                runtimeVersion: '',
                            }));
                        }}
                        options={(options?.frameworks ?? []).map((f) => ({
                            value: f.value,
                            label: f.available
                                ? f.label
                                : `${f.label} (image not published yet)`,
                            disabled: !f.available,
                        }))}
                    />
                </div>
                <div className="block">
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        {runtime?.label ?? 'Runtime'} version
                    </label>
                    <SelectMenu
                        value={
                            form.data.runtimeVersion ||
                            runtime?.defaultVersion ||
                            ''
                        }
                        triggerClassName={inputClass}
                        onChange={(value) =>
                            form.setData('runtimeVersion', value)
                        }
                        options={(runtime?.versions ?? []).map((version) => ({
                            value: version,
                            label: version,
                        }))}
                    />
                </div>
                <label className="block">
                    <span className="mb-1 block text-xs font-medium text-muted-foreground">
                        Branch to work on
                    </span>
                    <input
                        value={form.data.branch}
                        onChange={(e) => form.setData('branch', e.target.value)}
                        className={inputClass}
                    />
                </label>
                <div className="block">
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Size
                    </label>
                    <SelectMenu
                        value={form.data.size}
                        triggerClassName={inputClass}
                        onChange={(value) => form.setData('size', value)}
                        options={(options?.sizes ?? []).map((size) => ({
                            value: size.value,
                            label: size.label,
                        }))}
                    />
                </div>
                <div className="flex items-center justify-between gap-4 sm:col-span-2">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                        The first one takes a few minutes: LaraKube builds the
                        editor image and sends it to the server. You get a
                        deploy key to add to the repository, so the workspace
                        can clone and push to a branch.
                    </p>
                    <Button
                        type="submit"
                        disabled={
                            form.processing ||
                            !form.data.name ||
                            !form.data.repo
                        }
                    >
                        <Plus className="size-4" />
                        <span>Create workspace</span>
                    </Button>
                </div>
            </form>
        </Card>
    );
}

function WorkspaceRow({
    workspace,
    server,
    editor,
}: {
    workspace: Workspace;
    server: string | null;
    editor: { url: string; apps: Record<string, number> } | null;
}) {
    const editorUrl = editor?.url ?? null;
    const [label, tone] = statusTone[workspace.status];
    const data = { server };
    const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

    return (
        <div className="border-t border-border py-4 first:border-t-0 first:pt-0">
            <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                    <div className="flex items-center gap-2.5">
                        <span className="text-sm font-semibold">
                            {workspace.name}
                        </span>
                        <StatusPill tone={tone}>{label}</StatusPill>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                        {workspace.repo} · {workspace.branch} · {workspace.size}{' '}
                        · {workspace.runtime} {workspace.runtimeVersion}
                    </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    {workspace.status === 'running' &&
                        (editorUrl ? (
                            <ExternalLinkButton
                                url={editorUrl}
                                showIcon
                                className={buttonClass('dark', 'sm')}
                            >
                                <span>Open the editor</span>
                            </ExternalLinkButton>
                        ) : (
                            <Link
                                href={openEditor(workspace.name).url}
                                method="post"
                                data={data}
                                as="button"
                                className={buttonClass('primary', 'sm')}
                            >
                                <ExternalLink className="size-3.5" />
                                <span>Connect</span>
                            </Link>
                        ))}
                    {workspace.status === 'suspended' ? (
                        <Link
                            href={resume(workspace.name).url}
                            method="post"
                            data={data}
                            as="button"
                            className={buttonClass('secondary', 'sm')}
                        >
                            <Play className="size-3.5" />
                            <span>Resume</span>
                        </Link>
                    ) : (
                        <Link
                            href={suspend(workspace.name).url}
                            method="post"
                            data={data}
                            as="button"
                            className={buttonClass('secondary', 'sm')}
                        >
                            <Pause className="size-3.5" />
                            <span>Suspend</span>
                        </Link>
                    )}
                    <Button
                        variant="danger"
                        size="sm"
                        onClick={() => setConfirmDeleteOpen(true)}
                    >
                        <Trash2 className="size-3.5" />
                        <span>Delete</span>
                    </Button>
                </div>
            </div>
            {editorUrl && (
                <p className="mt-2 text-xs text-muted-foreground">
                    The tunnel to the editor is open at{' '}
                    <span className="font-mono">{editorUrl}</span>. It closes
                    when you stop it in Activity.
                </p>
            )}
            {editor && workspace.devPorts.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>Once the app is running, open it here:</span>
                    {workspace.devPorts.map((dev) => {
                        const local = editor.apps[String(dev.port)];

                        return local ? (
                            <ExternalLinkButton
                                key={dev.port}
                                url={`http://127.0.0.1:${local}/`}
                                className={buttonClass('secondary', 'sm')}
                            >
                                <span>
                                    {dev.name} ({local})
                                </span>
                            </ExternalLinkButton>
                        ) : null;
                    })}
                </div>
            )}
            <div className="mt-2">
                {workspace.password && (
                    <ListRow action={<CopyButton value={workspace.password} />}>
                        <TwoLine
                            title="Editor password"
                            detail="Asked for when the editor opens"
                        />
                    </ListRow>
                )}
                <ListRow action={<CopyButton value={workspace.devCommand} />}>
                    <TwoLine
                        title="Start the app"
                        detail={`Run this in the editor's terminal: ${workspace.devCommand}`}
                    />
                </ListRow>
                <ListRow action={<CopyButton value={workspace.publicKey} />}>
                    <TwoLine
                        title="Deploy key"
                        detail="Add it to the repository (Settings, Deploy keys, allow write access) so the workspace can clone and push"
                    />
                </ListRow>
            </div>
            <ConfirmModal
                isOpen={confirmDeleteOpen}
                onClose={() => setConfirmDeleteOpen(false)}
                onConfirm={() => {
                    setConfirmDeleteOpen(false);
                    router.delete(destroy(workspace.name).url, {
                        data,
                    });
                }}
                title={`Delete workspace ${workspace.name}?`}
                description={`This permanently deletes workspace ${workspace.name}.`}
                notice="Any commits or changes that have not been pushed to git will be lost."
                confirmLabel="Delete Workspace"
                tone="danger"
                icon={<Trash2 className="size-5" />}
                confirmIcon={<Trash2 className="size-3.5" />}
            />
        </div>
    );
}
