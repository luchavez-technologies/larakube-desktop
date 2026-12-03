import { useState, useEffect } from 'react';
import { Check, FolderTree, FolderMinus, X, XCircle } from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import type { Project } from '@/types/larakube';

export default function AssignGroupModal({
    project,
    isOpen,
    onClose,
    existingGroups,
    onAssign,
}: {
    project: Project | null;
    isOpen: boolean;
    onClose: () => void;
    existingGroups: string[];
    onAssign: (projectId: number, group: string | null) => void;
}) {
    const [groupName, setGroupName] = useState('');

    useEffect(() => {
        if (project) {
            setGroupName(project.group ?? '');
        }
    }, [project]);

    if (!isOpen || !project) return null;

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = groupName.trim();
        onAssign(project.id, trimmed ? trimmed : null);
        onClose();
    };

    const handleSelectExisting = (group: string) => {
        onAssign(project.id, group);
        onClose();
    };

    const handleRemoveFromGroup = () => {
        onAssign(project.id, null);
        onClose();
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
            onClick={onClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                className="w-full max-w-md animate-in rounded-xl bg-card p-6 shadow-xl ring-1 ring-border duration-150 zoom-in-95 fade-in"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between border-b border-border/60 pb-3">
                    <div className="flex items-center gap-2.5">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
                            <FolderTree className="size-4.5" />
                        </div>
                        <div>
                            <h3 className="text-base font-semibold text-foreground">
                                Organize Codebase
                            </h3>
                            <p className="text-xs text-muted-foreground">
                                {project.name}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1 text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="mt-4 space-y-4">
                    {/* Existing Groups Picker */}
                    {existingGroups.length > 0 && (
                        <div>
                            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                                Assign to existing group:
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {existingGroups.map((group) => {
                                    const isCurrent = project.group === group;
                                    return (
                                        <button
                                            key={group}
                                            type="button"
                                            onClick={() =>
                                                handleSelectExisting(group)
                                            }
                                            className={
                                                isCurrent
                                                    ? 'inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-xs'
                                                    : 'inline-flex items-center gap-1.5 rounded-lg bg-muted/50 px-3 py-1.5 text-xs font-medium text-foreground ring-1 ring-border/60 transition hover:bg-card hover:ring-primary/50'
                                            }
                                        >
                                            <FolderTree className="size-3.5" />
                                            <span>{group}</span>
                                            {isCurrent && (
                                                <Check className="size-3" />
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* New / Custom Group Input */}
                    <div>
                        <label
                            htmlFor="group-input"
                            className="mb-1.5 block text-xs font-medium text-muted-foreground"
                        >
                            {existingGroups.length > 0
                                ? 'Or enter a group name:'
                                : 'Enter project group name (e.g. Shop, Portal):'}
                        </label>
                        <div className="relative">
                            <input
                                id="group-input"
                                type="text"
                                value={groupName}
                                onChange={(e) => setGroupName(e.target.value)}
                                placeholder="e.g. Acme Shop"
                                autoFocus
                                className="h-9 w-full rounded-xl bg-muted/50 px-3 text-sm text-foreground ring-1 ring-border transition outline-none focus:ring-2 focus:ring-primary"
                            />
                        </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="flex items-center justify-between pt-2">
                        {project.group ? (
                            <button
                                type="button"
                                onClick={handleRemoveFromGroup}
                                className={buttonClass('danger', 'sm')}
                            >
                                <FolderMinus className="size-3.5" />
                                <span>Remove from group</span>
                            </button>
                        ) : (
                            <div />
                        )}

                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className={buttonClass('secondary', 'sm')}
                            >
                                <XCircle className="size-3.5" />
                                <span>Cancel</span>
                            </button>
                            <Button type="submit" variant="primary" size="sm">
                                <Check className="size-3.5" />
                                <span>Save</span>
                            </Button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
