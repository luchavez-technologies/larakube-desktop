<?php

namespace App\Services\LaraKube;

use App\Services\Runtime\WslDistro;
use App\Services\Wsl;
use Illuminate\Contracts\Process\ProcessResult;
use Illuminate\Process\Exceptions\ProcessTimedOutException;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Native\Desktop\Facades\ChildProcess;

/**
 * Finds executables without relying on the inherited PATH. Apps launched
 * from Finder or the Dock get a minimal PATH (no Homebrew, no ~/.local/bin),
 * so every binary is resolved against an explicit directory list, and the
 * same list is handed to child processes as their PATH.
 */
class ToolLocator
{
    /**
     * @param  list<string>|null  $directories
     * @param  bool|null  $windows  force the Windows behaviour (commands run inside the larakube-ubuntu WSL distro), for tests
     * @param  bool|null  $darwin  force the Darwin/macOS behaviour, for tests
     * @param  bool|null  $wslFeatureEnabled  force whether the WSL optional component itself is reported on, for tests — real production code resolves and caches this lazily via Wsl::featureEnabled() instead of ever needing it passed in
     */
    public function __construct(private ?array $directories = null, private ?bool $windows = null, private ?bool $darwin = null, private ?bool $wslFeatureEnabled = null) {}

    /** On Windows the CLI and its tools live inside the larakube-ubuntu WSL distro, so every command is run there. */
    public function isWindows(): bool
    {
        return $this->windows ?? PHP_OS_FAMILY === 'Windows';
    }

    public function isDarwin(): bool
    {
        return $this->darwin ?? PHP_OS_FAMILY === 'Darwin';
    }

    public function hasExplicitDirectories(): bool
    {
        return $this->directories !== null;
    }

    public function wslFeatureEnabled(): bool
    {
        if (! $this->isWindows()) {
            return false;
        }

        return $this->wslFeatureEnabled ??= (new Wsl(windows: true))->featureEnabled();
    }

    public function findInWslDistro(string $binary): ?string
    {
        if (! $this->isWindows() || $this->directories !== null) {
            return null;
        }

        return $this->inDistro[$binary] ??= $this->findInDistro($binary);
    }

    public function hasXcodeCommandLineTools(): bool
    {
        if (! $this->isDarwin()) {
            return false;
        }

        return Process::run(['/usr/bin/xcode-select', '-p'])->successful();
    }

    /** @var array<string, string|null> Binaries already looked up in the distro. */
    private array $inDistro = [];

    private ?string $failure = null;

    /**
     * @return list<string>
     */
    public function directories(): array
    {
        if ($this->directories !== null) {
            return $this->directories;
        }

        if ($this->isWindows()) {
            $sysRoot = rtrim((string) (getenv('SystemRoot') ?: 'C:\\Windows'), '\\');
            $winDir = WslDistro::toLinux($sysRoot);

            // The same places as on a Mac or Linux: the CLI puts the Google Cloud SDK in ~/google-cloud-sdk, and snap tools in /snap/bin.
            // Also include Windows System32 and PowerShell paths so WSL commands (like cmd.exe / powershell.exe) can run from WSL.
            return [
                WslDistro::HOME.'/.local/bin',
                WslDistro::HOME.'/.larakube/bin',
                WslDistro::HOME.'/bin',
                WslDistro::HOME.'/google-cloud-sdk/bin',
                '/usr/local/bin',
                '/snap/bin',
                '/usr/bin',
                '/bin',
                '/usr/sbin',
                '/sbin',
                "{$winDir}/System32",
                $winDir,
                "{$winDir}/System32/WindowsPowerShell/v1.0",
            ];
        }

        $home = self::home();

        return array_values(array_filter([
            $home !== '' ? "{$home}/.local/bin" : null,
            $home !== '' ? "{$home}/.larakube/bin" : null,
            $home !== '' ? "{$home}/bin" : null,
            '/opt/homebrew/bin',
            '/usr/local/bin',
            '/home/linuxbrew/.linuxbrew/bin',
            $home !== '' ? "{$home}/google-cloud-sdk/bin" : null,
            // Container runtimes that keep `docker` in their own folder instead of
            // /usr/local/bin: OrbStack, Kiri, Rancher Desktop.
            $home !== '' ? "{$home}/.orbstack/bin" : null,
            $home !== '' ? "{$home}/.kiri/bin" : null,
            $home !== '' ? "{$home}/.rd/bin" : null,
            '/Applications/Docker.app/Contents/Resources/bin',
            '/usr/bin',
            '/bin',
            '/usr/sbin',
            '/sbin',
            // Homebrew's sbin, not bin — dnsmasq (a system daemon, like most
            // *sbin* formulae) installs there, on both Apple Silicon and Intel.
            '/opt/homebrew/sbin',
            '/usr/local/sbin',
            '/home/linuxbrew/.linuxbrew/sbin',
        ]));
    }

    /**
     * Tools findable at a fixed native-Windows location instead of inside
     * the larakube-ubuntu distro. kubectl/k9s/tofu/aws/gcloud are kept in
     * sync with the CLI's (CliTool.php) own Windows installer allowlist;
     * ssh is never installed by the CLI, but `cloud:create` shells out to
     * the local `ssh`/`scp` binaries directly once dispatched natively (see
     * ADR 0007's amendment), so it needs the same native-first lookup.
     * Every other tool is still only ever found inside the larakube-ubuntu
     * distro, per ADR 0007 point 3.
     *
     * @var list<string>
     */
    public const WINDOWS_NATIVE_TOOLS = ['kubectl', 'k9s', 'tofu', 'aws', 'gcloud', 'ssh'];

    /**
     * Tools the CLI's own `setup` manages. The CLI answers where they live
     * (`setup:status`), so Desktop and the CLI never disagree. On Windows only
     * the host-run ones: gh/tea live in the larakube-ubuntu distro there.
     *
     * @var list<string>
     */
    public const SETUP_MANAGED_TOOLS = ['kubectl', 'k9s', 'tofu', 'aws', 'gcloud', 'gh', 'tea'];

    /** Test seam: whether lookups of setup-managed tools may start the CLI's `setup:status`. */
    private static bool $asksCli = true;

    public static function allowCliToolStatus(bool $allow): void
    {
        self::$asksCli = $allow;
    }

    /** @var array<string, mixed>|null the host tools.json, read once per instance */
    private ?array $recordedTools = null;

    /** @var array<string, array{installed: bool, path: ?string, version: ?string, diagnostic: ?string, channel: ?string, managed: bool}|null> */
    private array $cliAnswers = [];

    /** Set once the CLI could not answer (missing, or predating setup:status): not asked about any other tool by this instance either. */
    private bool $cliCannotAnswer = false;

    public function find(string $binary): ?string
    {
        if ($this->asksCliFor($binary)) {
            $recorded = $this->recordedTool($binary);

            if ($recorded !== null) {
                $this->failure = null;

                return $recorded['path'];
            }

            $status = $this->askCliOnce($binary);

            if ($status !== null) {
                $this->failure = null;

                return $status['installed'] ? $status['path'] : null;
            }
        }

        if ($this->isWindows()) {
            if ($binary === 'larakube') {
                $native = $this->nativeWindowsLaraKubePath();

                if ($native !== null) {
                    $this->failure = null;

                    return $native;
                }
            } elseif (in_array($binary, self::WINDOWS_NATIVE_TOOLS, true)) {
                $native = $this->nativeWindowsToolPath($binary);

                if ($native !== null) {
                    $this->failure = null;

                    return $native;
                }
            }

            if ($this->directories === null) {
                return $this->inDistro[$binary] ??= $this->findInDistro($binary);
            }
        }

        $candidates = [];

        foreach ($this->directories() as $directory) {
            $candidate = "{$directory}/{$binary}";

            if (is_file($candidate) && is_executable($candidate)) {
                if ($binary === 'git' && $candidate === '/usr/bin/git' && $this->isDarwin()) {
                    if (! $this->hasXcodeCommandLineTools()) {
                        continue;
                    }
                }

                $candidates[] = $candidate;
            }
        }

        if ($candidates === []) {
            return null;
        }

        if ($binary === 'larakube' && count($candidates) > 1) {
            // When multiple larakube binaries exist (e.g. locally built in /usr/local/bin vs installed in ~/.larakube/bin),
            // prefer the one modified most recently so local builds and fresh updates are immediately picked up.
            usort($candidates, fn (string $a, string $b): int => (filemtime($b) ?: 0) <=> (filemtime($a) ?: 0));
        }

        return $candidates[0];
    }

    private function asksCliFor(string $binary): bool
    {
        if (! in_array($binary, self::SETUP_MANAGED_TOOLS, true)) {
            return false;
        }

        return ! $this->isWindows() || in_array($binary, self::WINDOWS_NATIVE_TOOLS, true);
    }

    /**
     * Where the CLI recorded this side's copy of a tool, from the host's
     * `~/.larakube/tools.json` (the CLI writes it; Desktop only reads it), or
     * null when unrecorded or no longer there. No process, no database.
     *
     * @return array{path: string, real: string, size: int, mtime: int, version: ?string, channel: ?string}|null
     */
    public function recordedTool(string $slug): ?array
    {
        $this->recordedTools ??= $this->readToolsFile($this->toolsFile());
        $entry = $this->recordedTools[$slug] ?? null;

        if (! is_array($entry) || ! is_string($entry['path'] ?? null)) {
            return null;
        }

        $path = $entry['path'];
        $usable = $this->isWindows() ? @is_file($path) : @is_executable($path);

        return $usable ? self::normalizeEntry($entry) : null;
    }

    /**
     * The recorded version of the tool at $path, only while that binary is
     * the one it was read from (same real path, size and mtime); a stat, not
     * a `--version` run.
     */
    public function recordedVersion(string $slug, string $path): ?string
    {
        $entry = $this->recordedTool($slug);

        if ($entry === null || ! self::samePath($entry['path'], $path)) {
            return null;
        }

        $real = @realpath($path) ?: $path;

        return self::samePath($entry['real'], $real)
            && $entry['size'] === (int) (@filesize($real) ?: 0)
            && $entry['mtime'] === (int) (@filemtime($real) ?: 0)
                ? $entry['version']
                : null;
    }

    /**
     * The version the larakube-ubuntu distro's CLI recorded in its own
     * tools.json for the binary at $linuxPath, read over `\\wsl.localhost`,
     * and only while that file's size and mtime still match. Null otherwise.
     */
    public function recordedDistroVersion(string $slug, string $linuxPath): ?string
    {
        if (! $this->isWindows()) {
            return null;
        }

        $entry = $this->readToolsFile(WslDistro::toWindows(WslDistro::HOME.'/.larakube/tools.json'))[$slug] ?? null;

        if (! is_array($entry) || ($entry['path'] ?? null) !== $linuxPath) {
            return null;
        }

        $entry = self::normalizeEntry($entry);
        $binary = WslDistro::toWindows($entry['real']);

        return $entry['size'] === (int) (@filesize($binary) ?: 0) && $entry['mtime'] === (int) (@filemtime($binary) ?: 0)
            ? $entry['version']
            : null;
    }

    /**
     * Everything the Setup row needs for a setup-managed tool: straight from
     * tools.json while it is current, otherwise from the CLI (which records
     * it again). Null when the CLI cannot answer either.
     *
     * @return array{installed: bool, path: ?string, version: ?string, diagnostic: ?string, channel: ?string, managed: bool}|null
     */
    public function cliToolStatus(string $slug, bool $fresh = false): ?array
    {
        if (! $fresh) {
            $entry = $this->recordedTool($slug);
            $version = $entry !== null ? $this->recordedVersion($slug, $entry['path']) : null;

            if ($entry !== null && $version !== null) {
                return [
                    'installed' => true,
                    'path' => $entry['path'],
                    'version' => $version,
                    'diagnostic' => null,
                    'channel' => $entry['channel'],
                    'managed' => in_array($entry['channel'], ['homebrew', 'larakube'], true),
                ];
            }
        }

        return $this->askCliOnce($slug, $fresh);
    }

    /** The host tools.json (Windows: %USERPROFILE%\.larakube\tools.json). */
    public function toolsFile(): string
    {
        $profile = self::hostProfile($this->isWindows());

        return $profile !== '' ? rtrim(str_replace('\\', '/', $profile), '/').'/.larakube/tools.json' : '';
    }

    /**
     * @return array<string, mixed>
     */
    public function readToolsFile(string $path): array
    {
        if ($path === '' || ! @is_file($path)) {
            return [];
        }

        $decoded = json_decode((string) @file_get_contents($path), true);

        return is_array($decoded) ? $decoded : [];
    }

    /**
     * @param  array<string, mixed>  $entry
     * @return array{path: string, real: string, size: int, mtime: int, version: ?string, channel: ?string}
     */
    public static function normalizeEntry(array $entry): array
    {
        $path = (string) $entry['path'];

        return [
            'path' => $path,
            'real' => is_string($entry['real'] ?? null) ? $entry['real'] : $path,
            'size' => (int) ($entry['size'] ?? 0),
            'mtime' => (int) ($entry['mtime'] ?? 0),
            'version' => is_string($entry['version'] ?? null) ? $entry['version'] : null,
            'channel' => is_string($entry['channel'] ?? null) ? $entry['channel'] : null,
        ];
    }

    /** Windows paths compare case-insensitively and either slash direction. */
    public static function samePath(string $a, string $b): bool
    {
        $normalize = fn (string $path): string => preg_match('/^[A-Za-z]:[\\\\\/]/', $path) === 1
            ? strtolower(str_replace('\\', '/', $path))
            : $path;

        return $normalize($a) === $normalize($b);
    }

    /**
     * Ask the CLI once per tool per instance (it records the answer in
     * tools.json for every later lookup). Null when the CLI is missing or
     * predates `setup:status`.
     *
     * @return array{installed: bool, path: ?string, version: ?string, diagnostic: ?string, channel: ?string, managed: bool}|null
     */
    private function askCliOnce(string $slug, bool $fresh = false): ?array
    {
        if (! self::$asksCli || $this->cliCannotAnswer) {
            return null;
        }

        if (! $fresh && array_key_exists($slug, $this->cliAnswers)) {
            return $this->cliAnswers[$slug];
        }

        $this->recordedTools = null;

        $answer = $this->askCliForStatus($slug);
        $this->cliCannotAnswer = $answer === null;

        return $this->cliAnswers[$slug] = $answer;
    }

    /**
     * `larakube setup:status <tool> --json`.
     *
     * @return array{installed: bool, path: ?string, version: ?string, diagnostic: ?string, channel: ?string, managed: bool}|null
     */
    private function askCliForStatus(string $slug): ?array
    {
        // On Windows only the host's larakube.exe can speak for host tools; a
        // distro copy would report the distro's binaries instead.
        $cli = $this->isWindows() ? $this->nativeWindowsLaraKubePath() : $this->find('larakube');

        if ($cli === null) {
            return null;
        }

        $isolated = $this->isolate([$cli, 'setup:status', $slug, '--json']);

        try {
            $result = Process::env($isolated['environment'])
                ->path($isolated['cwd'] ?? sys_get_temp_dir())
                ->timeout(30)
                ->run($isolated['command']);
        } catch (ProcessTimedOutException) {
            return null;
        }

        if (! $result->successful()) {
            return null;
        }

        $lines = preg_split('/\R/', trim(str_replace("\0", '', $result->output()))) ?: [];
        $payload = json_decode((string) end($lines), true);
        $row = is_array($payload) && ($payload['success'] ?? false) === true ? ($payload['tools'][0] ?? null) : null;

        if (! is_array($row) || ($row['slug'] ?? null) !== $slug || ! is_bool($row['installed'] ?? null)) {
            return null;
        }

        $path = is_string($row['path'] ?? null) ? $row['path'] : null;
        $version = is_string($row['version'] ?? null) ? $row['version'] : null;

        return [
            'installed' => $row['installed'],
            'path' => $path,
            'version' => $version,
            'diagnostic' => $row['installed'] && $version === null ? "Found at {$path}, but it did not report a version. Reinstall to replace it." : null,
            'channel' => is_string($row['channel'] ?? null) ? $row['channel'] : null,
            'managed' => (bool) ($row['managed'] ?? false),
        ];
    }

    /**
     * Normalizes forward slashes to backslashes on Windows drive-letter or UNC paths
     * without disturbing POSIX temp paths used when running tests on macOS/Linux.
     */
    public static function normalizeWindowsPath(string $path): string
    {
        return preg_match('/^(?:[A-Za-z]:[\\\\\/]|\\\\\\\\)/', $path) === 1
            ? str_replace('/', '\\', $path)
            : $path;
    }

    /**
     * Resolves the native Windows `larakube.exe` binary on the host (`%USERPROFILE%\.larakube\bin\larakube.exe`),
     * or returns null when not yet installed so `find('larakube')` can fall back to the WSL distro binary.
     */
    public function nativeWindowsLaraKubePath(): ?string
    {
        if (! $this->isWindows()) {
            return null;
        }

        if ($this->directories !== null) {
            foreach ($this->directories as $directory) {
                $candidate = self::normalizeWindowsPath(rtrim($directory, '\\/').'/larakube.exe');
                if (is_file($candidate)) {
                    return $candidate;
                }
            }

            return null;
        }

        $profile = self::hostProfile(true);
        if ($profile === '') {
            return null;
        }

        $candidate = self::normalizeWindowsPath(rtrim($profile, '\\/').'/.larakube/bin/larakube.exe');

        return is_file($candidate) ? $candidate : null;
    }

    /**
     * Resolves one of WINDOWS_NATIVE_TOOLS at its fixed native install
     * location — `%USERPROFILE%\.larakube\bin\{tool}.exe` for kubectl/k9s/
     * tofu, `%USERPROFILE%\google-cloud-sdk\bin\gcloud.cmd` for gcloud (the
     * CLI installs it there, matching the Darwin/Linux tarball location),
     * `%LOCALAPPDATA%\Programs\Amazon\AWSCLIV2\aws.exe` for aws (fixed by
     * AWS's own per-user MSI, never binDir), and
     * `%SystemRoot%\System32\OpenSSH\ssh.exe` for ssh — the fixed location
     * Windows's own "OpenSSH Client" optional feature installs to; unlike
     * the other four, the CLI never installs this one itself, it's either
     * already present (Windows 10 1809+ ships it, but it can be uninstalled)
     * or the user needs to add it via Windows Settings. Returns null for
     * anything not in that list, or not found yet, so find() falls back to
     * findInDistro() unchanged.
     */
    public function nativeWindowsToolPath(string $binary): ?string
    {
        if (! $this->isWindows() || ! in_array($binary, self::WINDOWS_NATIVE_TOOLS, true)) {
            return null;
        }

        $filename = $binary === 'gcloud' ? 'gcloud.cmd' : "{$binary}.exe";

        if ($this->directories !== null) {
            foreach ($this->directories as $directory) {
                $candidate = self::normalizeWindowsPath(rtrim($directory, '\\/')."/{$filename}");
                if (is_file($candidate)) {
                    return $candidate;
                }
            }

            return null;
        }

        if ($binary === 'aws') {
            $localAppData = rtrim((string) (getenv('LOCALAPPDATA') ?: ''), '\\/');
            if ($localAppData === '') {
                return null;
            }
            $candidate = self::normalizeWindowsPath("{$localAppData}/Programs/Amazon/AWSCLIV2/aws.exe");

            return is_file($candidate) ? $candidate : null;
        }

        if ($binary === 'ssh') {
            $sysRoot = rtrim((string) (getenv('SystemRoot') ?: 'C:\\Windows'), '\\/');
            $candidate = self::normalizeWindowsPath("{$sysRoot}/System32/OpenSSH/ssh.exe");

            return is_file($candidate) ? $candidate : null;
        }

        if ($binary === 'gcloud') {
            $profile = rtrim(self::hostProfile(true), '\\/');
            $localAppData = rtrim((string) (getenv('LOCALAPPDATA') ?: ''), '\\/');
            $programFilesX86 = rtrim((string) (getenv('ProgramFiles(x86)') ?: ''), '\\/');
            $programFiles = rtrim((string) (getenv('ProgramFiles') ?: ''), '\\/');

            foreach (array_filter([
                $profile !== '' ? "{$profile}/google-cloud-sdk/bin/gcloud.cmd" : null,
                $localAppData !== '' ? "{$localAppData}/Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd" : null,
                $programFilesX86 !== '' ? "{$programFilesX86}/Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd" : null,
                $programFiles !== '' ? "{$programFiles}/Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd" : null,
            ]) as $candidate) {
                $candidate = self::normalizeWindowsPath($candidate);
                if (is_file($candidate)) {
                    return $candidate;
                }
            }

            return null;
        }

        $profile = rtrim(self::hostProfile(true), '\\/');
        if ($profile !== '') {
            $candidate = self::normalizeWindowsPath("{$profile}/.larakube/bin/{$filename}");
            if (is_file($candidate)) {
                return $candidate;
            }
        }

        // Fall back to Windows PATH so tools already installed via winget,
        // scoop, chocolatey, or Docker Desktop are detected without
        // re-downloading into ~/.larakube/bin.
        $rawPath = (string) (getenv('PATH') ?: ($_SERVER['PATH'] ?? ''));
        foreach (array_filter(array_map('trim', explode(';', $rawPath))) as $dir) {
            $candidate = self::normalizeWindowsPath(rtrim($dir, '\\/')."/{$filename}");
            if (is_file($candidate)) {
                return $candidate;
            }
        }

        return null;
    }

    /**
     * Asks the distro where a binary is, searching the same directories as on a Mac. No shell and no quoting:
     * `env` sets PATH and `which` answers, so there is no script for wsl.exe to mangle.
     *
     * Confirmed live (2026-10-30): wsl.exe, with ANY subcommand or flags,
     * pops Windows's own native "WSL is not installed, press any key to
     * install" console prompt the instant the feature isn't present at
     * all — including this `-d ... --exec ... which <binary>` call. Every
     * tool lookup that falls through to here must confirm the feature is
     * actually on first, via DISM/PowerShell (never wsl.exe itself).
     */
    private function findInDistro(string $binary): ?string
    {
        if (! ($this->wslFeatureEnabled ??= (new Wsl(windows: true))->featureEnabled())) {
            $this->failure = 'Windows Subsystem for Linux (WSL) is not turned on.';

            return null;
        }

        $result = Process::timeout(90)->run([
            self::wslExecutable(), '-d', WslDistro::NAME, '--user', WslDistro::USER,
            '--exec', '/usr/bin/env', 'PATH='.$this->path(), '/usr/bin/which', $binary,
        ]);
        $found = trim($result->output());

        if ($result->successful() && $found !== '') {
            $this->failure = null;

            return $found;
        }

        $this->failure = 'wsl.exe exited '.$result->exitCode().': '.(trim(str_replace("\0", '', $result->errorOutput().' '.$result->output())) ?: 'no output');

        return null;
    }

    /** Why the last lookup in the distro found nothing, for the Setup screen. */
    public function lastFailure(): ?string
    {
        return $this->failure;
    }

    public static function wslExecutable(): string
    {
        return rtrim((string) (getenv('SystemRoot') ?: 'C:\\Windows'), '\\').'\\System32\\wsl.exe';
    }

    public function path(): string
    {
        // A Linux PATH, also when this app runs on Windows, where PHP's own separator is `;`.
        return implode(':', $this->directories());
    }

    /**
     * Environment for any process that runs a CLI tool on the user's behalf.
     *
     * @return array<string, string>
     */
    public function environment(): array
    {
        if ($this->isWindows()) {
            return ['PATH' => $this->path(), 'HOME' => WslDistro::HOME, 'LANG' => 'en_US.UTF-8', 'NO_COLOR' => '1'];
        }

        return array_filter([
            'PATH' => $this->path(),
            'HOME' => self::home(),
            'USER' => (string) (getenv('USER') ?: ''),
            'SSH_AUTH_SOCK' => (string) (getenv('SSH_AUTH_SOCK') ?: ''),
            'TMPDIR' => (string) (getenv('TMPDIR') ?: ''),
            'LANG' => 'en_US.UTF-8',
            'NO_COLOR' => '1',
        ], fn (string $value): bool => $value !== '');
    }

    /**
     * Wrap $command so it starts from an EMPTY environment plus only the
     * given variables. Both Electron (ChildProcess) and Symfony (Process)
     * otherwise inherit this app's own Laravel environment — DB_CONNECTION,
     * APP_CONFIG_CACHE and friends — which the LaraKube CLI, itself a Laravel
     * Zero app, would pick up and break on. Values travel in the spawn
     * environment and are referenced by name, so secrets never reach argv.
     *
     * @param  list<string>  $command
     * @param  array<string, string>  $extraEnvironment
     * @return array{command: list<string>, environment: array<string, string|false>, cwd: string|null}
     */
    public function isolate(array $command, array $extraEnvironment = [], ?string $cwd = null): array
    {
        foreach (array_keys($extraEnvironment) as $name) {
            $this->assertVariableName($name);
        }

        if ($this->isWindows()) {
            if ($this->isNativeWindowsPath($command)) {
                return $this->isolateForNativeWindows($command, $extraEnvironment, $cwd);
            }

            return $this->isolateForWsl($command, $extraEnvironment, $cwd);
        }

        $environment = [...$this->environment(), ...$extraEnvironment];

        $assignments = [];
        foreach (array_keys($environment) as $name) {
            $this->assertVariableName($name);

            $assignments[] = $name.'="$'.$name.'"';
        }

        return [
            'command' => ['/bin/sh', '-c', 'exec /usr/bin/env -i '.implode(' ', $assignments).' "$@"', 'larakube-desktop', ...$command],
            'environment' => $environment,
            'cwd' => $cwd,
        ];
    }

    /**
     * Whether $command[0] is already a native Windows location, returned by
     * nativeWindowsLaraKubePath()/nativeWindowsToolPath() (`find('larakube')`,
     * `find('kubectl')`, etc. all resolve one of those first) — a bare
     * drive-letter absolute path. A distro-resolved binary is always a Linux
     * path instead (`/home/...`, from findInDistro()), so this one check
     * correctly routes every natively-installed tool straight to the host,
     * not just larakube.exe — findInDistro() mis-routing kubectl/k9s/tofu/
     * aws/gcloud/ssh into `wsl.exe` even when they were found natively is
     * exactly what kept popping Windows's own "WSL is not installed" prompt
     * on a machine that never needed WSL at all (confirmed live, 2026-10-29).
     *
     * @param  list<string>  $command
     */
    private function isNativeWindowsPath(array $command): bool
    {
        $binary = (string) ($command[0] ?? '');

        return preg_match('#^[A-Za-z]:[\\\\/]#', $binary) === 1
            || str_ends_with(strtolower($binary), '.exe')
            || str_ends_with(strtolower($binary), '.cmd');
    }

    /**
     * Runs a natively-resolved Windows binary (larakube.exe, or any of
     * WINDOWS_NATIVE_TOOLS once `find()` has located it on the host) directly,
     * without a `wsl.exe` wrapper. For larakube.exe specifically, its own
     * `WslBridge` still decides per-command whether to stay on Windows
     * (`setup`, `update`, `wsl:*`, 1-hop UAC prompts) or dispatch further
     * into `larakube-ubuntu` itself.
     *
     * Because Symfony Process and Electron ChildProcess merge child env vars
     * with Desktop's own process environment on Windows (where
     * `/usr/bin/env -i` does not exist), we explicitly override the Laravel
     * framework variables that `cli/config/*.php` and
     * `Illuminate\Foundation\Application` read so Desktop's own
     * `CACHE_STORE=database` (set in Desktop's .env, confirmed to leak
     * otherwise) never pollutes the CLI child process — a no-op for a
     * non-Laravel binary like kubectl, but NOT for larakube.exe itself,
     * which genuinely is a Laravel app and reads these for real. That
     * distinction matters: `VIEW_COMPILED_PATH` used to be forced to an
     * empty string here on the mistaken assumption every override here was
     * harmless — but `cli/config/view.php` actually consumes it directly as
     * the Blade-compiled-view directory, no `file_exists()` guard first
     * (unlike the `APP_*_CACHE` paths below, which Laravel only ever reads
     * through a guarded `file_exists()` check, so an empty string there
     * safely just skips the cache). An empty `VIEW_COMPILED_PATH` would
     * break any larakube.exe command that renders a Blade view (e.g.
     * Kubernetes manifest templates) when dispatched from Desktop. Desktop
     * itself never sets `VIEW_COMPILED_PATH`, so there was nothing to
     * actually guard against — simply not listing it here lets `config/
     * view.php`'s own per-PHAR-build default take over correctly.
     *
     * @param  list<string>  $command
     * @param  array<string, string>  $extraEnvironment
     * @return array{command: list<string>, environment: array<string, string|false>, cwd: string|null}
     */
    private function isolateForNativeWindows(array $command, array $extraEnvironment, ?string $cwd): array
    {
        $environment = [
            'NO_COLOR' => '1',
            'APP_ENV' => 'development',
            'CACHE_STORE' => 'file',
            'CACHE_DRIVER' => 'file',
            // Symfony Process treats `false` as "unset from child env". Empty
            // strings (`''`) would remain present in Windows `proc_open` and make
            // Laravel Zero's Application::normalizeCachePath() treat basePath('')
            // (the PHAR root) as a cached bootstrap file, crashing with exit 255.
            'APP_CONFIG_CACHE' => false,
            'APP_SERVICES_CACHE' => false,
            'APP_PACKAGES_CACHE' => false,
            'APP_ROUTES_CACHE' => false,
            'APP_EVENTS_CACHE' => false,
            'LARAVEL_STORAGE_PATH' => false,
            'NATIVEPHP_RUNNING' => false,
            'NATIVEPHP_STORAGE_PATH' => false,
            'NATIVEPHP_DATABASE_PATH' => false,
            'PATH' => $this->nativeWindowsPath(),
            ...$extraEnvironment,
        ];

        if ($extraEnvironment !== []) {
            $environment['WSLENV'] = implode(':', array_keys($extraEnvironment));
        }

        return [
            'command' => $command,
            'environment' => $environment,
            'cwd' => $cwd !== null ? WslDistro::toWindows($cwd) : null,
        ];
    }

    /**
     * The PATH a natively-dispatched `larakube.exe` process needs to find the
     * tools `CliTool.php` installs directly on Windows — kubectl/k9s/tofu at
     * `%USERPROFILE%\.larakube\bin`, gcloud's wrapper at
     * `%USERPROFILE%\google-cloud-sdk\bin`, and aws (placed by its own
     * per-user MSI, never binDir) at `%LOCALAPPDATA%\Programs\Amazon\AWSCLIV2`.
     * Prepended onto whatever PATH this Electron process already has, never
     * replacing it outright — `isolateForNativeWindows()`'s explicit
     * `$environment` entries override the same-named inherited var (see its
     * docblock), so leaving PATH out entirely would have silently inherited
     * whatever Desktop's own process happens to carry; but an explicit PATH
     * that *replaced* the inherited one would just as silently drop
     * `System32`/PowerShell, breaking anything the dispatched process still
     * shells out to (e.g. `ssh.exe`) outside the four CliTool locations.
     */
    private function nativeWindowsPath(): string
    {
        $profile = rtrim(self::hostProfile(true), '\\/');
        $localAppData = rtrim((string) (getenv('LOCALAPPDATA') ?: ''), '\\/');

        $dirs = array_values(array_filter([
            $profile !== '' ? "{$profile}\\.larakube\\bin" : null,
            $profile !== '' ? "{$profile}\\google-cloud-sdk\\bin" : null,
            $localAppData !== '' ? "{$localAppData}\\Google\\Cloud SDK\\google-cloud-sdk\\bin" : null,
            $localAppData !== '' ? "{$localAppData}\\Programs\\Amazon\\AWSCLIV2" : null,
        ]));

        $existing = (string) (getenv('PATH') ?: '');

        return implode(';', $existing !== '' ? [...$dirs, $existing] : $dirs);
    }

    /**
     * The same isolation, run inside the larakube-ubuntu distro: `wsl.exe -d larakube-ubuntu --user larakube [--cd <dir>]
     * --exec env VAR=value ... <command>`. No shell, so there is nothing to quote. Only variables named in WSLENV cross
     * from Windows into the distro, so the app's own environment cannot leak in, and the extra (secret) ones travel
     * that way by name and never reach a command line.
     *
     * @param  list<string>  $command
     * @param  array<string, string>  $extraEnvironment
     * @return array{command: list<string>, environment: array<string, string>, cwd: string|null}
     */
    private function isolateForWsl(array $command, array $extraEnvironment, ?string $cwd): array
    {
        $assignments = [];
        foreach ($this->environment() as $name => $value) {
            $assignments[] = "{$name}={$value}";
        }

        $environment = $extraEnvironment;
        if ($extraEnvironment !== []) {
            $environment['WSLENV'] = implode(':', array_keys($extraEnvironment));
        }

        return [
            'command' => [
                self::wslExecutable(), '-d', WslDistro::NAME, '--user', WslDistro::USER,
                // Without --cd, wsl.exe carries this app's Windows folder into the distro; the home folder is the same every time.
                '--cd', $cwd !== null ? WslDistro::toLinux($cwd) : '~',
                '--exec', '/usr/bin/env', ...$assignments, ...$command,
            ],
            'environment' => $environment,
            'cwd' => null,
        ];
    }

    private function assertVariableName(string $name): void
    {
        if (preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $name) !== 1) {
            throw new \InvalidArgumentException("Invalid environment variable name [{$name}].");
        }
    }

    /**
     * Run a command to completion, isolated, on this machine or in the distro. Every place that runs a tool
     * goes through here (or start()), so Windows needs no special case anywhere else.
     *
     * @param  list<string>  $command
     * @param  array<string, string>  $environment  extra variables, such as a secret token
     */
    public function run(array $command, int $timeout = 60, array $environment = [], ?string $cwd = null, ?string $input = null): ProcessResult
    {
        $isolated = $this->isolate($command, $environment, $cwd);
        $process = Process::env($isolated['environment'])
            ->path($isolated['cwd'] ?? sys_get_temp_dir())
            ->timeout($timeout);

        if ($input !== null) {
            $process = $process->input($input);
        }

        return $process->run($isolated['command']);
    }

    /**
     * Start a long-running command in the background under $alias, isolated.
     *
     * @param  list<string>  $command
     * @param  array<string, string>  $environment
     */
    public function start(array $command, string $alias, array $environment = [], ?string $cwd = null): void
    {
        $isolated = $this->isolate($command, $environment, $cwd);

        $workingDirectory = $isolated['cwd'] ?? storage_path('app');
        File::ensureDirectoryExists($workingDirectory);

        ChildProcess::start(
            cmd: $isolated['command'],
            alias: $alias,
            cwd: $workingDirectory,
            // Node's utilityProcess.fork stringifies booleans; drop `false` unset
            // markers because Electron Node does not carry Desktop PHP's env.
            env: array_filter($isolated['environment'], static fn (mixed $value): bool => $value !== false),
        );
    }

    public static function home(): string
    {
        if (PHP_OS_FAMILY === 'Windows') {
            return WslDistro::HOME;
        }

        return rtrim((string) ($_SERVER['HOME'] ?? getenv('HOME') ?: ''), '/');
    }

    public static function hostProfile(?bool $windows = null): string
    {
        $isWindows = $windows ?? (PHP_OS_FAMILY === 'Windows');

        if ($isWindows) {
            return (string) (getenv('USERPROFILE') ?: ($_SERVER['USERPROFILE'] ?? (getenv('HOMEDRIVE') && getenv('HOMEPATH') ? getenv('HOMEDRIVE').getenv('HOMEPATH') : '')));
        }

        return self::home();
    }

    public static function defaultProjectsPath(?bool $windows = null): string
    {
        $isWindows = $windows ?? (PHP_OS_FAMILY === 'Windows');

        if ($isWindows) {
            return WslDistro::HOME.'/projects';
        }

        return self::home();
    }

    public function defaultProjectsDirectory(): string
    {
        return self::defaultProjectsPath($this->isWindows());
    }

    /**
     * The host system Downloads directory for user-facing artifacts (kubeconfigs, exports).
     * On Windows, this resolves the Windows host profile Downloads directory (e.g. C:\Users\<user>\Downloads)
     * rather than the internal WSL filesystem.
     */
    public static function hostDownloadsDirectory(?bool $windows = null): string
    {
        try {
            $nativeDownloads = Storage::disk('downloads')->path('');
            if ($nativeDownloads !== '' && is_dir($nativeDownloads)) {
                return rtrim($nativeDownloads, '\\/');
            }
        } catch (\Throwable) {
            // NativePHP downloads disk not available (e.g. running outside Electron runtime); fallback below
        }

        $isWindows = $windows ?? (PHP_OS_FAMILY === 'Windows');

        if ($isWindows) {
            $profile = self::hostProfile(true);
            if ($profile !== '') {
                return rtrim($profile, '\\/').'\\Downloads';
            }
        }

        $home = rtrim((string) ($_SERVER['HOME'] ?? getenv('HOME') ?: ''), '/');
        if ($home !== '') {
            $downloads = $home.'/Downloads';
            if (is_dir($downloads)) {
                return $downloads;
            }

            return $home;
        }

        return storage_path('app');
    }
}
