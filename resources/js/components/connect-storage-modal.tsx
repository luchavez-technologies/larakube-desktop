import { useForm } from '@inertiajs/react';
import { HardDriveUpload, X, XCircle } from 'lucide-react';
import type { FormEvent } from 'react';
import Button from '@/components/button';
import FieldError, { fieldInputClass } from '@/components/field-error';
import { storage } from '@/routes/projects';

const FIELDS = [
    {
        name: 'endpoint',
        label: 'Endpoint',
        placeholder: 'https://<account-id>.r2.cloudflarestorage.com',
        hint: 'In Cloudflare: R2, then your bucket, then Settings, "S3 API". Leave out the bucket name at the end.',
    },
    { name: 'bucket', label: 'Bucket', placeholder: 'my-app-files' },
    { name: 'access_key', label: 'Access key ID' },
    {
        name: 'secret_key',
        label: 'Secret access key',
        hint: "Saved in this environment's .env file, never in Desktop.",
    },
    {
        name: 'public_url',
        label: 'Public address (optional)',
        placeholder: 'https://files.example.com',
        hint: 'Needed when visitors open files directly, such as pictures on a page. Without it the bucket stays private.',
    },
] as const;

/** Moves an environment's files out of its server into a bucket the owner has, such as Cloudflare R2. */
export default function ConnectStorageModal({
    projectId,
    environment,
    onClose,
}: {
    projectId: number;
    environment: string;
    onClose: () => void;
}) {
    const form = useForm({
        environment,
        endpoint: '',
        bucket: '',
        access_key: '',
        secret_key: '',
        public_url: '',
    });

    const submit = (event: FormEvent) => {
        event.preventDefault();
        form.post(storage(projectId).url, {
            preserveScroll: true,
            onSuccess: onClose,
        });
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="connect-storage-title"
            onKeyDown={(event) => event.key === 'Escape' && onClose()}
        >
            <div
                className="fixed inset-0 bg-black/40"
                onClick={onClose}
                aria-hidden="true"
            />
            <form
                onSubmit={submit}
                className="relative max-h-full w-full max-w-lg overflow-y-auto rounded-xl bg-card p-6 shadow-xl ring-1 ring-border"
            >
                <div className="flex items-start justify-between gap-4">
                    <div>
                        <h2
                            id="connect-storage-title"
                            className="flex items-center gap-2 text-base font-semibold text-foreground"
                        >
                            <HardDriveUpload className="size-5 text-primary" />
                            Keep files in your own bucket
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            Files of {environment} go to Cloudflare R2, Amazon
                            S3 or another S3 storage, so they stop filling the
                            server&apos;s disk. The bucket is tried first, then
                            the files already stored are copied. The old ones
                            are kept.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                        aria-label="Close"
                    >
                        <X className="size-4.5" />
                    </button>
                </div>

                <div className="mt-5 space-y-4">
                    {FIELDS.map((field, index) => (
                        <div key={field.name}>
                            <label
                                htmlFor={`storage-${field.name}`}
                                className="mb-1 block text-xs font-medium text-foreground"
                            >
                                {field.label}
                            </label>
                            <input
                                id={`storage-${field.name}`}
                                type={
                                    field.name === 'secret_key'
                                        ? 'password'
                                        : 'text'
                                }
                                autoComplete="off"
                                autoCapitalize="none"
                                spellCheck={false}
                                autoFocus={index === 0}
                                value={form.data[field.name]}
                                onChange={(event) =>
                                    form.setData(field.name, event.target.value)
                                }
                                placeholder={
                                    'placeholder' in field
                                        ? field.placeholder
                                        : undefined
                                }
                                className={fieldInputClass(
                                    Boolean(form.errors[field.name]),
                                    'w-full rounded-xl bg-muted/50 px-3 py-2 font-mono text-xs text-foreground ring-1 ring-border placeholder:text-muted-foreground focus:ring-2 focus:ring-primary focus:outline-hidden',
                                )}
                            />
                            <FieldError message={form.errors[field.name]} />
                            {'hint' in field && !form.errors[field.name] && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                    {field.hint}
                                </p>
                            )}
                        </div>
                    ))}
                </div>

                <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
                    The app keeps using the old storage until you push its
                    environment variables and it restarts.
                </p>

                <div className="mt-4 flex items-center justify-end gap-2.5">
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onClose}
                        disabled={form.processing}
                    >
                        <XCircle className="size-4" />
                        <span>Cancel</span>
                    </Button>
                    <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        disabled={form.processing}
                    >
                        <HardDriveUpload className="size-4" />
                        <span>
                            {form.processing
                                ? 'Starting…'
                                : 'Check and copy files'}
                        </span>
                    </Button>
                </div>
            </form>
        </div>
    );
}
