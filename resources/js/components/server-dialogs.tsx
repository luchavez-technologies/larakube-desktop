import { Form, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    AlertTriangle,
    ArrowUpCircle,
    RotateCw,
    Trash2,
    Unplug,
    Wrench,
    XCircle,
} from 'lucide-react';
import Button from '@/components/button';
import ConfirmModal from '@/components/confirm-modal';
import Redactable from '@/components/redactable';
import SelectMenu from '@/components/select-menu';
import { remove as removeContext } from '@/routes/context';
import { destroy, forget, repair, resize, restart } from '@/routes/servers';
import { isLocalServer } from '@/lib/servers';
import { providerLabels } from '@/types/larakube';
import type { Provider, Server } from '@/types/larakube';

function Shell({
    onClose,
    children,
}: {
    onClose: () => void;
    children: React.ReactNode;
}) {
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    const content = (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6 whitespace-normal"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                className="w-full max-w-[460px] rounded-xl bg-card p-7 break-words whitespace-normal shadow-2xl"
                onClick={(event) => event.stopPropagation()}
            >
                {children}
            </div>
        </div>
    );

    if (typeof document !== 'undefined') {
        return createPortal(content, document.body);
    }

    return content;
}

export function DestroyServerDialog({
    server,
    onClose,
}: {
    server: Server;
    onClose: () => void;
}) {
    const [typed, setTyped] = useState('');
    const provider = providerLabels[server.provider] ?? server.provider;

    return (
        <Shell onClose={onClose}>
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
                Destroy {server.name}?
            </h2>
            <p className="mt-2 text-sm leading-relaxed break-words whitespace-normal text-muted-foreground">
                This deletes the {provider} server
                {server.ip && (
                    <>
                        {' '}
                        <Redactable value={server.ip} kind="ip" />
                    </>
                )}
                , its firewall rules, and every Cluster Tool and app running on
                it. It can't be undone.
            </p>
            <Form action={destroy(server.name)} className="mt-4">
                {({ errors, processing }) => (
                    <>
                        <label className="block">
                            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                Type {server.name} to confirm
                            </span>
                            <input
                                name="confirm"
                                value={typed}
                                onChange={(event) =>
                                    setTyped(event.target.value)
                                }
                                autoFocus
                                autoComplete="off"
                                spellCheck={false}
                                className="w-full rounded-lg border-0 px-3 py-2 font-mono text-sm ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                            />
                            {errors.confirm && (
                                <span className="mt-1 block text-xs text-destructive">
                                    {errors.confirm}
                                </span>
                            )}
                        </label>
                        <div className="mt-5 flex justify-end gap-2.5">
                            <Button variant="secondary" onClick={onClose}>
                                <XCircle className="size-4" />
                                <span>Cancel</span>
                            </Button>
                            <Button
                                type="submit"
                                variant="dangerFill"
                                disabled={typed !== server.name || processing}
                            >
                                <Trash2 className="size-4" />
                                <span>
                                    {processing
                                        ? 'Starting…'
                                        : server.status === 'ready'
                                          ? 'Destroy server'
                                          : 'Destroy leftovers'}
                                </span>
                            </Button>
                        </div>
                    </>
                )}
            </Form>
        </Shell>
    );
}

/**
 * Forget a server LaraKube made without deleting it at the provider: for one that is gone or can't be
 * reached. It says where the server lives, so it can be deleted there by hand.
 */
export function ForgetServerDialog({
    server,
    onClose,
}: {
    server: Server;
    onClose: () => void;
}) {
    const [typed, setTyped] = useState('');
    const provider = providerLabels[server.provider] ?? server.provider;
    const whereItLives = [
        { label: 'Provider', value: provider },
        { label: 'Account', value: server.account, kind: 'account' as const },
        { label: 'Project', value: server.projectId },
        { label: 'Region', value: server.region },
        { label: 'Address', value: server.ip, kind: 'ip' as const },
    ].filter((row) => row.value);

    return (
        <Shell onClose={onClose}>
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">
                Forget {server.name}?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                LaraKube stops tracking this server and removes its saved state,
                SSH key and kubectl context from this computer.
            </p>
            <div className="mt-3 flex gap-2.5 rounded-lg bg-amber-500/10 p-3 text-sm leading-relaxed text-foreground ring-1 ring-amber-500/25">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <div className="min-w-0">
                    <p>
                        Nothing is deleted at {provider}. If the server still
                        exists, it keeps running and billing until you delete it
                        there.
                    </p>
                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                        {whereItLives.map((row) => (
                            <div key={row.label} className="contents">
                                <dt className="text-muted-foreground">
                                    {row.label}
                                </dt>
                                <dd className="min-w-0 truncate font-mono">
                                    {row.kind ? (
                                        <Redactable
                                            value={row.value as string}
                                            kind={row.kind}
                                        />
                                    ) : (
                                        row.value
                                    )}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </div>
            </div>
            <Form action={forget(server.name)} className="mt-4">
                {({ errors, processing }) => (
                    <>
                        <label className="block">
                            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                Type {server.name} to confirm
                            </span>
                            <input
                                name="confirm"
                                value={typed}
                                onChange={(event) =>
                                    setTyped(event.target.value)
                                }
                                autoFocus
                                autoComplete="off"
                                spellCheck={false}
                                className="w-full rounded-lg border-0 px-3 py-2 font-mono text-sm ring-1 ring-border outline-none focus:ring-2 focus:ring-primary"
                            />
                            {errors.confirm && (
                                <span className="mt-1 block text-xs text-destructive">
                                    {errors.confirm}
                                </span>
                            )}
                        </label>
                        <div className="mt-5 flex justify-end gap-2.5">
                            <Button variant="secondary" onClick={onClose}>
                                <XCircle className="size-4" />
                                <span>Cancel</span>
                            </Button>
                            <Button
                                type="submit"
                                disabled={typed !== server.name || processing}
                            >
                                <Unplug className="size-4" />
                                <span>
                                    {processing ? 'Starting…' : 'Forget server'}
                                </span>
                            </Button>
                        </div>
                    </>
                )}
            </Form>
        </Shell>
    );
}

export function RestartServerDialog({
    server,
    onClose,
}: {
    server: Server;
    onClose: () => void;
}) {
    return (
        <Shell onClose={onClose}>
            <h2 className="text-xl font-semibold tracking-[-0.02em]">
                Restart {server.name}?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                LaraKube reboots the server over SSH and waits until it is
                serving again. Everything on it is unavailable for a minute or
                two, then comes back on its own.
            </p>
            <Form
                action={restart(server.name)}
                className="mt-5 flex justify-end gap-2.5"
            >
                {({ processing }) => (
                    <>
                        <Button variant="secondary" onClick={onClose}>
                            <XCircle className="size-4" />
                            <span>Cancel</span>
                        </Button>
                        <Button type="submit" disabled={processing}>
                            <RotateCw className="size-4" />
                            <span>
                                {processing ? 'Starting…' : 'Restart server'}
                            </span>
                        </Button>
                    </>
                )}
            </Form>
        </Shell>
    );
}

export function RepairServerDialog({
    server,
    onClose,
}: {
    server: Server;
    onClose: () => void;
}) {
    return (
        <Shell onClose={onClose}>
            <h2 className="text-xl font-semibold tracking-[-0.02em]">
                Repair {server.name}?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                LaraKube re-hardens the server, reinstalls k3s, re-syncs the
                kubeconfig, and redeploys Traefik if it's missing — over SSH,
                without destroying the server. Anything already fine is left
                alone, so this is safe to run even if nothing turns out to be
                wrong.
            </p>
            <Form
                action={repair(server.name)}
                className="mt-5 flex justify-end gap-2.5"
            >
                {({ processing }) => (
                    <>
                        <Button variant="secondary" onClick={onClose}>
                            <XCircle className="size-4" />
                            <span>Cancel</span>
                        </Button>
                        <Button type="submit" disabled={processing}>
                            <Wrench className="size-4" />
                            <span>
                                {processing ? 'Starting…' : 'Repair server'}
                            </span>
                        </Button>
                    </>
                )}
            </Form>
        </Shell>
    );
}

export function ResizeServerDialog({
    server,
    providers,
    onClose,
}: {
    server: Server;
    providers?: Provider[] | null;
    onClose: () => void;
}) {
    const provider = providers?.find((p) => p.slug === server.provider);
    const [size, setSize] = useState(provider?.defaultVpsSize ?? '');

    return (
        <Shell onClose={onClose}>
            <h2 className="text-xl font-semibold tracking-[-0.02em]">
                Resize {server.name}?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Changes the server's CPU and RAM live through your provider.
                Many providers reboot the server to apply it — LaraKube waits
                until it's serving again before finishing.
            </p>
            {!provider ? (
                <p className="mt-4 text-sm text-muted-foreground">
                    Loading available sizes…
                </p>
            ) : (
                <div className="mt-4">
                    <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                        New size
                    </span>
                    <SelectMenu
                        value={size}
                        onChange={setSize}
                        options={provider.vpsSizes}
                        accent="servers"
                    />
                </div>
            )}
            <Form
                action={resize(server.name)}
                transform={(data) => ({ ...data, size })}
                className="mt-5 flex justify-end gap-2.5"
            >
                {({ processing }) => (
                    <>
                        <Button variant="secondary" onClick={onClose}>
                            <XCircle className="size-4" />
                            <span>Cancel</span>
                        </Button>
                        <Button
                            type="submit"
                            disabled={processing || !provider || !size}
                        >
                            <ArrowUpCircle className="size-4" />
                            <span>
                                {processing ? 'Starting…' : 'Resize server'}
                            </span>
                        </Button>
                    </>
                )}
            </Form>
        </Shell>
    );
}

export function RemoveContextDialog({
    server,
    onClose,
}: {
    server: Server;
    onClose: () => void;
}) {
    return (
        <Shell onClose={onClose}>
            <h2 className="text-xl font-semibold tracking-[-0.02em]">
                Remove {server.name}?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                This cluster does not answer any more. Removing it only deletes
                its entry (the context, cluster and user) from your{' '}
                <code className="font-mono text-foreground">
                    ~/.kube/config
                </code>
                . Nothing is deleted on any server.
            </p>
            <Form
                action={removeContext()}
                className="mt-5 flex justify-end gap-2.5"
            >
                {({ processing }) => (
                    <>
                        <input
                            type="hidden"
                            name="context"
                            value={server.context ?? server.name}
                        />
                        <Button variant="secondary" onClick={onClose}>
                            <XCircle className="size-4" />
                            <span>Cancel</span>
                        </Button>
                        <Button
                            type="submit"
                            variant="dangerFill"
                            disabled={processing}
                        >
                            <Unplug className="size-4" />
                            <span>
                                {processing
                                    ? 'Starting…'
                                    : 'Remove from kubeconfig'}
                            </span>
                        </Button>
                    </>
                )}
            </Form>
        </Shell>
    );
}

/**
 * What can be done to a server from the list. Only a server LaraKube made
 * can be restarted or destroyed, and forgotten once it no longer answers; a
 * discovered one can only be removed, and only once it no longer answers.
 */
export function ServerActions({
    server,
    reachable,
}: {
    server: Server;
    reachable?: boolean;
}) {
    const [dialog, setDialog] = useState<
        'restart' | 'destroy' | 'forget' | 'remove' | 'setup' | null
    >(null);
    const made = server.kind !== 'discovered';
    const canRestart =
        made && server.kind === 'vps' && server.status === 'ready';
    const stale = !made && reachable === false;
    // A server LaraKube made that stopped answering, or whose create never finished, can be let go of
    // without deleting anything at the provider: the way out when Destroy can't read its state.
    const forgettable =
        made &&
        (reachable === false ||
            server.status === 'failed' ||
            server.status === 'incomplete' ||
            server.status === 'unfinished');
    // A discovered cluster LaraKube found but never provisioned — typically
    // an existing OrbStack/Docker Desktop install with no Traefik on it yet.
    // KubeconfigDiscovery reports this as 'incomplete', the same status a
    // half-finished cloud create uses.
    const needsSetup =
        !made &&
        !stale &&
        isLocalServer(server) &&
        server.status === 'incomplete';

    const setUp = () => {
        setDialog('setup');
    };

    const confirmSetUp = () => {
        setDialog(null);
        router.post('/setup/local');
    };

    if (!made && !stale && !needsSetup) {
        return null;
    }

    const small =
        'inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium ring-1 ring-inset transition';

    return (
        <>
            <div
                className="flex items-center gap-1"
                role="group"
                aria-label={`Quick actions for ${server.name}`}
            >
                {needsSetup && (
                    <button
                        type="button"
                        onClick={setUp}
                        title="Set up: add Traefik ingress and local DNS so LaraKube can deploy onto this cluster"
                        className={`${small} text-muted-foreground ring-border hover:bg-muted/50 hover:text-foreground`}
                    >
                        <Wrench className="size-3.5" />
                        <span>Set up</span>
                    </button>
                )}
                {canRestart && (
                    <button
                        type="button"
                        onClick={() => setDialog('restart')}
                        title="Restart: reboot the server"
                        className={`${small} text-muted-foreground ring-border hover:bg-muted/50 hover:text-foreground`}
                    >
                        <RotateCw className="size-3.5" />
                        <span>Restart</span>
                    </button>
                )}
                {forgettable && (
                    <button
                        type="button"
                        onClick={() => setDialog('forget')}
                        title="Forget: stop tracking this server without deleting anything at the provider"
                        className={`${small} text-muted-foreground ring-border hover:bg-muted/50 hover:text-foreground`}
                    >
                        <Unplug className="size-3.5" />
                        <span>Forget</span>
                    </button>
                )}
                {made && (
                    <button
                        type="button"
                        onClick={() => setDialog('destroy')}
                        title={
                            server.status === 'ready'
                                ? 'Destroy: delete the server and everything on it'
                                : 'Destroy what was left over'
                        }
                        className={`${small} text-destructive ring-destructive/30 hover:bg-destructive/10`}
                    >
                        <Trash2 className="size-3.5" />
                        <span>
                            {server.status === 'ready'
                                ? 'Destroy'
                                : 'Destroy leftovers'}
                        </span>
                    </button>
                )}
                {stale && (
                    <button
                        type="button"
                        onClick={() => setDialog('remove')}
                        title="Remove this unreachable cluster from your kubeconfig"
                        className={`${small} text-destructive ring-destructive/30 hover:bg-destructive/10`}
                    >
                        <Unplug className="size-3.5" />
                        <span>Remove</span>
                    </button>
                )}
            </div>
            {dialog === 'restart' && (
                <RestartServerDialog
                    server={server}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog === 'destroy' && (
                <DestroyServerDialog
                    server={server}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog === 'forget' && (
                <ForgetServerDialog
                    server={server}
                    onClose={() => setDialog(null)}
                />
            )}
            {dialog === 'remove' && (
                <RemoveContextDialog
                    server={server}
                    onClose={() => setDialog(null)}
                />
            )}
            <ConfirmModal
                isOpen={dialog === 'setup'}
                onClose={() => setDialog(null)}
                onConfirm={confirmSetUp}
                title={`Set up ${server.name} for LaraKube?`}
                description={`This sets up ${server.name} (already running) with Traefik ingress and local DNS. Nothing about ${server.name} itself is reinstalled or reconfigured.`}
                notice="It needs administrator access for a few minutes: LaraKube Desktop allows it only while the setup runs, then removes it."
                confirmLabel="Continue Setup"
                tone="warn"
                icon={<Wrench className="size-5" />}
                confirmIcon={<Wrench className="size-3.5" />}
            />
        </>
    );
}
