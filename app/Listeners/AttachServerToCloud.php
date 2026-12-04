<?php

namespace App\Listeners;

use App\Enums\RunKind;
use App\Events\RunFinished;
use App\Models\Run;
use App\Services\LaraKube\CliRunner;
use App\Support\CloudAttachLink;

/**
 * When Desktop finishes setting up a server that LaraKube Cloud sent (a larakube:// link), attach
 * it to Cloud with the held one-time code. The code goes to the LaraKube CLI as an environment
 * variable, never as an argument, so it stays out of the run log.
 */
class AttachServerToCloud
{
    public function __construct(private readonly CliRunner $runner) {}

    public function handle(RunFinished $event): void
    {
        if ($event->kind !== RunKind::CreateServer->value || $event->status !== 'succeeded') {
            return;
        }

        $run = Run::query()->find($event->run);
        if ($run === null) {
            return;
        }

        $meta = $run->meta ?? [];
        $name = (string) ($meta['cloudAttach'] ?? '');
        $link = $name !== '' ? CloudAttachLink::pending($name) : null;
        if ($link === null) {
            return;
        }

        $secrets = ['LARAKUBE_ATTACH_TOKEN' => $link['token']];
        if (($passphrase = CloudAttachLink::passphrase($name)) !== '') {
            $secrets['LARAKUBE_SSH_PASSPHRASE'] = $passphrase;
        }
        CloudAttachLink::forget($name);

        $cloudHost = strtolower((string) parse_url($link['cloud'], PHP_URL_HOST));
        $insecure = str_ends_with($cloudHost, '.test') || in_array($cloudHost, ['localhost', '127.0.0.1'], true);

        $this->runner->start(
            label: "Connect {$name} to LaraKube Cloud",
            arguments: array_values(array_filter([
                'cloud:attach',
                "--cloud-url={$link['cloud']}",
                "--context={$name}",
                isset($meta['sshHost']) ? "--ssh-host={$meta['sshHost']}" : null,
                isset($meta['sshUser']) ? "--ssh-user={$meta['sshUser']}" : null,
                isset($meta['sshPort']) ? "--ssh-port={$meta['sshPort']}" : null,
                isset($meta['sshKey']) ? "--ssh-key={$meta['sshKey']}" : null,
                $insecure ? '--insecure' : null,
                '--json',
            ])),
            secretEnvironment: $secrets,
            kind: RunKind::AttachServerToCloud,
            subject: $name,
            targetType: 'server',
            targetName: $name,
            serverName: $name,
        );
    }
}
