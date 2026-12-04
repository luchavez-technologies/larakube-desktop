<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;

/**
 * A larakube://servers/attach link from LaraKube Cloud: a one-time code to attach a server Desktop
 * is about to set up. Only links for the Cloud this Desktop is configured for are accepted, so a
 * link from anywhere else can never make Desktop hand a server's access to another site. The code
 * is held here (never in a URL or a run's arguments) until the attach run uses it.
 */
final class CloudAttachLink
{
    private const TTL_SECONDS = 3600;

    /** @return array{token: string, cloud: string, name: string}|null */
    public static function parse(string $url): ?array
    {
        $parts = parse_url($url);
        if (($parts['scheme'] ?? '') !== 'larakube' || ($parts['host'] ?? '') !== 'servers' || rtrim($parts['path'] ?? '', '/') !== '/attach') {
            return null;
        }

        parse_str($parts['query'] ?? '', $query);
        $token = is_string($query['token'] ?? null) ? $query['token'] : '';
        $cloud = is_string($query['cloud'] ?? null) ? rtrim($query['cloud'], '/') : '';
        $name = is_string($query['name'] ?? null) ? $query['name'] : '';

        if (preg_match('/^lkc_attach_[A-Za-z0-9]{40}$/', $token) !== 1
            || preg_match('/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/', $name) !== 1
            || $cloud !== self::configuredCloud()) {
            return null;
        }

        return ['token' => $token, 'cloud' => $cloud, 'name' => $name];
    }

    /** @param array{token: string, cloud: string, name: string} $link */
    public static function hold(array $link): void
    {
        Cache::put(self::key($link['name']), $link, self::TTL_SECONDS);
    }

    /** @return array{token: string, cloud: string, name: string}|null */
    public static function pending(string $name): ?array
    {
        $link = Cache::get(self::key($name));

        if (! is_array($link) || ! is_string($link['token'] ?? null) || ! is_string($link['cloud'] ?? null) || ! is_string($link['name'] ?? null)) {
            return null;
        }

        return ['token' => $link['token'], 'cloud' => $link['cloud'], 'name' => $link['name']];
    }

    /** The SSH key passphrase, if the setup needed one: cloud:attach signs in to the same server again. Held encrypted. */
    public static function holdPassphrase(string $name, string $passphrase): void
    {
        if ($passphrase !== '' && self::pending($name) !== null) {
            Cache::put(self::key($name).':passphrase', Crypt::encryptString($passphrase), self::TTL_SECONDS);
        }
    }

    public static function passphrase(string $name): string
    {
        $held = Cache::get(self::key($name).':passphrase');

        return is_string($held) ? Crypt::decryptString($held) : '';
    }

    public static function forget(string $name): void
    {
        Cache::forget(self::key($name));
        Cache::forget(self::key($name).':passphrase');
    }

    public static function configuredCloud(): string
    {
        return rtrim((string) config('services.cloud.url', 'https://cloud.larakube.app'), '/');
    }

    private static function key(string $name): string
    {
        return 'cloud-attach-link:'.$name;
    }
}
