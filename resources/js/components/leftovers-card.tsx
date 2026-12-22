import { router } from '@inertiajs/react';
import { Brush, PackageX } from 'lucide-react';
import { useState } from 'react';

import Button from '@/components/button';
import Card from '@/components/card';
import ConfirmModal from '@/components/confirm-modal';
import { clean } from '@/routes/servers/leftovers';

export type LeftoversReport = {
    namespaces: {
        name: string;
        state: 'empty' | 'idle' | 'data';
        removable: boolean;
        contents: string[];
    }[];
    pods: {
        namespace: string;
        name: string;
        phase: string;
        reason: string | null;
        age_hours: number;
    }[];
};

const STATES = {
    empty: 'Empty, can be removed',
    idle: 'Settings left (kept)',
    data: 'Holds data (never removed)',
} as const;

/**
 * Namespaces nothing runs in and finished pods left behind (`cluster:tidy`). Clean up removes the
 * empty namespaces and the pods; namespaces with settings or a volume stay.
 */
export default function LeftoversCard({
    serverName,
    report,
}: {
    serverName: string;
    report: LeftoversReport | null | undefined;
}) {
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [cleaning, setCleaning] = useState(false);

    const namespaces = report?.namespaces ?? [];
    const pods = report?.pods ?? [];
    const removable = namespaces.filter((namespace) => namespace.removable);
    const somethingToClean = removable.length > 0 || pods.length > 0;

    const confirm = () => {
        setConfirmOpen(false);
        setCleaning(true);
        router.post(
            clean(serverName).url,
            {},
            { onFinish: () => setCleaning(false) },
        );
    };

    return (
        <Card
            label="Leftovers"
            action={
                somethingToClean ? (
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={cleaning}
                        onClick={() => setConfirmOpen(true)}
                    >
                        <Brush className="size-3.5" />
                        <span>{cleaning ? 'Cleaning up…' : 'Clean up'}</span>
                    </Button>
                ) : null
            }
        >
            {report === null || report === undefined ? (
                <p className="py-3 text-sm text-muted-foreground">
                    Couldn't check this server for leftovers.
                </p>
            ) : namespaces.length === 0 && pods.length === 0 ? (
                <p className="py-3 text-sm text-muted-foreground">
                    Nothing left behind: every namespace is in use.
                </p>
            ) : (
                <div className="flex flex-col gap-2 py-2 text-sm">
                    {namespaces.map((namespace) => (
                        <div
                            key={namespace.name}
                            className="flex flex-wrap items-baseline justify-between gap-x-3"
                        >
                            <span className="font-mono text-xs text-foreground">
                                {namespace.name}
                            </span>
                            <span className="text-xs text-muted-foreground">
                                {STATES[namespace.state]}
                                {namespace.contents.length > 0
                                    ? ` · ${namespace.contents.join(', ')}`
                                    : ''}
                            </span>
                        </div>
                    ))}
                    {pods.length > 0 ? (
                        <p className="text-xs text-muted-foreground">
                            {pods.length} finished{' '}
                            {pods.length === 1 ? 'pod' : 'pods'} older than a
                            day in{' '}
                            {Array.from(
                                new Set(pods.map((pod) => pod.namespace)),
                            ).join(', ')}
                            .
                        </p>
                    ) : null}
                </div>
            )}
            <ConfirmModal
                isOpen={confirmOpen}
                onClose={() => setConfirmOpen(false)}
                onConfirm={confirm}
                title="Clean up leftovers?"
                description={
                    <>
                        On <strong>{serverName}</strong>, remove{' '}
                        {removable.length > 0 ? (
                            <>
                                the empty{' '}
                                {removable.length === 1
                                    ? 'namespace'
                                    : 'namespaces'}{' '}
                                <span className="font-mono text-foreground">
                                    {removable
                                        .map((namespace) => namespace.name)
                                        .join(', ')}
                                </span>{' '}
                                and{' '}
                            </>
                        ) : null}
                        {pods.length} finished{' '}
                        {pods.length === 1 ? 'pod' : 'pods'}.
                    </>
                }
                notice="Each namespace is checked again first; one that holds anything more than access grants is kept. Namespaces with settings or data are never removed."
                confirmLabel="Clean Up"
                tone="warn"
                icon={<PackageX className="size-5" />}
                confirmIcon={<Brush className="size-3.5" />}
            />
        </Card>
    );
}
