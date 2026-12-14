import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import type { CSSProperties, FormEvent, ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Check,
    ChevronDown,
    FolderOpen,
    Laptop,
    Plus,
    Search,
    Server,
    Sparkles,
    X,
    XCircle,
} from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import CommonsNotice from '@/components/commons-notice';
import FrameworkLogo from '@/components/framework-logo';
import FrameworkFields, {
    defaultAnswers,
    reconcile,
} from '@/components/framework-fields';
import PageHeader from '@/components/page-header';
import ExperimentalBadge from '@/components/experimental-badge';
import { cn } from '@/lib/utils';
import {
    chooseFolder,
    scaffold,
    scaffoldDevBox,
    index,
} from '@/routes/projects';
import type {
    CommonsState,
    FrameworkCatalog,
    FrameworkInfo,
    NewAppAnswers,
    Untested,
} from '@/types/larakube';

export default function CreateProject({
    catalog,
    commons,
    devBoxes = [],
    initialBox = '',
    parent,
    name,
    framework,
    email,
}: {
    catalog?: FrameworkCatalog | null;
    commons?: CommonsState;
    devBoxes?: { name: string; ip: string | null }[];
    initialBox?: string;
    parent: string;
    name: string;
    framework: string;
    email: string;
}) {
    const { untested } = usePage<{ untested: Untested }>().props;
    const form = useForm<{
        framework: string;
        parent: string;
        box: string;
        answers: NewAppAnswers;
    }>({ framework, parent, box: initialBox, answers: {} });
    // Empty means this computer; otherwise the name of a dev box the app is created on.
    const onBox = form.data.box !== '';
    const frameworks = useMemo(() => catalog?.frameworks ?? [], [catalog]);
    const categories = useMemo(
        () => [{ id: 'all', label: 'All' }, ...(catalog?.categories ?? [])],
        [catalog],
    );
    const categoryLabel = (id: string) =>
        categories.find((category) => category.id === id)?.label ?? id;
    const [selectedCategory, setSelectedCategory] = useState<string>('all');
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [isPickingFolder, setIsPickingFolder] = useState<boolean>(false);

    const { setData } = form;

    const filteredFrameworks = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();

        return frameworks.filter((option) => {
            if (
                selectedCategory !== 'all' &&
                option.category !== selectedCategory
            ) {
                return false;
            }

            return (
                query === '' ||
                [
                    option.slug,
                    option.label,
                    option.description,
                    option.category,
                    option.tech,
                ].some((text) => text.toLowerCase().includes(query))
            );
        });
    }, [frameworks, selectedCategory, searchQuery]);

    const selectedOption: FrameworkInfo | undefined = frameworks.find(
        (option) => option.slug === form.data.framework,
    );
    const nameField = selectedOption?.fields.find(
        (field) => field.arg === 'positional',
    );
    const chosenName = nameField
        ? String(form.data.answers[nameField.key] ?? '')
        : '';

    const listRef = useRef<HTMLDivElement>(null);
    const [canScrollUp, setCanScrollUp] = useState(false);
    const [canScrollDown, setCanScrollDown] = useState(false);

    const checkScroll = () => {
        const el = listRef.current;
        if (!el) return;
        setCanScrollUp(el.scrollTop > 8);
        setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 8);
    };

    useEffect(() => {
        const el = listRef.current;
        if (!el) return;

        checkScroll();
        const observer = new ResizeObserver(checkScroll);
        observer.observe(el);

        return () => observer.disconnect();
    }, [filteredFrameworks]);

    const maskStyle: CSSProperties = useMemo(() => {
        if (canScrollUp && canScrollDown) {
            return {
                maskImage:
                    'linear-gradient(to bottom, transparent 0%, black 24px, black calc(100% - 36px), transparent 100%)',
                WebkitMaskImage:
                    'linear-gradient(to bottom, transparent 0%, black 24px, black calc(100% - 36px), transparent 100%)',
            };
        }
        if (canScrollDown) {
            return {
                maskImage:
                    'linear-gradient(to bottom, black calc(100% - 36px), transparent 100%)',
                WebkitMaskImage:
                    'linear-gradient(to bottom, black calc(100% - 36px), transparent 100%)',
            };
        }
        if (canScrollUp) {
            return {
                maskImage:
                    'linear-gradient(to bottom, transparent 0%, black 24px)',
                WebkitMaskImage:
                    'linear-gradient(to bottom, transparent 0%, black 24px)',
            };
        }
        return {};
    }, [canScrollUp, canScrollDown]);

    // Start each framework from the answers the CLI suggests, keeping the name and
    // email already typed, and the email last used.
    useEffect(() => {
        if (!selectedOption) return;

        const defaults = reconcile(
            selectedOption.fields,
            defaultAnswers(selectedOption.fields),
        );

        setData((data) => {
            const previous = data.answers;
            const kept: NewAppAnswers = {};

            for (const field of selectedOption.fields) {
                const typed = previous[field.key];

                if (field.type === 'text' && typeof typed === 'string') {
                    kept[field.key] = typed;
                } else if (field.arg === 'positional' && name !== '') {
                    kept[field.key] = name;
                } else if (field.format === 'email' && email !== '') {
                    kept[field.key] = email;
                }
            }

            return { ...data, answers: { ...defaults, ...kept } };
        });
    }, [selectedOption, setData, name, email]);

    function submit(event: FormEvent) {
        event.preventDefault();
        form.post((onBox ? scaffoldDevBox() : scaffold()).url);
    }

    function pickFolder() {
        if (isPickingFolder) return;
        setIsPickingFolder(true);

        router.post(
            chooseFolder().url,
            {
                name: chosenName,
                framework: form.data.framework,
                parent: form.data.parent,
            },
            {
                preserveState: true,
                preserveScroll: true,
                only: ['parent', 'errors'],
                onSuccess: (page) => {
                    if (typeof page.props.parent === 'string') {
                        form.setData('parent', page.props.parent);
                        form.clearErrors('parent');
                    }
                },
                onError: () => {
                    setIsPickingFolder(false);
                },
                onFinish: () => {
                    setIsPickingFolder(false);
                },
            },
        );
    }

    return (
        <>
            <Head title="New project" />
            <Link
                href={index().url}
                preserveScroll
                className="mb-3 inline-block text-xs text-muted-foreground hover:text-foreground"
            >
                ← Projects
            </Link>
            <PageHeader
                title="New project"
                subtitle="Start an app from scratch, already set up for LaraKube. It runs in a container, so you don't need PHP or Node on this computer."
            />
            {/* The framework on the left, what depends on it in one card on the right; stacks when narrow. */}
            <form
                onSubmit={submit}
                className="grid max-w-6xl items-start gap-8 lg:grid-cols-[430px_minmax(0,1fr)] xl:grid-cols-[450px_minmax(0,1fr)]"
            >
                <div className="space-y-3.5">
                    <div className="flex items-center justify-between">
                        <p className="text-sm font-semibold text-foreground">
                            Framework
                        </p>
                        <span className="text-xs text-muted-foreground">
                            {filteredFrameworks.length}{' '}
                            {filteredFrameworks.length === 1
                                ? 'framework'
                                : 'frameworks'}
                        </span>
                    </div>

                    {/* Category tabs */}
                    <div className="flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                        {categories.map((cat) => {
                            const count =
                                cat.id === 'all'
                                    ? frameworks.length
                                    : frameworks.filter(
                                          (f) => f.category === cat.id,
                                      ).length;
                            const active = selectedCategory === cat.id;

                            return (
                                <button
                                    key={cat.id}
                                    type="button"
                                    onClick={() => setSelectedCategory(cat.id)}
                                    className={cn(
                                        'flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-all',
                                        active
                                            ? 'bg-primary font-semibold text-background shadow-2xs'
                                            : 'bg-card font-medium text-muted-foreground ring-1 ring-border/80 hover:bg-muted hover:text-foreground',
                                    )}
                                >
                                    <span>{cat.label}</span>
                                    <span
                                        className={cn(
                                            'py-0.2 rounded-full px-1.5 text-xs leading-tight font-medium',
                                            active
                                                ? 'bg-muted/20 text-background'
                                                : 'bg-muted/50 text-muted-foreground ring-1 ring-border/50',
                                        )}
                                    >
                                        {count}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Search filter */}
                    <div className="relative">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Filter frameworks, languages, or tools…"
                            className="h-9 w-full rounded-xl border-0 bg-card pr-8 pl-9 text-xs ring-1 ring-border transition outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-primary"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                className="absolute top-1/2 right-2.5 -translate-y-1/2 p-0.5 text-muted-foreground transition hover:text-foreground"
                                title="Clear search"
                            >
                                <X className="size-3.5" />
                            </button>
                        )}
                    </div>

                    {/* Frameworks scrollable list */}
                    <div
                        ref={listRef}
                        onScroll={checkScroll}
                        style={maskStyle}
                        className="custom-scrollbar h-[520px] max-h-[calc(100vh-260px)] min-h-[380px] space-y-2 overflow-y-auto p-1 pr-2 transition-[mask-image] duration-150"
                    >
                        {filteredFrameworks.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-border bg-card/50 p-8 text-center">
                                <p className="text-xs font-medium text-foreground">
                                    No frameworks match your filter
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    Try searching for a different keyword or
                                    reset your filter.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchQuery('');
                                        setSelectedCategory('all');
                                    }}
                                    className={cn(
                                        buttonClass('secondary', 'sm'),
                                        'mt-3',
                                    )}
                                >
                                    Reset filters
                                </button>
                            </div>
                        ) : (
                            filteredFrameworks.map((option) => {
                                const slug = option.slug;
                                const isSelected = slug === form.data.framework;

                                return (
                                    <button
                                        key={slug}
                                        type="button"
                                        disabled={
                                            option.comingSoon || form.processing
                                        }
                                        onClick={() =>
                                            !option.comingSoon &&
                                            !form.processing &&
                                            setData('framework', slug)
                                        }
                                        className={cn(
                                            'group relative flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all',
                                            option.comingSoon || form.processing
                                                ? 'cursor-not-allowed border-border/50 bg-card/40 opacity-55'
                                                : isSelected
                                                  ? 'border-primary/60 bg-primary/[0.04] shadow-xs ring-1 ring-primary/40'
                                                  : 'border-border bg-card shadow-2xs hover:border-ring hover:bg-muted/60',
                                        )}
                                    >
                                        <FrameworkLogo
                                            slug={slug}
                                            size="md"
                                            className="mt-0.5 shrink-0 transition-transform group-hover:scale-105"
                                        />
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center justify-between gap-1.5">
                                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                                    <span
                                                        className={cn(
                                                            'truncate text-sm',
                                                            isSelected
                                                                ? 'font-semibold text-foreground'
                                                                : 'font-medium text-foreground transition-colors group-hover:text-primary',
                                                        )}
                                                    >
                                                        {option.label}
                                                    </span>
                                                    <span className="py-0.2 shrink-0 rounded-md bg-muted/50 px-1.5 text-xs font-medium text-muted-foreground ring-1 ring-border/70">
                                                        {option.tech}
                                                    </span>
                                                    {option.beta && (
                                                        <span
                                                            title="This Laravel language is in beta; its APIs and configuration may change before 1.0."
                                                            className="py-0.2 shrink-0 rounded-full bg-amber-500/15 px-1.5 text-xs font-semibold text-amber-600 ring-1 ring-amber-500/25"
                                                        >
                                                            Beta
                                                        </span>
                                                    )}
                                                    {option.comingSoon ? (
                                                        <span className="py-0.2 shrink-0 rounded-full bg-amber-500/15 px-1.5 text-xs font-semibold text-amber-600 ring-1 ring-amber-500/25">
                                                            Soon
                                                        </span>
                                                    ) : option.category ===
                                                          'cms' &&
                                                      selectedCategory ===
                                                          'all' ? (
                                                        <span className="py-0.2 shrink-0 rounded-full bg-pink-500/10 px-1.5 text-xs font-medium text-pink-600 ring-1 ring-pink-500/20">
                                                            CMS
                                                        </span>
                                                    ) : null}
                                                    {!option.comingSoon &&
                                                        untested.frameworks.includes(
                                                            slug,
                                                        ) && (
                                                            <ExperimentalBadge />
                                                        )}
                                                </div>

                                                {/* Active selection check indicator */}
                                                {!option.comingSoon && (
                                                    <div
                                                        className={cn(
                                                            'flex size-4.5 shrink-0 items-center justify-center rounded-full transition-all',
                                                            isSelected
                                                                ? 'bg-primary text-primary-foreground shadow-2xs'
                                                                : 'border border-border/80 group-hover:border-ring',
                                                        )}
                                                    >
                                                        {isSelected && (
                                                            <Check className="size-2.5 stroke-[3]" />
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground group-hover:text-muted-foreground/90">
                                                {option.description}
                                            </p>
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                    {/* Framework list footer info & scroll hint */}
                    <div className="flex shrink-0 items-center justify-between px-1 text-xs text-muted-foreground">
                        <span>
                            {filteredFrameworks.length === frameworks.length
                                ? `${filteredFrameworks.length} frameworks`
                                : `${filteredFrameworks.length} of ${frameworks.length} frameworks`}
                        </span>
                        {canScrollDown && (
                            <button
                                type="button"
                                onClick={() => {
                                    listRef.current?.scrollBy({
                                        top: 220,
                                        behavior: 'smooth',
                                    });
                                }}
                                className="inline-flex cursor-pointer items-center gap-1 font-medium text-muted-foreground transition-colors hover:text-foreground"
                            >
                                <span>More below</span>
                                <ChevronDown className="size-3 animate-bounce" />
                            </button>
                        )}
                    </div>
                    {form.errors.framework && (
                        <p className="mt-2 shrink-0 text-xs text-destructive">
                            {form.errors.framework}
                        </p>
                    )}
                </div>

                <div className="min-w-0">
                    <div className="rounded-xl bg-card shadow-xs ring-1 ring-border ring-inset">
                        {!selectedOption ? (
                            catalog === null ? (
                                <p className="p-5.5 text-sm text-warning">
                                    This LaraKube CLI is too old to list
                                    frameworks. Update it from Setup, then come
                                    back.
                                </p>
                            ) : (
                                <div className="animate-pulse">
                                    <div className="flex items-start gap-4 rounded-t-2xl border-b border-border bg-muted/40 px-6 py-4.5">
                                        <div className="size-11 shrink-0 rounded-xl bg-muted/50" />
                                        <div className="min-w-0 flex-1 space-y-2">
                                            <div className="flex items-center gap-2">
                                                <div className="h-4 w-20 rounded bg-muted/50" />
                                                <div className="h-5 w-16 rounded-md bg-muted/50" />
                                                <div className="h-5 w-14 rounded-md bg-muted/50" />
                                            </div>
                                            <div className="h-3 w-2/3 rounded bg-muted/50" />
                                        </div>
                                    </div>
                                    <div className="space-y-5 p-5.5">
                                        <div className="space-y-2">
                                            <div className="h-3.5 w-40 rounded bg-muted/50" />
                                            <div className="grid grid-cols-2 gap-2.5">
                                                <div className="h-[72px] rounded-xl bg-muted/50" />
                                                <div className="h-[72px] rounded-xl bg-muted/50" />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div className="space-y-1.5">
                                                <div className="h-3 w-16 rounded bg-muted/50" />
                                                <div className="h-9 rounded-lg bg-muted/50" />
                                            </div>
                                            <div className="space-y-1.5">
                                                <div className="h-3 w-16 rounded bg-muted/50" />
                                                <div className="h-9 rounded-lg bg-muted/50" />
                                            </div>
                                        </div>
                                        <div className="space-y-1.5">
                                            <div className="h-3 w-20 rounded bg-muted/50" />
                                            <div className="h-9 rounded-lg bg-muted/50" />
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between gap-4 rounded-b-2xl border-t border-border bg-muted/60 px-5.5 py-3.5">
                                        <div className="h-3 w-56 rounded bg-muted/50" />
                                        <div className="flex gap-2.5">
                                            <div className="h-7 w-16 rounded-lg bg-muted/50" />
                                            <div className="h-7 w-28 rounded-lg bg-muted/50" />
                                        </div>
                                    </div>
                                </div>
                            )
                        ) : (
                            <>
                                {/* Header banner showing active framework */}
                                <div className="flex items-start gap-4 rounded-t-2xl border-b border-border bg-muted/40 px-6 py-4.5">
                                    <FrameworkLogo
                                        slug={selectedOption.slug}
                                        size="md"
                                        className="mt-0.5 shrink-0"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-base font-semibold text-foreground">
                                                {selectedOption.label}
                                            </span>
                                            <span className="rounded-md bg-card px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border">
                                                {categoryLabel(
                                                    selectedOption.category,
                                                )}
                                            </span>
                                            <span className="rounded-md bg-muted/50 px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border">
                                                {selectedOption.tech}
                                            </span>
                                            {selectedOption.beta && (
                                                <span
                                                    title="This Laravel language is in beta; its APIs and configuration may change before 1.0."
                                                    className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-600 ring-1 ring-amber-500/25"
                                                >
                                                    Beta
                                                </span>
                                            )}
                                            {selectedOption.comingSoon && (
                                                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-600 ring-1 ring-amber-500/25">
                                                    Coming soon
                                                </span>
                                            )}
                                        </div>
                                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                            {selectedOption.description}
                                        </p>
                                    </div>
                                </div>
                                {devBoxes.length > 0 && (
                                    <div className="space-y-2 px-5.5 pt-5.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <p className="text-sm font-semibold text-foreground">
                                                Where do you want to make it?
                                            </p>
                                            {untested.capabilities.includes(
                                                'dev-boxes',
                                            ) && <ExperimentalBadge />}
                                        </div>
                                        <div className="grid grid-cols-2 gap-2.5">
                                            {[
                                                {
                                                    name: '',
                                                    label: 'This computer',
                                                    detail: 'Runs on your machine',
                                                    Icon: Laptop,
                                                },
                                                ...devBoxes.map((box) => ({
                                                    name: box.name,
                                                    label: box.name,
                                                    detail: 'Dev box',
                                                    Icon: Server,
                                                })),
                                            ].map(
                                                ({
                                                    name,
                                                    label,
                                                    detail,
                                                    Icon,
                                                }) => (
                                                    <button
                                                        key={name}
                                                        type="button"
                                                        onClick={() =>
                                                            setData('box', name)
                                                        }
                                                        className={cn(
                                                            'flex items-center gap-3 rounded-xl px-3.5 py-3 text-left transition',
                                                            form.data.box ===
                                                                name
                                                                ? 'bg-primary text-primary-foreground shadow-xs'
                                                                : 'bg-card text-foreground ring-1 ring-border hover:bg-muted/50',
                                                        )}
                                                    >
                                                        <Icon className="size-5 shrink-0" />
                                                        <span className="min-w-0">
                                                            <span className="block truncate text-sm font-medium">
                                                                {label}
                                                            </span>
                                                            <span
                                                                className={cn(
                                                                    'block text-xs',
                                                                    form.data
                                                                        .box ===
                                                                        name
                                                                        ? 'text-primary-foreground/80'
                                                                        : 'text-muted-foreground',
                                                                )}
                                                            >
                                                                {detail}
                                                            </span>
                                                        </span>
                                                    </button>
                                                ),
                                            )}
                                        </div>
                                        {form.errors.box && (
                                            <p className="text-xs text-destructive">
                                                {form.errors.box}
                                            </p>
                                        )}
                                    </div>
                                )}
                                <div className="space-y-4 p-5.5">
                                    <FrameworkFields
                                        fields={selectedOption.fields}
                                        answers={form.data.answers}
                                        errors={
                                            form.errors as Record<
                                                string,
                                                string
                                            >
                                        }
                                        errorPrefix="answers"
                                        onChange={(answers) =>
                                            setData('answers', answers)
                                        }
                                        autoFocus
                                        afterEssential={
                                            <>
                                                {onBox && (
                                                    <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground ring-1 ring-border ring-inset">
                                                        Created on{' '}
                                                        <span className="font-mono text-foreground">
                                                            {form.data.box}
                                                        </span>{' '}
                                                        in{' '}
                                                        <span className="font-mono text-foreground">
                                                            ~/projects/
                                                            {chosenName ||
                                                                'my-first-app'}
                                                        </span>
                                                        . Its database and cache
                                                        run on that box.
                                                    </p>
                                                )}
                                                {!onBox && (
                                                    <CommonsNotice
                                                        fields={
                                                            selectedOption.fields
                                                        }
                                                        answers={
                                                            form.data.answers
                                                        }
                                                        commons={commons}
                                                    />
                                                )}
                                                {!onBox && (
                                                    <Field
                                                        label="Create it in"
                                                        error={
                                                            form.errors.parent
                                                        }
                                                        labelled={false}
                                                    >
                                                        <div className="flex items-center gap-2.5">
                                                            <p className="min-w-0 flex-1 truncate rounded-lg bg-muted/50 px-3 py-2 font-mono text-xs ring-1 ring-border ring-inset">
                                                                {
                                                                    form.data
                                                                        .parent
                                                                }
                                                                <span className="text-muted-foreground">
                                                                    /
                                                                    {chosenName ||
                                                                        'my-first-app'}
                                                                </span>
                                                            </p>
                                                            <button
                                                                type="button"
                                                                onClick={
                                                                    pickFolder
                                                                }
                                                                disabled={
                                                                    isPickingFolder
                                                                }
                                                                className={buttonClass(
                                                                    'secondary',
                                                                    'sm',
                                                                )}
                                                            >
                                                                <FolderOpen className="size-3.5" />
                                                                <span>
                                                                    {isPickingFolder
                                                                        ? 'Choosing…'
                                                                        : 'Change…'}
                                                                </span>
                                                            </button>
                                                        </div>
                                                        {form.data.parent.startsWith(
                                                            '/mnt/',
                                                        ) && (
                                                            <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                                                                <Sparkles className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                                                                <p>
                                                                    <span className="font-semibold">
                                                                        Performance
                                                                        tip:
                                                                    </span>{' '}
                                                                    Projects
                                                                    stored in
                                                                    LaraKube
                                                                    Linux (
                                                                    <code className="rounded bg-black/5 px-1 py-0.5 font-mono dark:bg-white/10">
                                                                        /home/larakube/projects
                                                                    </code>
                                                                    ) run file
                                                                    watchers and
                                                                    npm/composer
                                                                    5x faster
                                                                    than Windows
                                                                    C:\ drive
                                                                    folders.
                                                                </p>
                                                            </div>
                                                        )}
                                                    </Field>
                                                )}
                                            </>
                                        }
                                    />
                                </div>
                            </>
                        )}

                        <div className="flex shrink-0 items-center justify-between gap-4 rounded-b-2xl border-t border-border bg-muted/60 px-5.5 py-3.5">
                            <p className="text-xs text-muted-foreground">
                                The first one takes a few minutes while the
                                container images download.
                            </p>
                            <div className="flex shrink-0 items-center gap-2.5">
                                <Link
                                    href={index().url}
                                    className={buttonClass('ghost', 'sm')}
                                >
                                    <XCircle className="size-3.5" />
                                    <span>Cancel</span>
                                </Link>
                                <Button
                                    type="submit"
                                    size="sm"
                                    disabled={
                                        form.processing ||
                                        !selectedOption ||
                                        chosenName.trim() === ''
                                    }
                                >
                                    <Plus className="size-3.5" />
                                    <span>
                                        {form.processing
                                            ? 'Starting…'
                                            : 'Create project'}
                                    </span>
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            </form>
        </>
    );
}

/** A labelled field. `labelled={false}` for rows holding a button, which a label would click. */
function Field({
    label,
    hint,
    error,
    labelled = true,
    children,
}: {
    label: string;
    hint?: string;
    error?: string;
    labelled?: boolean;
    children: ReactNode;
}) {
    const Wrapper = labelled ? 'label' : 'div';

    return (
        <Wrapper className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                {label}
            </span>
            {children}
            {(error ?? hint) && (
                <span
                    className={cn(
                        'mt-1 block text-xs',
                        error ? 'text-destructive' : 'text-muted-foreground',
                    )}
                >
                    {error ?? hint}
                </span>
            )}
        </Wrapper>
    );
}
