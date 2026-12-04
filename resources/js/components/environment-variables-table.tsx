import {
    type KeyboardEvent as ReactKeyboardEvent,
    useEffect,
    useRef,
    useState,
} from 'react';
import {
    Globe,
    Lock,
    MoreHorizontal,
    Package,
    Plus,
    RotateCcw,
    RotateCw,
    Search,
    Server,
    ShieldCheck,
    Trash2,
    X,
} from 'lucide-react';
import Button from '@/components/button';
import InfoTooltip from '@/components/info-tooltip';
import StatusPill from '@/components/status-pill';
import { cn } from '@/lib/utils';

export type EnvKeyClassification = {
    owner: 'managed' | 'app';
    managed: boolean;
    secret: boolean;
    build: boolean;
    reason: string;
};

export type EnvMarkAction =
    | 'secret'
    | 'setting'
    | 'build'
    | 'setting-build'
    | 'runtime'
    | 'reset';

export type EnvTableRow = {
    key: string;
    value: string | null;
    isSecret: boolean;
    owner?: 'managed' | 'app';
    build?: boolean;
    reason?: string;
    status?: string;
    isExcluded?: boolean;
    clusterValue?: string | null;
};

export type DraftEnvRow = {
    id: string;
    key: string;
    value: string;
    isSecret: boolean;
    build?: boolean;
    owner?: 'managed' | 'app';
    reason?: string;
    secretTouched?: boolean;
};

export type StagedEnvChange = {
    value: string | null;
    isSecret: boolean;
};

let draftCounter = 0;

export function createDraftRow(
    overrides: Partial<DraftEnvRow> = {},
): DraftEnvRow {
    draftCounter += 1;

    return {
        id: `draft-${draftCounter}`,
        key: '',
        value: '',
        isSecret: false,
        secretTouched: false,
        ...overrides,
    };
}

export function normalizeEnvKey(raw: string): string {
    return raw.trim().toUpperCase().replace(/\s+/g, '_');
}

/**
 * Parse `KEY=value` lines from pasted `.env` content, ignoring blank lines,
 * comments, optional `export ` prefixes, and matching surrounding quotes.
 */
export function parseDotenv(
    text: string,
): Array<{ key: string; value: string }> {
    const entries: Array<{ key: string; value: string }> = [];

    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim().replace(/^export\s+/, '');
        const equals = line.indexOf('=');
        if (line === '' || line.startsWith('#') || equals <= 0) {
            continue;
        }

        const rawKey = line.slice(0, equals).trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(rawKey)) {
            continue;
        }

        const key = normalizeEnvKey(rawKey);
        let value = line.slice(equals + 1).trim();
        if (
            value.length >= 2 &&
            ((value.startsWith('"') && value.endsWith('"')) ||
                (value.startsWith("'") && value.endsWith("'")))
        ) {
            value = value.slice(1, -1);
        }

        if (key !== '') {
            entries.push({
                key,
                value,
            });
        }
    }

    return entries;
}

const FALLBACK_BLANK_ROW: DraftEnvRow = {
    id: 'draft-initial',
    key: '',
    value: '',
    isSecret: false,
    secretTouched: false,
};

function ensureTrailingBlank(rows: DraftEnvRow[]): DraftEnvRow[] {
    if (rows.length === 0) {
        return [createDraftRow()];
    }

    const last = rows[rows.length - 1];
    if (last.key.trim() !== '' || last.value !== '') {
        return [...rows, createDraftRow()];
    }

    return rows;
}

function isDriftStatus(
    status?: string,
    isSecret = false,
    isLocalEnv = false,
    isStaticSite = false,
): boolean {
    if (
        (isLocalEnv && (!isSecret || isStaticSite)) ||
        (!isLocalEnv && isStaticSite)
    ) {
        if (status === 'only_local' || status === 'only local') {
            return false;
        }
    }

    return (
        status === 'drift' ||
        status === 'only_local' ||
        status === 'only local' ||
        status === 'only_cluster' ||
        status === 'only cluster'
    );
}

function renderStatusBadge(
    status?: string,
    isStagedEdit = false,
    isDeleted = false,
    row?: EnvTableRow,
    isLocalEnv = false,
    isStaticSite = false,
) {
    if (isDeleted) {
        return (
            <InfoTooltip trigger={<StatusPill tone="bad">Removing</StatusPill>}>
                Pending removal from disk when saved.
            </InfoTooltip>
        );
    }
    if (isStagedEdit) {
        return (
            <InfoTooltip trigger={<StatusPill tone="busy">Staged</StatusPill>}>
                Modified locally in this table.{' '}
                {!isLocalEnv && isStaticSite
                    ? 'Save & Push to CI to apply.'
                    : 'Save & Push or Save & Restart to apply.'}
            </InfoTooltip>
        );
    }
    if (!status) {
        return null;
    }
    if (status === 'in_sync' || status === 'in-sync') {
        return (
            <InfoTooltip
                trigger={
                    <span
                        role="img"
                        title="In sync"
                        aria-label="In sync"
                        className="inline-block size-2 rounded-full bg-success"
                    />
                }
            >
                Local .env and the cluster ConfigMap/Secret hold the exact same
                value.
            </InfoTooltip>
        );
    }
    if (status === 'drift') {
        return (
            <InfoTooltip trigger={<StatusPill tone="warn">Drifted</StatusPill>}>
                Local .env and the cluster hold different values. Push or Pull
                to reconcile.
            </InfoTooltip>
        );
    }
    if (status === 'only_local' || status === 'only local') {
        if (isLocalEnv && (!row?.isSecret || isStaticSite)) {
            return (
                <InfoTooltip
                    trigger={<StatusPill tone="ok">Mounted (.env)</StatusPill>}
                >
                    Read live from your mounted .env file on disk in Local Dev —
                    no cluster ConfigMap or Secret push needed.
                </InfoTooltip>
            );
        }
        if (!isLocalEnv && isStaticSite) {
            return (
                <InfoTooltip
                    trigger={
                        <StatusPill tone="muted">Build-Time (.env)</StatusPill>
                    }
                >
                    Baked into static bundles at image build time and synced to
                    CI (
                    <code className="font-mono">&#123;ENV&#125;_BUILD_ENV</code>
                    ).
                </InfoTooltip>
            );
        }

        return (
            <InfoTooltip
                trigger={<StatusPill tone="warn">Local Only</StatusPill>}
            >
                Exists in your .env file on disk, but has not been pushed to the
                cluster yet.
            </InfoTooltip>
        );
    }
    if (status === 'only_cluster' || status === 'only cluster') {
        return (
            <InfoTooltip
                trigger={<StatusPill tone="bad">Cluster Only</StatusPill>}
            >
                Exists in the cluster ConfigMap/Secret, but is missing from your
                .env file on disk.
            </InfoTooltip>
        );
    }
    if (status === 'rotated' || status === 'rotated (excluded)') {
        return (
            <InfoTooltip
                trigger={<StatusPill tone="ok">Vault Managed</StatusPill>}
            >
                Managed and rotated automatically by OpenBao / Plex Commons.
            </InfoTooltip>
        );
    }
    if (status === 'secret (hidden)') {
        return (
            <InfoTooltip trigger={<StatusPill tone="muted">Hidden</StatusPill>}>
                Your cluster context does not have permission to read Secret
                values.
            </InfoTooltip>
        );
    }

    return <StatusPill tone="muted">{status}</StatusPill>;
}

const cellInputClass =
    'w-full bg-transparent px-2.5 py-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:bg-primary/5 focus:ring-2 focus:ring-primary focus:outline-hidden focus:ring-inset';

export default function EnvironmentVariablesTable({
    rows,
    stagedChanges,
    onStageEdit,
    onStageDelete,
    onUnstageKey,
    draftRows,
    onChangeDraftRows,
    reveal,
    loading = false,
    editable = true,
    canToggleSecret = false,
    showStatusColumn = false,
    isLocalEnv = false,
    isStaticSite = false,
    secretTargetLabel = 'laravel-secrets',
    configTargetLabel = 'laravel-config',
    emptyMessage = 'No environment variables found.',
    onMarkKey,
    markingKey = null,
    onClassifyKey,
}: {
    rows: EnvTableRow[];
    stagedChanges: Record<string, StagedEnvChange>;
    onStageEdit: (key: string, value: string, isSecret: boolean) => void;
    onStageDelete: (key: string, isSecret: boolean) => void;
    onUnstageKey: (key: string) => void;
    draftRows: DraftEnvRow[];
    onChangeDraftRows: (rows: DraftEnvRow[]) => void;
    reveal: boolean;
    loading?: boolean;
    editable?: boolean;
    canToggleSecret?: boolean;
    showStatusColumn?: boolean;
    isLocalEnv?: boolean;
    isStaticSite?: boolean;
    secretTargetLabel?: string;
    configTargetLabel?: string;
    emptyMessage?: string;
    onMarkKey?: (key: string, action: EnvMarkAction) => Promise<void> | void;
    markingKey?: string | null;
    onClassifyKey?: (
        key: string,
        value: string,
    ) => Promise<EnvKeyClassification | null>;
}) {
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState<
        'all' | 'secrets' | 'config' | 'drift'
    >('all');
    const [focusedMaskedKey, setFocusedMaskedKey] = useState<string | null>(
        null,
    );
    const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
    const tableRef = useRef<HTMLTableElement>(null);
    const draftRowsRef = useRef(draftRows);
    draftRowsRef.current = draftRows;
    const classifyTimersRef = useRef<
        Record<string, ReturnType<typeof setTimeout>>
    >({});

    useEffect(() => {
        const timers = classifyTimersRef.current;

        return () => {
            for (const timer of Object.values(timers)) {
                clearTimeout(timer);
            }
        };
    }, []);

    useEffect(() => {
        if (!openMenuKey) {
            return;
        }

        function handlePointerDown(event: MouseEvent) {
            const target = event.target as HTMLElement | null;
            if (!target?.closest('[data-env-mark-menu]')) {
                setOpenMenuKey(null);
            }
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setOpenMenuKey(null);
            }
        }

        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [openMenuKey]);

    const existingKeys = new Set(rows.map((r) => r.key));
    const sortedRows = [...rows].sort((a, b) => a.key.localeCompare(b.key));

    const filteredExisting = sortedRows.filter((row) => {
        const staged = stagedChanges[row.key];
        const effectiveSecret = staged ? staged.isSecret : row.isSecret;

        if (search.trim()) {
            const q = search.trim().toLowerCase();
            if (!row.key.toLowerCase().includes(q)) {
                return false;
            }
        }

        if (filter === 'secrets' && !effectiveSecret) {
            return false;
        }
        if (filter === 'config' && effectiveSecret) {
            return false;
        }
        if (
            filter === 'drift' &&
            !isDriftStatus(
                row.status,
                effectiveSecret,
                isLocalEnv,
                isStaticSite,
            ) &&
            !(row.key in stagedChanges)
        ) {
            return false;
        }

        return true;
    });

    const normalizedDraftRows = editable
        ? draftRows.length > 0
            ? draftRows
            : [FALLBACK_BLANK_ROW]
        : draftRows.filter((r) => r.key.trim() !== '' || r.value !== '');

    const filteredDrafts = normalizedDraftRows.filter((draft) => {
        const isBlank = draft.key.trim() === '' && draft.value === '';
        if (isBlank) {
            return editable;
        }
        if (search.trim()) {
            const q = search.trim().toLowerCase();
            if (!draft.key.toLowerCase().includes(q)) {
                return false;
            }
        }
        if (filter === 'secrets' && !draft.isSecret) {
            return false;
        }
        if (filter === 'config' && draft.isSecret) {
            return false;
        }

        return true;
    });

    function focusCell(selector: string) {
        requestAnimationFrame(() => {
            const el =
                tableRef.current?.querySelector<HTMLInputElement>(selector);
            el?.focus();
        });
    }

    /**
     * Move focus across the grid. dRow moves to the nearest visible row that
     * has an input in the same column; dCol moves to the adjacent input in the
     * same row. Cells that render as text or buttons carry no data-row/data-col
     * and are skipped.
     */
    function moveFocus(from: HTMLElement, dRow: number, dCol: number) {
        const container = tableRef.current;
        if (!container) {
            return;
        }

        const cells = Array.from(
            container.querySelectorAll<HTMLInputElement>(
                'input[data-row][data-col]',
            ),
        );
        const columnOrder = ['name', 'value'];
        const fromRow = Number(from.dataset.row);
        const fromCol = from.dataset.col ?? '';
        const fromColIndex = columnOrder.indexOf(fromCol);

        let candidates: HTMLInputElement[] = [];
        if (dRow !== 0) {
            candidates = cells
                .filter((cell) => cell.dataset.col === fromCol)
                .filter((cell) => {
                    const row = Number(cell.dataset.row);

                    return dRow > 0 ? row > fromRow : row < fromRow;
                })
                .sort(
                    (a, b) =>
                        (Number(a.dataset.row) - Number(b.dataset.row)) * dRow,
                );
        } else if (dCol !== 0) {
            candidates = cells
                .filter((cell) => Number(cell.dataset.row) === fromRow)
                .filter((cell) => {
                    const index = columnOrder.indexOf(cell.dataset.col ?? '');

                    return dCol > 0
                        ? index > fromColIndex
                        : index < fromColIndex;
                })
                .sort(
                    (a, b) =>
                        (columnOrder.indexOf(a.dataset.col ?? '') -
                            columnOrder.indexOf(b.dataset.col ?? '')) *
                        dCol,
                );
        }

        const target = candidates[0];
        if (!target) {
            return;
        }

        target.focus();
        target.select();
    }

    function handleCellKeyDown(
        event: ReactKeyboardEvent<HTMLInputElement>,
        onEnter: () => void,
    ) {
        if (event.nativeEvent.isComposing) {
            return;
        }

        const input = event.currentTarget;
        const caretCollapsed = input.selectionStart === input.selectionEnd;

        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                moveFocus(input, 1, 0);
                break;
            case 'ArrowUp':
                event.preventDefault();
                moveFocus(input, -1, 0);
                break;
            case 'Enter':
                event.preventDefault();
                if (event.shiftKey) {
                    moveFocus(input, -1, 0);
                } else {
                    onEnter();
                }
                break;
            case 'ArrowLeft':
                if (caretCollapsed && input.selectionStart === 0) {
                    event.preventDefault();
                    moveFocus(input, 0, -1);
                }
                break;
            case 'ArrowRight':
                if (
                    caretCollapsed &&
                    input.selectionEnd === input.value.length
                ) {
                    event.preventDefault();
                    moveFocus(input, 0, 1);
                }
                break;
            case 'Escape':
                input.blur();
                break;
        }
    }

    function appendDraftRow() {
        const base =
            draftRows.length > 0 ? draftRows : [{ ...FALLBACK_BLANK_ROW }];
        const nextRow = createDraftRow();
        const next = [...base, nextRow];
        onChangeDraftRows(next);
        focusCell(`input[data-draft-key="${nextRow.id}"]`);
    }

    function scheduleDraftClassify(
        draftId: string,
        rawKey: string,
        value: string,
    ) {
        const existingTimer = classifyTimersRef.current[draftId];
        if (existingTimer) {
            clearTimeout(existingTimer);
            delete classifyTimersRef.current[draftId];
        }

        if (!onClassifyKey) {
            return;
        }

        const normalized = normalizeEnvKey(rawKey);
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(normalized)) {
            return;
        }

        classifyTimersRef.current[draftId] = setTimeout(() => {
            delete classifyTimersRef.current[draftId];
            onClassifyKey(normalized, value)
                .then((classification) => {
                    if (!classification) {
                        return;
                    }

                    const current = draftRowsRef.current;
                    let changed = false;
                    const next = current.map((row) => {
                        if (
                            row.id !== draftId ||
                            normalizeEnvKey(row.key) !== normalized
                        ) {
                            return row;
                        }

                        changed = true;

                        return {
                            ...row,
                            isSecret: row.secretTouched
                                ? row.isSecret
                                : classification.secret,
                            build: classification.build,
                            owner: classification.owner,
                            reason: classification.reason,
                        };
                    });

                    if (changed) {
                        onChangeDraftRows(next);
                    }
                })
                .catch(() => {});
        }, 250);
    }

    function updateDraftRow(id: string, patch: Partial<DraftEnvRow>) {
        const base =
            draftRows.length > 0
                ? ensureTrailingBlank(draftRows)
                : [{ ...FALLBACK_BLANK_ROW }];
        let classifyTarget: { key: string; value: string } | null = null;
        const mapped = base.map((row) => {
            if (row.id !== id) {
                return row;
            }

            const updated = { ...row, ...patch };
            if (patch.key !== undefined || patch.value !== undefined) {
                classifyTarget = {
                    key: updated.key,
                    value: updated.value,
                };
            }

            return updated;
        });

        onChangeDraftRows(ensureTrailingBlank(mapped));
        if (classifyTarget !== null) {
            const target = classifyTarget as { key: string; value: string };
            scheduleDraftClassify(id, target.key, target.value);
        }
    }

    function removeDraftRow(id: string) {
        const remaining = draftRows.filter((r) => r.id !== id);
        onChangeDraftRows(ensureTrailingBlank(remaining));
    }

    function handleDraftEnter(draftId: string) {
        const currentList =
            draftRows.length > 0
                ? ensureTrailingBlank(draftRows)
                : [{ ...FALLBACK_BLANK_ROW }];
        const idx = currentList.findIndex((r) => r.id === draftId);
        if (idx === -1) {
            return;
        }

        const next = currentList[idx + 1];
        if (next) {
            focusCell(`input[data-draft-key="${next.id}"]`);
            return;
        }

        const created = createDraftRow();
        onChangeDraftRows([...currentList, created]);
        focusCell(`input[data-draft-key="${created.id}"]`);
    }

    function applyPastedDotenv(
        text: string,
        source: 'key' | 'value',
        targetDraft?: DraftEnvRow,
    ): boolean {
        if (source === 'value' && !/\r?\n/.test(text)) {
            return false;
        }

        const entries = parseDotenv(text);
        if (entries.length === 0) {
            return false;
        }

        const nextDrafts =
            draftRows.length > 0
                ? [...ensureTrailingBlank(draftRows)]
                : [{ ...FALLBACK_BLANK_ROW }];
        let targetIndex = targetDraft
            ? nextDrafts.findIndex((r) => r.id === targetDraft.id)
            : nextDrafts.length - 1;
        if (targetIndex < 0) {
            targetIndex = nextDrafts.length - 1;
        }

        const preserveTargetSecret = Boolean(targetDraft?.secretTouched);
        const fallbackSecret = Boolean(targetDraft?.isSecret);

        let insertedIntoDrafts = 0;
        const pastedDrafts: Array<{ id: string; key: string; value: string }> =
            [];

        for (const entry of entries) {
            const existingRow = rows.find((r) => r.key === entry.key);
            if (existingRow) {
                if (existingRow.owner === 'managed') {
                    continue;
                }
                onStageEdit(
                    entry.key,
                    entry.value,
                    canToggleSecret
                        ? (stagedChanges[entry.key]?.isSecret ??
                              existingRow.isSecret)
                        : existingRow.isSecret,
                );
                continue;
            }

            const desiredSecret = preserveTargetSecret ? fallbackSecret : false;

            const existingDraftIndex = nextDrafts.findIndex(
                (d) => normalizeEnvKey(d.key) === entry.key,
            );
            if (existingDraftIndex >= 0) {
                const targetRow = nextDrafts[existingDraftIndex];
                nextDrafts[existingDraftIndex] = {
                    ...targetRow,
                    key: entry.key,
                    value: entry.value,
                    isSecret: desiredSecret,
                };
                pastedDrafts.push({
                    id: targetRow.id,
                    key: entry.key,
                    value: entry.value,
                });
                continue;
            }

            const slot = nextDrafts[targetIndex + insertedIntoDrafts];
            if (slot && slot.key.trim() === '' && slot.value === '') {
                nextDrafts[targetIndex + insertedIntoDrafts] = {
                    ...slot,
                    key: entry.key,
                    value: entry.value,
                    isSecret: desiredSecret,
                };
                pastedDrafts.push({
                    id: slot.id,
                    key: entry.key,
                    value: entry.value,
                });
            } else {
                const created = createDraftRow({
                    key: entry.key,
                    value: entry.value,
                    isSecret: desiredSecret,
                });
                nextDrafts.splice(targetIndex + insertedIntoDrafts, 0, created);
                pastedDrafts.push({
                    id: created.id,
                    key: entry.key,
                    value: entry.value,
                });
            }
            insertedIntoDrafts += 1;
        }

        onChangeDraftRows(ensureTrailingBlank(nextDrafts));
        for (const pasted of pastedDrafts) {
            scheduleDraftClassify(pasted.id, pasted.key, pasted.value);
        }

        return true;
    }

    const totalCols = showStatusColumn ? 6 : 5;

    return (
        <div className="flex flex-col gap-3">
            {/* Search, Filter & Add Row Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="text"
                            placeholder="Search variables…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="h-8 rounded-lg border border-border bg-card pr-3 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-hidden"
                        />
                    </div>

                    <div className="flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => setFilter('all')}
                            className={cn(
                                'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                                filter === 'all'
                                    ? 'bg-muted/50 font-semibold text-foreground'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            All
                        </button>
                        <button
                            type="button"
                            onClick={() => setFilter('secrets')}
                            className={cn(
                                'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                                filter === 'secrets'
                                    ? 'bg-muted/50 font-semibold text-foreground'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            Secrets
                        </button>
                        <button
                            type="button"
                            onClick={() => setFilter('config')}
                            className={cn(
                                'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                                filter === 'config'
                                    ? 'bg-muted/50 font-semibold text-foreground'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            Config
                        </button>
                        {showStatusColumn && (
                            <button
                                type="button"
                                onClick={() => setFilter('drift')}
                                className={cn(
                                    'cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                                    filter === 'drift'
                                        ? 'bg-muted/50 font-semibold text-foreground'
                                        : 'text-muted-foreground hover:text-foreground',
                                )}
                            >
                                Drifted
                            </button>
                        )}
                    </div>
                </div>

                {editable && (
                    <Button
                        variant="secondary"
                        size="sm"
                        onClick={appendDraftRow}
                        title="Append a blank row to enter another variable"
                    >
                        <Plus className="size-3.5" />
                        <span>Add Row</span>
                    </Button>
                )}
            </div>

            {/* Excel-style Grid */}
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table
                    ref={tableRef}
                    className="w-full border-collapse text-left text-xs"
                >
                    <thead>
                        <tr className="border-b border-border bg-muted/70 text-xs font-medium text-muted-foreground">
                            <th className="w-10 px-2 py-2 text-center">#</th>
                            <th className="w-[28%] min-w-[200px] px-3 py-2">
                                Variable
                            </th>
                            <th className="w-36 px-3 py-2">Target</th>
                            <th className="min-w-[240px] px-3 py-2">Value</th>
                            {showStatusColumn && (
                                <th className="w-32 px-3 py-2">Status</th>
                            )}
                            <th className="w-16 px-2 py-2 text-right">
                                Actions
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-card">
                        {loading && rows.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={totalCols}
                                    className="px-4 py-8 text-center text-muted-foreground"
                                >
                                    Loading environment variables…
                                </td>
                            </tr>
                        ) : (
                            <>
                                {filteredExisting.length === 0 &&
                                    filteredDrafts.length === 0 && (
                                        <tr>
                                            <td
                                                colSpan={totalCols}
                                                className="px-4 py-8 text-center text-muted-foreground"
                                            >
                                                {search
                                                    ? 'No variables match your search.'
                                                    : emptyMessage}
                                            </td>
                                        </tr>
                                    )}

                                {filteredExisting.map((row, idx) => {
                                    const isManaged = row.owner === 'managed';
                                    const rowEditable = editable && !isManaged;
                                    const staged = stagedChanges[row.key];
                                    const isStaged = row.key in stagedChanges;
                                    const isDeleted = staged?.value === null;
                                    const effectiveSecret = staged
                                        ? staged.isSecret
                                        : row.isSecret;
                                    const isMaskedUnrevealed =
                                        row.isSecret &&
                                        !reveal &&
                                        !isStaged &&
                                        row.value !== null;
                                    const isEditingMasked =
                                        focusedMaskedKey === row.key;
                                    const displayInputValue = isStaged
                                        ? (staged.value ?? '')
                                        : isMaskedUnrevealed
                                          ? ''
                                          : (row.value ?? '');

                                    const canToggleThisRow =
                                        rowEditable &&
                                        canToggleSecret &&
                                        !isDeleted &&
                                        (reveal || !row.isSecret || isStaged);

                                    return (
                                        <tr
                                            key={row.key}
                                            className={cn(
                                                'group/row h-10 transition-colors hover:bg-muted/40',
                                                isManaged && 'bg-muted/20',
                                                isStaged &&
                                                    !isDeleted &&
                                                    'bg-primary/5',
                                                isDeleted &&
                                                    'bg-destructive/30 opacity-60',
                                            )}
                                        >
                                            <td className="bg-muted/40 px-2 py-2 text-center text-xs text-muted-foreground tabular-nums select-none">
                                                {idx + 1}
                                            </td>

                                            <td className="px-3 py-2 font-mono">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {effectiveSecret ? (
                                                        <span title="Secret">
                                                            <Lock className="size-3.5 shrink-0 text-amber-500" />
                                                        </span>
                                                    ) : (
                                                        <span title="Config">
                                                            <Globe className="size-3.5 shrink-0 text-muted-foreground" />
                                                        </span>
                                                    )}
                                                    <span
                                                        className={cn(
                                                            'font-mono text-sm font-medium text-foreground',
                                                            isDeleted &&
                                                                'line-through',
                                                        )}
                                                    >
                                                        {row.key}
                                                    </span>
                                                    {isManaged && (
                                                        <InfoTooltip
                                                            trigger={
                                                                <span
                                                                    role="img"
                                                                    title="Managed by LaraKube"
                                                                    aria-label="Managed by LaraKube"
                                                                    className="inline-flex shrink-0"
                                                                >
                                                                    <ShieldCheck className="size-3.5 text-muted-foreground" />
                                                                </span>
                                                            }
                                                        >
                                                            {row.reason
                                                                ? `Managed by LaraKube (${row.reason}) — read-only.`
                                                                : 'Managed by LaraKube — read-only.'}
                                                        </InfoTooltip>
                                                    )}
                                                    {row.build &&
                                                        !isStaticSite && (
                                                            <InfoTooltip
                                                                trigger={
                                                                    <span className="inline-flex items-center gap-1 rounded-full bg-muted/50 px-1.5 py-0.5 font-sans text-xs font-medium text-muted-foreground">
                                                                        <Package className="size-2.5" />
                                                                        <span>
                                                                            Build
                                                                        </span>
                                                                    </span>
                                                                }
                                                            >
                                                                {row.reason
                                                                    ? `Included in image build (${row.reason}).`
                                                                    : 'Included in image build.'}
                                                            </InfoTooltip>
                                                        )}
                                                    {(row.status ===
                                                        'rotated' ||
                                                        row.status ===
                                                            'rotated (excluded)') && (
                                                        <span
                                                            className="rounded-full bg-success-soft px-1.5 py-0.5 text-xs font-medium text-success"
                                                            title="Generated or rotated by OpenBao Vault"
                                                        >
                                                            Vault
                                                        </span>
                                                    )}
                                                </div>
                                            </td>

                                            <td className="p-0">
                                                {canToggleThisRow ? (
                                                    <InfoTooltip
                                                        interactive
                                                        className="w-full"
                                                        trigger={
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    const nextSecret =
                                                                        !effectiveSecret;
                                                                    const nextVal =
                                                                        staged?.value ??
                                                                        row.value ??
                                                                        '';
                                                                    if (
                                                                        nextSecret ===
                                                                            row.isSecret &&
                                                                        nextVal ===
                                                                            (row.value ??
                                                                                '')
                                                                    ) {
                                                                        onUnstageKey(
                                                                            row.key,
                                                                        );
                                                                    } else {
                                                                        onStageEdit(
                                                                            row.key,
                                                                            nextVal,
                                                                            nextSecret,
                                                                        );
                                                                    }
                                                                }}
                                                                className="flex h-full w-full cursor-pointer items-center gap-1.5 px-3 py-2 text-left font-mono text-xs text-muted-foreground transition hover:bg-primary/5 hover:text-foreground"
                                                            >
                                                                {effectiveSecret ? (
                                                                    <>
                                                                        <Lock className="size-3.5 text-amber-500" />
                                                                        <span>
                                                                            {
                                                                                secretTargetLabel
                                                                            }
                                                                        </span>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Globe className="size-3.5 text-muted-foreground" />
                                                                        <span>
                                                                            {
                                                                                configTargetLabel
                                                                            }
                                                                        </span>
                                                                    </>
                                                                )}
                                                            </button>
                                                        }
                                                    >
                                                        Click to switch between{' '}
                                                        {secretTargetLabel}{' '}
                                                        (Secret) and{' '}
                                                        {configTargetLabel}{' '}
                                                        (ConfigMap).
                                                    </InfoTooltip>
                                                ) : (isLocalEnv &&
                                                      (!effectiveSecret ||
                                                          isStaticSite) &&
                                                      (row.status ===
                                                          'only_local' ||
                                                          row.status ===
                                                              'only local')) ||
                                                  (isLocalEnv &&
                                                      isStaticSite) ? (
                                                    <InfoTooltip
                                                        className="w-full"
                                                        trigger={
                                                            <div className="w-full px-3 py-2 font-mono text-xs text-muted-foreground">
                                                                .env (mounted)
                                                            </div>
                                                        }
                                                    >
                                                        Local Dev mounts your
                                                        project folder directly
                                                        into the container, so
                                                        variables are read live
                                                        from .env.
                                                    </InfoTooltip>
                                                ) : (
                                                    <InfoTooltip
                                                        className="w-full"
                                                        trigger={
                                                            <div className="w-full px-3 py-2 font-mono text-xs text-muted-foreground">
                                                                {!isLocalEnv &&
                                                                isStaticSite
                                                                    ? 'Build-Time (.env)'
                                                                    : effectiveSecret
                                                                      ? secretTargetLabel
                                                                      : configTargetLabel}
                                                            </div>
                                                        }
                                                    >
                                                        {!isLocalEnv &&
                                                        isStaticSite
                                                            ? 'Static site variables are injected at image build time and synced to CI ({ENV}_BUILD_ENV).'
                                                            : effectiveSecret
                                                              ? `Stored in .env and pushed to the ${secretTargetLabel} Kubernetes Secret (and OpenBao when enabled).`
                                                              : `Stored in the ${configTargetLabel} Kubernetes ConfigMap.`}
                                                    </InfoTooltip>
                                                )}
                                            </td>

                                            <td className="p-0">
                                                {rowEditable && !isDeleted ? (
                                                    isMaskedUnrevealed &&
                                                    !isEditingMasked ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setFocusedMaskedKey(
                                                                    row.key,
                                                                );
                                                                focusCell(
                                                                    `input[data-row-value="${row.key}"]`,
                                                                );
                                                            }}
                                                            title="Click to enter a new secret value, or click Reveal above to inspect"
                                                            className="w-full cursor-text px-2.5 py-2 text-left font-mono text-xs text-muted-foreground transition hover:bg-primary/5 hover:text-foreground"
                                                        >
                                                            ••••••••••••
                                                        </button>
                                                    ) : (
                                                        <input
                                                            type="text"
                                                            data-row={idx}
                                                            data-col="value"
                                                            data-row-value={
                                                                row.key
                                                            }
                                                            value={
                                                                displayInputValue
                                                            }
                                                            placeholder={
                                                                isMaskedUnrevealed
                                                                    ? 'Type new secret value…'
                                                                    : row.value ===
                                                                        null
                                                                      ? '(not on disk — type value)'
                                                                      : '(empty)'
                                                            }
                                                            spellCheck={false}
                                                            onChange={(e) => {
                                                                const nextVal =
                                                                    e.target
                                                                        .value;
                                                                if (
                                                                    !isMaskedUnrevealed &&
                                                                    nextVal ===
                                                                        (row.value ??
                                                                            '') &&
                                                                    effectiveSecret ===
                                                                        row.isSecret
                                                                ) {
                                                                    onUnstageKey(
                                                                        row.key,
                                                                    );
                                                                } else {
                                                                    onStageEdit(
                                                                        row.key,
                                                                        nextVal,
                                                                        effectiveSecret,
                                                                    );
                                                                }
                                                            }}
                                                            onBlur={() => {
                                                                if (
                                                                    isEditingMasked
                                                                ) {
                                                                    setFocusedMaskedKey(
                                                                        null,
                                                                    );
                                                                }
                                                            }}
                                                            onPaste={(e) => {
                                                                const text =
                                                                    e.clipboardData.getData(
                                                                        'text',
                                                                    );
                                                                if (
                                                                    applyPastedDotenv(
                                                                        text,
                                                                        'value',
                                                                    )
                                                                ) {
                                                                    e.preventDefault();
                                                                }
                                                            }}
                                                            onKeyDown={(e) =>
                                                                handleCellKeyDown(
                                                                    e,
                                                                    () =>
                                                                        moveFocus(
                                                                            e.currentTarget,
                                                                            1,
                                                                            0,
                                                                        ),
                                                                )
                                                            }
                                                            className={
                                                                cellInputClass
                                                            }
                                                        />
                                                    )
                                                ) : (
                                                    <div className="px-2.5 py-2 font-mono text-xs break-all text-foreground">
                                                        {isDeleted ? (
                                                            <span className="text-muted-foreground italic">
                                                                (pending
                                                                removal)
                                                            </span>
                                                        ) : row.value ===
                                                          null ? (
                                                            <span className="text-muted-foreground italic">
                                                                (not on disk)
                                                            </span>
                                                        ) : row.isSecret &&
                                                          !reveal ? (
                                                            '••••••••••••'
                                                        ) : row.value === '' ? (
                                                            <span className="text-muted-foreground italic">
                                                                (empty)
                                                            </span>
                                                        ) : (
                                                            row.value
                                                        )}
                                                    </div>
                                                )}
                                            </td>

                                            {showStatusColumn && (
                                                <td className="px-3 py-2">
                                                    {renderStatusBadge(
                                                        row.status,
                                                        isStaged && !isDeleted,
                                                        isDeleted,
                                                        row,
                                                        isLocalEnv,
                                                        isStaticSite,
                                                    )}
                                                </td>
                                            )}

                                            <td className="px-2 py-1.5 text-right">
                                                {rowEditable && (
                                                    <div className="relative flex items-center justify-end gap-1">
                                                        {isStaged && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    onUnstageKey(
                                                                        row.key,
                                                                    )
                                                                }
                                                                className="cursor-pointer rounded p-1 text-primary transition-colors hover:bg-muted/50"
                                                                title={
                                                                    isDeleted
                                                                        ? `Restore ${row.key}`
                                                                        : `Revert changes to ${row.key}`
                                                                }
                                                            >
                                                                <RotateCw className="size-3.5" />
                                                            </button>
                                                        )}
                                                        {onMarkKey &&
                                                            !isDeleted && (
                                                                <div
                                                                    data-env-mark-menu
                                                                    className={cn(
                                                                        'relative transition-opacity',
                                                                        openMenuKey ===
                                                                            row.key
                                                                            ? 'opacity-100'
                                                                            : 'opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100',
                                                                    )}
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        disabled={
                                                                            markingKey ===
                                                                            row.key
                                                                        }
                                                                        onClick={() =>
                                                                            setOpenMenuKey(
                                                                                openMenuKey ===
                                                                                    row.key
                                                                                    ? null
                                                                                    : row.key,
                                                                            )
                                                                        }
                                                                        className="cursor-pointer rounded p-1 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground disabled:opacity-50"
                                                                        title={`Classify ${row.key} (env:mark)`}
                                                                    >
                                                                        {markingKey ===
                                                                        row.key ? (
                                                                            <RotateCw className="size-3.5 animate-spin" />
                                                                        ) : (
                                                                            <MoreHorizontal className="size-3.5" />
                                                                        )}
                                                                    </button>

                                                                    {openMenuKey ===
                                                                        row.key && (
                                                                        <div className="absolute top-full right-0 z-30 mt-1 w-48 rounded-lg border border-border bg-card p-1 text-left shadow-lg">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setOpenMenuKey(
                                                                                        null,
                                                                                    );
                                                                                    void onMarkKey(
                                                                                        row.key,
                                                                                        'secret',
                                                                                    );
                                                                                }}
                                                                                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-muted/50"
                                                                            >
                                                                                <Lock className="size-3.5 text-amber-500" />
                                                                                <span>
                                                                                    Mark
                                                                                    as
                                                                                    secret
                                                                                </span>
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setOpenMenuKey(
                                                                                        null,
                                                                                    );
                                                                                    void onMarkKey(
                                                                                        row.key,
                                                                                        'setting',
                                                                                    );
                                                                                }}
                                                                                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-muted/50"
                                                                            >
                                                                                <Globe className="size-3.5 text-blue-500" />
                                                                                <span>
                                                                                    Mark
                                                                                    as
                                                                                    setting
                                                                                </span>
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setOpenMenuKey(
                                                                                        null,
                                                                                    );
                                                                                    void onMarkKey(
                                                                                        row.key,
                                                                                        effectiveSecret
                                                                                            ? 'setting-build'
                                                                                            : 'build',
                                                                                    );
                                                                                }}
                                                                                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-muted/50"
                                                                            >
                                                                                <Package className="size-3.5 text-primary" />
                                                                                <span>
                                                                                    Mark
                                                                                    as
                                                                                    build-time
                                                                                </span>
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setOpenMenuKey(
                                                                                        null,
                                                                                    );
                                                                                    void onMarkKey(
                                                                                        row.key,
                                                                                        'runtime',
                                                                                    );
                                                                                }}
                                                                                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-muted/50"
                                                                            >
                                                                                <Server className="size-3.5 text-muted-foreground" />
                                                                                <span>
                                                                                    Mark
                                                                                    as
                                                                                    runtime
                                                                                    only
                                                                                </span>
                                                                            </button>
                                                                            {row.reason ===
                                                                                'override' && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => {
                                                                                        setOpenMenuKey(
                                                                                            null,
                                                                                        );
                                                                                        void onMarkKey(
                                                                                            row.key,
                                                                                            'reset',
                                                                                        );
                                                                                    }}
                                                                                    className="flex w-full cursor-pointer items-center gap-2 rounded-md border-t border-border/70 px-2.5 pt-2 pb-1.5 text-xs text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                                                                                >
                                                                                    <RotateCcw className="size-3.5" />
                                                                                    <span>
                                                                                        Reset
                                                                                        to
                                                                                        automatic
                                                                                    </span>
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            )}
                                                        {!isDeleted && (
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    onStageDelete(
                                                                        row.key,
                                                                        row.isSecret,
                                                                    )
                                                                }
                                                                className="cursor-pointer rounded p-1 text-muted-foreground opacity-0 transition-colors group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:bg-muted/50 hover:text-destructive"
                                                                title={`Delete ${row.key}`}
                                                            >
                                                                <Trash2 className="size-3.5" />
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}

                                {/* Multi-row Excel Draft Rows */}
                                {filteredDrafts.map((draft, dIdx) => {
                                    const rowIndex =
                                        filteredExisting.length + dIdx;
                                    const rowNumber = rowIndex + 1;
                                    const normalizedKey = normalizeEnvKey(
                                        draft.key,
                                    );
                                    const isDuplicateExisting =
                                        normalizedKey !== '' &&
                                        existingKeys.has(normalizedKey);
                                    const isBlank =
                                        draft.key.trim() === '' &&
                                        draft.value === '';
                                    const isOnlyBlank =
                                        isBlank &&
                                        normalizedDraftRows.length === 1;

                                    return (
                                        <tr
                                            key={draft.id}
                                            className={cn(
                                                'group/row h-10 transition-colors',
                                                isBlank
                                                    ? 'bg-muted/20 hover:bg-muted/40'
                                                    : 'bg-primary/5',
                                            )}
                                        >
                                            <td className="bg-muted/40 px-2 py-2 text-center text-xs text-muted-foreground tabular-nums select-none">
                                                {rowNumber}
                                            </td>

                                            <td className="p-0">
                                                <div className="flex items-center pl-3">
                                                    {draft.isSecret ? (
                                                        <span title="Secret (sensitive)">
                                                            <Lock className="size-3.5 shrink-0 text-amber-500" />
                                                        </span>
                                                    ) : (
                                                        <span title="Non-secret configuration">
                                                            <Globe className="size-3.5 shrink-0 text-muted-foreground" />
                                                        </span>
                                                    )}
                                                    <input
                                                        type="text"
                                                        data-row={rowIndex}
                                                        data-col="name"
                                                        data-draft-key={
                                                            draft.id
                                                        }
                                                        value={draft.key}
                                                        placeholder="NEW_KEY (or paste .env)"
                                                        spellCheck={false}
                                                        onChange={(e) =>
                                                            updateDraftRow(
                                                                draft.id,
                                                                {
                                                                    key: e.target.value
                                                                        .toUpperCase()
                                                                        .replace(
                                                                            /\s+/g,
                                                                            '_',
                                                                        ),
                                                                },
                                                            )
                                                        }
                                                        onPaste={(e) => {
                                                            const text =
                                                                e.clipboardData.getData(
                                                                    'text',
                                                                );
                                                            if (
                                                                applyPastedDotenv(
                                                                    text,
                                                                    'key',
                                                                    draft,
                                                                )
                                                            ) {
                                                                e.preventDefault();
                                                            }
                                                        }}
                                                        onKeyDown={(e) =>
                                                            handleCellKeyDown(
                                                                e,
                                                                () =>
                                                                    handleDraftEnter(
                                                                        draft.id,
                                                                    ),
                                                            )
                                                        }
                                                        className={cn(
                                                            cellInputClass,
                                                            'text-sm font-medium',
                                                        )}
                                                    />
                                                    {isDuplicateExisting && (
                                                        <span
                                                            className="mr-2 shrink-0 rounded bg-warning-soft px-1.5 py-0.5 text-xs font-medium text-warning"
                                                            title="Key already exists above — saving will overwrite its value"
                                                        >
                                                            Overwrite
                                                        </span>
                                                    )}
                                                </div>
                                            </td>

                                            <td className="p-0">
                                                {canToggleSecret ? (
                                                    <InfoTooltip
                                                        interactive
                                                        className="w-full"
                                                        trigger={
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    updateDraftRow(
                                                                        draft.id,
                                                                        {
                                                                            isSecret:
                                                                                !draft.isSecret,
                                                                            secretTouched: true,
                                                                        },
                                                                    )
                                                                }
                                                                className="flex h-full w-full cursor-pointer items-center gap-1.5 px-3 py-2 text-left font-mono text-xs text-muted-foreground transition hover:bg-primary/5 hover:text-foreground"
                                                            >
                                                                {draft.isSecret ? (
                                                                    <>
                                                                        <Lock className="size-3.5 shrink-0 text-amber-500" />
                                                                        <span>
                                                                            {
                                                                                secretTargetLabel
                                                                            }
                                                                        </span>
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <Globe className="size-3.5 shrink-0 text-muted-foreground" />
                                                                        <span>
                                                                            {
                                                                                configTargetLabel
                                                                            }
                                                                        </span>
                                                                    </>
                                                                )}
                                                            </button>
                                                        }
                                                    >
                                                        Click to choose whether
                                                        this variable is stored
                                                        in {secretTargetLabel}{' '}
                                                        (Secret) or{' '}
                                                        {configTargetLabel}{' '}
                                                        (ConfigMap).
                                                    </InfoTooltip>
                                                ) : (
                                                    <InfoTooltip
                                                        className="w-full"
                                                        trigger={
                                                            <div className="flex h-full w-full items-center gap-1.5 px-3 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground">
                                                                <span>
                                                                    {draft.isSecret &&
                                                                    !isStaticSite
                                                                        ? secretTargetLabel
                                                                        : isLocalEnv
                                                                          ? '.env (mounted)'
                                                                          : isStaticSite
                                                                            ? 'Build-Time (.env)'
                                                                            : configTargetLabel}
                                                                </span>
                                                                {draft.build &&
                                                                    !isStaticSite && (
                                                                        <span className="inline-flex items-center gap-0.5 rounded-full bg-muted/50 px-1.5 py-0.5 font-sans text-xs font-medium text-muted-foreground">
                                                                            <Package className="size-2.5" />
                                                                            <span>
                                                                                Build
                                                                            </span>
                                                                        </span>
                                                                    )}
                                                            </div>
                                                        }
                                                    >
                                                        {isStaticSite
                                                            ? isLocalEnv
                                                                ? 'Static Local Dev pods mount your .env file directly from disk.'
                                                                : 'Static site variables are saved to .env, baked at image build time, and synced to CI ({ENV}_BUILD_ENV).'
                                                            : draft.isSecret
                                                              ? `${draft.reason ? `Classified as secret (${draft.reason}). ` : ''}Saved to .env and pushed to ${secretTargetLabel}.`
                                                              : isLocalEnv
                                                                ? `${draft.reason ? `Classified as setting (${draft.reason}). ` : ''}Non-secret variables in Local Dev are saved to .env on disk and read via the container mount (not pushed to a ConfigMap).`
                                                                : `${draft.reason ? `Classified as setting (${draft.reason}). ` : ''}Non-secret variable saved to .env and applied to ${configTargetLabel} during deploy.`}
                                                    </InfoTooltip>
                                                )}
                                            </td>

                                            <td className="p-0">
                                                <input
                                                    type="text"
                                                    data-row={rowIndex}
                                                    data-col="value"
                                                    data-draft-value={draft.id}
                                                    value={draft.value}
                                                    placeholder="Value"
                                                    spellCheck={false}
                                                    onChange={(e) =>
                                                        updateDraftRow(
                                                            draft.id,
                                                            {
                                                                value: e.target
                                                                    .value,
                                                            },
                                                        )
                                                    }
                                                    onPaste={(e) => {
                                                        const text =
                                                            e.clipboardData.getData(
                                                                'text',
                                                            );
                                                        if (
                                                            applyPastedDotenv(
                                                                text,
                                                                'value',
                                                                draft,
                                                            )
                                                        ) {
                                                            e.preventDefault();
                                                        }
                                                    }}
                                                    onKeyDown={(e) =>
                                                        handleCellKeyDown(
                                                            e,
                                                            () =>
                                                                handleDraftEnter(
                                                                    draft.id,
                                                                ),
                                                        )
                                                    }
                                                    className={cellInputClass}
                                                />
                                            </td>

                                            {showStatusColumn && (
                                                <td className="px-3 py-2">
                                                    {!isBlank && (
                                                        <StatusPill tone="busy">
                                                            New
                                                        </StatusPill>
                                                    )}
                                                </td>
                                            )}

                                            <td className="px-2 py-1.5 text-right">
                                                {!isOnlyBlank && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            removeDraftRow(
                                                                draft.id,
                                                            )
                                                        }
                                                        className="cursor-pointer rounded p-1 text-muted-foreground opacity-0 transition-colors group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:bg-muted/50 hover:text-destructive"
                                                        title="Remove row"
                                                    >
                                                        <X className="size-3.5" />
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </>
                        )}
                    </tbody>
                </table>
            </div>

            {editable && (
                <p className="text-xs text-muted-foreground">
                    Click any value cell to edit inline, type into the bottom
                    row or click <span className="font-medium">Add Row</span>{' '}
                    for multiple entries, press{' '}
                    <kbd className="rounded border border-border bg-muted/50 px-1 font-mono text-xs">
                        Enter
                    </kbd>{' '}
                    to move down a row (↑ ↓ ← → also navigate), or paste{' '}
                    <code className="font-mono text-foreground">KEY=value</code>{' '}
                    lines to import in bulk.
                </p>
            )}
        </div>
    );
}
