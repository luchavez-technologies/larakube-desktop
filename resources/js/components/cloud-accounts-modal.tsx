import { useEffect, useState } from 'react';
import { router, useForm } from '@inertiajs/react';
import {
    AlertCircle,
    Check,
    CheckCircle2,
    ExternalLink,
    Key,
    Plus,
    Trash2,
    Upload,
    Users,
    X,
} from 'lucide-react';
import Button, { buttonClass } from '@/components/button';
import ProviderLogo from '@/components/provider-logo';
import Redactable from '@/components/redactable';
import AwsPolicyHelper from '@/components/aws-policy-helper';
import GcpPolicyHelper from '@/components/gcp-policy-helper';
import GcpSignIn from '@/components/gcp-sign-in';
import SelectMenu from '@/components/select-menu';
import StatusPill from '@/components/status-pill';
import { useRightDrawerOpen } from '@/lib/right-drawer-open';
import { cn } from '@/lib/utils';
import type { Provider, ProviderAccount } from '@/types/larakube';

type Props = {
    provider: Provider;
    onClose: () => void;
};

export default function CloudAccountsModal({ provider, onClose }: Props) {
    const [slidIn, setSlidIn] = useState(false);
    const [activeTab, setActiveTab] = useState<'accounts' | 'add'>('accounts');
    const [gcpAuthMethod, setGcpAuthMethod] = useState<
        'service_account' | 'oauth'
    >('service_account');
    const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
        null,
    );
    const [isDeleting, setIsDeleting] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    useRightDrawerOpen(true);

    useEffect(() => {
        const frame = requestAnimationFrame(() => setSlidIn(true));
        return () => cancelAnimationFrame(frame);
    }, []);

    function handleClose() {
        setSlidIn(false);
        setTimeout(onClose, 250);
    }

    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === 'Escape') {
                handleClose();
            }
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    // Form for DO and Hetzner
    const tokenForm = useForm({
        provider: provider.slug,
        name: '',
        token: '',
    });

    // Form for AWS
    const awsForm = useForm({
        profile: '',
        access_key_id: '',
        secret_access_key: '',
        region: provider.defaultRegion || 'us-east-1',
    });

    // Form for GCP Service Account
    const gcpForm = useForm({
        credentials: '',
    });

    const parsedGcp = (() => {
        if (!gcpForm.data.credentials) return null;
        try {
            const parsed = JSON.parse(gcpForm.data.credentials.trim());
            if (
                parsed &&
                typeof parsed === 'object' &&
                parsed.type === 'service_account'
            ) {
                return {
                    projectId: parsed.project_id as string | undefined,
                    clientEmail: parsed.client_email as string | undefined,
                };
            }
        } catch {
            // not valid JSON yet
        }
        return null;
    })();

    const accounts = provider.accounts ?? [];

    function handleSetDefault(accountId: string) {
        setErrorMessage(null);
        router.post(
            '/setup/cloud/accounts/default',
            {
                provider: provider.slug,
                account_id: accountId,
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    router.reload({ only: ['providers'] });
                },
                onError: (errors) => {
                    setErrorMessage(
                        errors.account || 'Could not update default account.',
                    );
                },
            },
        );
    }

    function executeRemove(accountId: string) {
        setIsDeleting(true);
        setErrorMessage(null);

        router.delete('/setup/cloud/accounts', {
            data: {
                provider: provider.slug,
                account_id: accountId,
            },
            preserveScroll: true,
            onSuccess: () => {
                setConfirmingDeleteId(null);
                router.reload({ only: ['providers'] });
            },
            onError: (errors) => {
                setErrorMessage(errors.account || 'Could not remove account.');
            },
            onFinish: () => {
                setIsDeleting(false);
            },
        });
    }

    function submitToken(e: React.FormEvent) {
        e.preventDefault();
        setErrorMessage(null);
        tokenForm.post('/setup/cloud/accounts', {
            preserveScroll: true,
            onSuccess: () => {
                tokenForm.reset();
                setActiveTab('accounts');
                router.reload({ only: ['providers'] });
            },
            onError: (errors) => {
                setErrorMessage(errors.account || 'Could not add account.');
            },
        });
    }

    function submitAws(e: React.FormEvent) {
        e.preventDefault();
        setErrorMessage(null);
        awsForm.post('/setup/cloud/aws', {
            preserveScroll: true,
            onSuccess: () => {
                awsForm.reset();
                setActiveTab('accounts');
                router.reload({ only: ['providers'] });
            },
            onError: (errors) => {
                setErrorMessage(errors.aws || 'Could not save AWS profile.');
            },
        });
    }

    function submitGcp(e: React.FormEvent) {
        e.preventDefault();
        setErrorMessage(null);
        gcpForm.post('/setup/cloud/gcp/service-account', {
            preserveScroll: true,
            onSuccess: () => {
                gcpForm.reset();
                setActiveTab('accounts');
                router.reload({ only: ['providers'] });
            },
            onError: (errors) => {
                setErrorMessage(
                    errors.gcp ||
                        errors.credentials ||
                        'Could not save GCP Service Account.',
                );
            },
        });
    }

    async function handleGcpFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            gcpForm.setData('credentials', text.trim());
        } catch {
            setErrorMessage('Could not read the selected file.');
        }
    }

    return (
        <div
            className={cn(
                'fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs transition-opacity duration-300',
                slidIn ? 'opacity-100' : 'pointer-events-none opacity-0',
            )}
            onClick={handleClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                className={cn(
                    'flex h-full w-full max-w-xl flex-col overflow-hidden bg-card shadow-2xl ring-1 ring-border transition-transform duration-300 ease-out md:max-w-2xl',
                    slidIn ? 'translate-x-0' : 'translate-x-full',
                )}
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
                    <div className="flex items-center gap-3">
                        <ProviderLogo provider={provider.slug} size="sm" />
                        <div>
                            <h3 className="text-base font-semibold text-foreground">
                                {provider.label} Accounts & Profiles
                            </h3>
                            <p className="text-xs text-muted-foreground">
                                Switch active client accounts or configure
                                multiple credentials.
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                    >
                        <X className="size-4" />
                    </button>
                </div>

                {/* Navigation Tabs */}
                <div className="flex shrink-0 border-b border-border px-6">
                    <button
                        type="button"
                        onClick={() => {
                            setActiveTab('accounts');
                            setConfirmingDeleteId(null);
                            setErrorMessage(null);
                        }}
                        className={cn(
                            'flex items-center gap-2 border-b-2 py-3 text-xs font-medium transition',
                            activeTab === 'accounts'
                                ? 'border-foreground text-foreground'
                                : 'border-transparent text-muted-foreground hover:text-foreground',
                        )}
                    >
                        <Users className="size-3.5" />
                        <span>Registered Accounts ({accounts.length})</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setActiveTab('add');
                            setConfirmingDeleteId(null);
                            setErrorMessage(null);
                        }}
                        className={cn(
                            'ml-6 flex items-center gap-2 border-b-2 py-3 text-xs font-medium transition',
                            activeTab === 'add'
                                ? 'border-foreground text-foreground'
                                : 'border-transparent text-muted-foreground hover:text-foreground',
                        )}
                    >
                        <Plus className="size-3.5" />
                        <span>
                            Add{' '}
                            {provider.slug === 'aws' ? 'Profile' : 'Account'}
                        </span>
                    </button>
                </div>

                {/* Tab: Registered Accounts */}
                {activeTab === 'accounts' && (
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                        <div className="flex-1 [scrollbar-width:thin] [scrollbar-color:var(--color-border)_transparent] space-y-4 overflow-y-auto p-6">
                            {errorMessage && (
                                <div className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                                    <AlertCircle className="size-4 shrink-0" />
                                    <span>{errorMessage}</span>
                                </div>
                            )}

                            {accounts.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-border p-8 text-center">
                                    <Users className="mx-auto size-8 text-muted-foreground opacity-40" />
                                    <p className="mt-2 text-sm font-medium text-foreground">
                                        No accounts configured yet
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        Connect your first {provider.label}{' '}
                                        account to get started.
                                    </p>
                                    <div className="mt-4">
                                        <Button
                                            size="sm"
                                            variant="secondary"
                                            onClick={() => setActiveTab('add')}
                                        >
                                            <Plus className="size-3.5" />
                                            <span>
                                                Add{' '}
                                                {provider.slug === 'aws'
                                                    ? 'Profile'
                                                    : 'Account'}
                                            </span>
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                <div className="divide-y divide-border rounded-xl border border-border bg-background/50">
                                    {accounts.map((acc: ProviderAccount) => {
                                        const isConfirming =
                                            confirmingDeleteId === acc.id;

                                        return (
                                            <div
                                                key={acc.id}
                                                className="flex items-center justify-between p-3.5"
                                            >
                                                <div className="flex items-center gap-3">
                                                    <Users className="size-4 text-muted-foreground" />
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-sm font-medium text-foreground">
                                                                {acc.label}
                                                            </span>
                                                            {acc.isDefault && (
                                                                <StatusPill tone="ok">
                                                                    Active
                                                                    Default
                                                                </StatusPill>
                                                            )}
                                                        </div>
                                                        {acc.meta && (
                                                            <p className="font-mono text-xs text-muted-foreground">
                                                                <Redactable
                                                                    value={
                                                                        acc.meta
                                                                    }
                                                                    kind="account"
                                                                />
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Action Buttons or Inline Confirmation */}
                                                <div>
                                                    {isConfirming ? (
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-xs font-medium text-destructive">
                                                                Remove profile?
                                                            </span>
                                                            <Button
                                                                size="sm"
                                                                variant="dangerFill"
                                                                onClick={() =>
                                                                    executeRemove(
                                                                        acc.id,
                                                                    )
                                                                }
                                                                disabled={
                                                                    isDeleting
                                                                }
                                                            >
                                                                <Trash2 className="size-3" />
                                                                <span>
                                                                    {isDeleting
                                                                        ? 'Removing…'
                                                                        : 'Yes, remove'}
                                                                </span>
                                                            </Button>
                                                            <Button
                                                                size="sm"
                                                                variant="secondary"
                                                                onClick={() =>
                                                                    setConfirmingDeleteId(
                                                                        null,
                                                                    )
                                                                }
                                                                disabled={
                                                                    isDeleting
                                                                }
                                                            >
                                                                <X className="size-3" />
                                                                <span>
                                                                    Cancel
                                                                </span>
                                                            </Button>
                                                        </div>
                                                    ) : (
                                                        <div className="flex items-center gap-2">
                                                            {!acc.isDefault && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="secondary"
                                                                    onClick={() =>
                                                                        handleSetDefault(
                                                                            acc.id,
                                                                        )
                                                                    }
                                                                >
                                                                    <Check className="size-3" />
                                                                    <span>
                                                                        Set
                                                                        Default
                                                                    </span>
                                                                </Button>
                                                            )}
                                                            {accounts.length >
                                                                1 && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    onClick={() => {
                                                                        setConfirmingDeleteId(
                                                                            acc.id,
                                                                        );
                                                                        setErrorMessage(
                                                                            null,
                                                                        );
                                                                    }}
                                                                    className="text-muted-foreground hover:text-destructive"
                                                                >
                                                                    <Trash2 className="size-3.5" />
                                                                    <span className="sr-only">
                                                                        Remove
                                                                    </span>
                                                                </Button>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Sticky Footer for Accounts List */}
                        <div className="flex shrink-0 items-center justify-between gap-2.5 border-t border-border bg-card/95 px-6 py-3.5 backdrop-blur-xs">
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={handleClose}
                            >
                                <X className="size-3.5" />
                                <span>Close</span>
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                onClick={() => setActiveTab('add')}
                            >
                                <Plus className="size-3.5" />
                                <span>
                                    Add{' '}
                                    {provider.slug === 'aws'
                                        ? 'Profile'
                                        : 'Account'}
                                </span>
                            </Button>
                        </div>
                    </div>
                )}

                {/* Tab: Add Account (DO & Hetzner) */}
                {activeTab === 'add' &&
                    (provider.slug === 'do' || provider.slug === 'hetzner') && (
                        <form
                            onSubmit={submitToken}
                            className="flex min-h-0 flex-1 flex-col overflow-hidden"
                        >
                            <div className="flex-1 [scrollbar-width:thin] [scrollbar-color:var(--color-border)_transparent] space-y-4 overflow-y-auto p-6">
                                {errorMessage && (
                                    <div className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                                        <AlertCircle className="size-4 shrink-0" />
                                        <span>{errorMessage}</span>
                                    </div>
                                )}

                                <div>
                                    <label className="mb-1 block text-xs font-medium text-foreground">
                                        Account Label / Client Name
                                    </label>
                                    <input
                                        type="text"
                                        value={tokenForm.data.name}
                                        onChange={(e) =>
                                            tokenForm.setData(
                                                'name',
                                                e.target.value,
                                            )
                                        }
                                        placeholder="e.g. Acme Client, Staging Fleet"
                                        required
                                        className="w-full rounded-lg bg-background px-3 py-2 text-sm ring-1 ring-border focus:ring-2 focus:ring-primary"
                                    />
                                    {tokenForm.errors.name && (
                                        <p className="mt-1 text-xs text-destructive">
                                            {tokenForm.errors.name}
                                        </p>
                                    )}
                                </div>

                                <div>
                                    <label className="mb-1 block text-xs font-medium text-foreground">
                                        API Token
                                    </label>
                                    <input
                                        type="password"
                                        value={tokenForm.data.token}
                                        onChange={(e) =>
                                            tokenForm.setData(
                                                'token',
                                                e.target.value,
                                            )
                                        }
                                        placeholder={
                                            provider.slug === 'do'
                                                ? 'dop_v1_...'
                                                : 'Hetzner Cloud API Token'
                                        }
                                        required
                                        className="w-full rounded-lg bg-background px-3 py-2 text-sm ring-1 ring-border focus:ring-2 focus:ring-primary"
                                    />
                                    {tokenForm.errors.token && (
                                        <p className="mt-1 text-xs text-destructive">
                                            {tokenForm.errors.token}
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* Sticky Footer */}
                            <div className="flex shrink-0 justify-end gap-2 border-t border-border bg-card/95 px-6 py-3.5 backdrop-blur-xs">
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setActiveTab('accounts')}
                                >
                                    <X className="size-3.5" />
                                    <span>Cancel</span>
                                </Button>
                                <Button
                                    type="submit"
                                    size="sm"
                                    disabled={tokenForm.processing}
                                >
                                    <Plus className="size-3.5" />
                                    <span>Save Account</span>
                                </Button>
                            </div>
                        </form>
                    )}

                {/* Tab: Add Profile (AWS) */}
                {activeTab === 'add' && provider.slug === 'aws' && (
                    <form
                        onSubmit={submitAws}
                        className="flex min-h-0 flex-1 flex-col overflow-hidden"
                    >
                        <div className="flex-1 [scrollbar-width:thin] [scrollbar-color:var(--color-border)_transparent] space-y-4 overflow-y-auto p-6">
                            {errorMessage && (
                                <div className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                                    <AlertCircle className="size-4 shrink-0" />
                                    <span>{errorMessage}</span>
                                </div>
                            )}

                            <AwsPolicyHelper />

                            <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">
                                    Profile Name
                                </label>
                                <input
                                    type="text"
                                    value={awsForm.data.profile}
                                    onChange={(e) =>
                                        awsForm.setData(
                                            'profile',
                                            e.target.value,
                                        )
                                    }
                                    placeholder="e.g. client-acme, production, work"
                                    required
                                    className="w-full rounded-lg bg-background px-3 py-2 text-sm ring-1 ring-border focus:ring-2 focus:ring-primary"
                                />
                                <p className="mt-0.5 text-xs text-muted-foreground">
                                    Saved in{' '}
                                    <code className="text-foreground">
                                        ~/.aws/credentials
                                    </code>{' '}
                                    as [{awsForm.data.profile || 'profile-name'}
                                    ]
                                </p>
                                {awsForm.errors.profile && (
                                    <p className="mt-1 text-xs text-destructive">
                                        {awsForm.errors.profile}
                                    </p>
                                )}
                            </div>

                            <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">
                                    AWS Access Key ID
                                </label>
                                <input
                                    type="text"
                                    value={awsForm.data.access_key_id}
                                    onChange={(e) =>
                                        awsForm.setData(
                                            'access_key_id',
                                            e.target.value.trim(),
                                        )
                                    }
                                    placeholder="AKIAIOSFODNN7EXAMPLE"
                                    required
                                    className="w-full rounded-lg bg-background px-3 py-2 font-mono text-sm ring-1 ring-border focus:ring-2 focus:ring-primary"
                                />
                            </div>

                            <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">
                                    AWS Secret Access Key
                                </label>
                                <input
                                    type="password"
                                    value={awsForm.data.secret_access_key}
                                    onChange={(e) =>
                                        awsForm.setData(
                                            'secret_access_key',
                                            e.target.value.trim(),
                                        )
                                    }
                                    placeholder="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
                                    required
                                    className="w-full rounded-lg bg-background px-3 py-2 font-mono text-sm ring-1 ring-border focus:ring-2 focus:ring-primary"
                                />
                            </div>

                            <div>
                                <label className="mb-1 block text-xs font-medium text-foreground">
                                    Default Region
                                </label>
                                <SelectMenu
                                    value={awsForm.data.region}
                                    accent="servers"
                                    onChange={(value) =>
                                        awsForm.setData('region', value)
                                    }
                                    options={provider.regions.map((r) => ({
                                        value: r.value,
                                        label: r.label,
                                    }))}
                                />
                            </div>
                        </div>

                        {/* Sticky Footer */}
                        <div className="flex shrink-0 justify-end gap-2 border-t border-border bg-card/95 px-6 py-3.5 backdrop-blur-xs">
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => setActiveTab('accounts')}
                            >
                                <X className="size-3.5" />
                                <span>Cancel</span>
                            </Button>
                            <Button
                                type="submit"
                                size="sm"
                                disabled={awsForm.processing}
                            >
                                <Plus className="size-3.5" />
                                <span>Save Profile</span>
                            </Button>
                        </div>
                    </form>
                )}

                {/* Tab: Add Account (GCP) */}
                {activeTab === 'add' && provider.slug === 'gcp' && (
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                        {/* Method Switcher Header */}
                        <div className="shrink-0 border-b border-border bg-card/50 px-6 py-3">
                            <div className="flex rounded-lg bg-card/80 p-1 ring-1 ring-border">
                                <button
                                    type="button"
                                    onClick={() =>
                                        setGcpAuthMethod('service_account')
                                    }
                                    className={cn(
                                        'flex flex-1 items-center justify-center gap-2 rounded-md py-1.5 text-xs font-medium transition',
                                        gcpAuthMethod === 'service_account'
                                            ? 'bg-primary text-primary-foreground shadow-xs'
                                            : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    <Key className="size-3.5" />
                                    <span>Service Account Key (JSON)</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setGcpAuthMethod('oauth')}
                                    className={cn(
                                        'flex flex-1 items-center justify-center gap-2 rounded-md py-1.5 text-xs font-medium transition',
                                        gcpAuthMethod === 'oauth'
                                            ? 'bg-primary text-primary-foreground shadow-xs'
                                            : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    <ExternalLink className="size-3.5" />
                                    <span>Google Account (OAuth)</span>
                                </button>
                            </div>
                        </div>

                        {gcpAuthMethod === 'service_account' ? (
                            <form
                                onSubmit={submitGcp}
                                className="flex min-h-0 flex-1 flex-col overflow-hidden"
                            >
                                <div className="flex-1 [scrollbar-width:thin] [scrollbar-color:var(--color-border)_transparent] space-y-4 overflow-y-auto p-6">
                                    {errorMessage && (
                                        <div className="flex items-center gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                                            <AlertCircle className="size-4 shrink-0" />
                                            <span>{errorMessage}</span>
                                        </div>
                                    )}

                                    <GcpPolicyHelper
                                        interactive={true}
                                        projectId={parsedGcp?.projectId}
                                        clientEmail={parsedGcp?.clientEmail}
                                    />

                                    <div>
                                        <div className="flex items-center justify-between">
                                            <label className="block text-xs font-medium text-foreground">
                                                Service Account Key JSON
                                            </label>
                                            <label
                                                className={cn(
                                                    buttonClass(
                                                        'secondary',
                                                        'sm',
                                                    ),
                                                    'cursor-pointer text-xs',
                                                )}
                                            >
                                                <Upload className="size-3.5" />
                                                <span>Browse JSON File…</span>
                                                <input
                                                    type="file"
                                                    accept=".json,application/json"
                                                    onChange={
                                                        handleGcpFileSelect
                                                    }
                                                    className="sr-only"
                                                />
                                            </label>
                                        </div>
                                        <p className="mt-1 text-xs text-muted-foreground">
                                            The standard credentials file
                                            downloaded from Google Cloud IAM or
                                            Firebase Console.
                                        </p>
                                    </div>

                                    <div>
                                        <textarea
                                            rows={3.5}
                                            value={gcpForm.data.credentials}
                                            onChange={(e) =>
                                                gcpForm.setData(
                                                    'credentials',
                                                    e.target.value,
                                                )
                                            }
                                            placeholder='{"type": "service_account", "project_id": "my-gcp-project", "client_email": "sa@...", ...}'
                                            required
                                            className="h-24 w-full rounded-lg bg-background p-2.5 font-mono text-xs ring-1 ring-border focus:ring-2 focus:ring-primary"
                                        />
                                        {gcpForm.errors.credentials && (
                                            <p className="mt-1 text-xs text-destructive">
                                                {gcpForm.errors.credentials}
                                            </p>
                                        )}
                                    </div>

                                    {parsedGcp && (
                                        <div className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-2.5 text-xs text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
                                            <CheckCircle2 className="size-4 shrink-0" />
                                            <div>
                                                <span className="font-semibold">
                                                    Detected Service Account:
                                                </span>{' '}
                                                <span className="font-mono">
                                                    {parsedGcp.clientEmail}
                                                </span>
                                                {parsedGcp.projectId && (
                                                    <span className="text-muted-foreground">
                                                        {' '}
                                                        (Project:{' '}
                                                        <code className="font-mono text-foreground">
                                                            {
                                                                parsedGcp.projectId
                                                            }
                                                        </code>
                                                        )
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Sticky Footer */}
                                <div className="flex shrink-0 justify-end gap-2 border-t border-border bg-card/95 px-6 py-3.5 backdrop-blur-xs">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setActiveTab('accounts')}
                                    >
                                        <X className="size-3.5" />
                                        <span>Cancel</span>
                                    </Button>
                                    <Button
                                        type="submit"
                                        size="sm"
                                        disabled={
                                            gcpForm.processing ||
                                            !gcpForm.data.credentials
                                        }
                                    >
                                        <Plus className="size-3.5" />
                                        <span>Save Service Account</span>
                                    </Button>
                                </div>
                            </form>
                        ) : (
                            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                                <div className="flex-1 [scrollbar-width:thin] [scrollbar-color:var(--color-border)_transparent] space-y-4 overflow-y-auto p-6">
                                    <div className="rounded-xl border border-border bg-card/50 p-4">
                                        <p className="text-xs leading-relaxed text-muted-foreground">
                                            Authenticate directly with your
                                            human Google account via browser
                                            OAuth. Once approved, the Google
                                            Cloud CLI registers your account
                                            credentials locally.
                                        </p>
                                        <div className="mt-4">
                                            <GcpSignIn
                                                label="Sign in with Google Account"
                                                inline
                                                onComplete={() =>
                                                    setActiveTab('accounts')
                                                }
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Sticky Footer */}
                                <div className="flex shrink-0 justify-end gap-2 border-t border-border bg-card/95 px-6 py-3.5 backdrop-blur-xs">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setActiveTab('accounts')}
                                    >
                                        <X className="size-3.5" />
                                        <span>Cancel</span>
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
