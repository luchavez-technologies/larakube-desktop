/** Swatch tokens a project group's color may be set to — must match App\Models\ProjectGroup::COLORS. */
export const GROUP_COLORS = [
    { key: 'slate', label: 'Slate' },
    { key: 'rose', label: 'Rose' },
    { key: 'orange', label: 'Orange' },
    { key: 'amber', label: 'Amber' },
    { key: 'emerald', label: 'Emerald' },
    { key: 'teal', label: 'Teal' },
    { key: 'sky', label: 'Sky' },
    { key: 'violet', label: 'Violet' },
    { key: 'pink', label: 'Pink' },
] as const;

export type GroupColor = (typeof GROUP_COLORS)[number]['key'];

type GroupColorClasses = {
    /** Icon badge background/text/ring, e.g. the group section's folder icon circle. */
    icon: string;
    /** Solid dot, e.g. a swatch picker option or a small indicator. */
    dot: string;
    /** Chip background/text/ring, e.g. a combobox trigger badge. */
    chip: string;
    /** Dashed frame, faint tint and soft glow around a group section. */
    frame: string;
};

const CLASS_MAP: Record<GroupColor, GroupColorClasses> = {
    slate: {
        icon: 'bg-slate-500/10 text-slate-500 ring-slate-500/20',
        dot: 'bg-slate-500',
        chip: 'bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-400',
        frame: 'border-slate-500/45 bg-slate-500/3 shadow-lg shadow-slate-500/10',
    },
    rose: {
        icon: 'bg-rose-500/10 text-rose-500 ring-rose-500/20',
        dot: 'bg-rose-500',
        chip: 'bg-rose-500/10 text-rose-600 ring-rose-500/20 dark:text-rose-400',
        frame: 'border-rose-500/45 bg-rose-500/3 shadow-lg shadow-rose-500/10',
    },
    orange: {
        icon: 'bg-orange-500/10 text-orange-500 ring-orange-500/20',
        dot: 'bg-orange-500',
        chip: 'bg-orange-500/10 text-orange-600 ring-orange-500/20 dark:text-orange-400',
        frame: 'border-orange-500/45 bg-orange-500/3 shadow-lg shadow-orange-500/10',
    },
    amber: {
        icon: 'bg-amber-500/10 text-amber-500 ring-amber-500/20',
        dot: 'bg-amber-500',
        chip: 'bg-amber-500/10 text-amber-600 ring-amber-500/20 dark:text-amber-400',
        frame: 'border-amber-500/45 bg-amber-500/3 shadow-lg shadow-amber-500/10',
    },
    emerald: {
        icon: 'bg-emerald-500/10 text-emerald-500 ring-emerald-500/20',
        dot: 'bg-emerald-500',
        chip: 'bg-emerald-500/10 text-emerald-600 ring-emerald-500/20 dark:text-emerald-400',
        frame: 'border-emerald-500/45 bg-emerald-500/3 shadow-lg shadow-emerald-500/10',
    },
    teal: {
        icon: 'bg-teal-500/10 text-teal-500 ring-teal-500/20',
        dot: 'bg-teal-500',
        chip: 'bg-teal-500/10 text-teal-600 ring-teal-500/20 dark:text-teal-400',
        frame: 'border-teal-500/45 bg-teal-500/3 shadow-lg shadow-teal-500/10',
    },
    sky: {
        icon: 'bg-sky-500/10 text-sky-500 ring-sky-500/20',
        dot: 'bg-sky-500',
        chip: 'bg-sky-500/10 text-sky-600 ring-sky-500/20 dark:text-sky-400',
        frame: 'border-sky-500/45 bg-sky-500/3 shadow-lg shadow-sky-500/10',
    },
    violet: {
        icon: 'bg-violet-500/10 text-violet-500 ring-violet-500/20',
        dot: 'bg-violet-500',
        chip: 'bg-violet-500/10 text-violet-600 ring-violet-500/20 dark:text-violet-400',
        frame: 'border-violet-500/45 bg-violet-500/3 shadow-lg shadow-violet-500/10',
    },
    pink: {
        icon: 'bg-pink-500/10 text-pink-500 ring-pink-500/20',
        dot: 'bg-pink-500',
        chip: 'bg-pink-500/10 text-pink-600 ring-pink-500/20 dark:text-pink-400',
        frame: 'border-pink-500/45 bg-pink-500/3 shadow-lg shadow-pink-500/10',
    },
};

const DEFAULT_CLASSES: GroupColorClasses = {
    icon: 'bg-primary/10 text-primary ring-primary/20',
    dot: 'bg-primary',
    chip: 'bg-primary/10 text-primary ring-primary/20',
    frame: 'border-border',
};

export function groupColorClasses(color?: string | null): GroupColorClasses {
    return color !== null && color !== undefined && color in CLASS_MAP
        ? CLASS_MAP[color as GroupColor]
        : DEFAULT_CLASSES;
}
