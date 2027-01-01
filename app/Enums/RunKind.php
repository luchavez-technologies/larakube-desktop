<?php

namespace App\Enums;

enum RunKind: string
{
    case CreateServer = 'create-server';
    case DestroyServer = 'destroy-server';
    /** Remove a server from LaraKube without deleting it at the provider (cloud:forget). */
    case ForgetServer = 'forget-server';
    /** A server made as a development machine with devbox:create. */
    case CreateDevBox = 'create-dev-box';
    /** A new app scaffolded on a dev box over SSH. */
    case NewDevBoxProject = 'new-dev-box-project';
    /** Public names for an app on a dev box under the person's own Cloudflare domain (`share`), and taking them down (`share:remove`). */
    /** Up, down, start or stop of an app on a dev box, run there over SSH. */
    case OperateDevBoxProject = 'operate-dev-box-project';
    case ShareDomainDevBoxProject = 'share-domain-dev-box-project';
    case RemoveDomainDevBoxProject = 'remove-domain-dev-box-project';
    /** The LaraKube CLI on a dev box, installed again from the channel Desktop uses. */
    case UpdateDevBoxCli = 'update-dev-box-cli';
    case ExportDevBox = 'export-dev-box';
    case ImportDevBox = 'import-dev-box';
    case GrantDevBoxAccess = 'grant-dev-box-access';
    case RevokeDevBoxAccess = 'revoke-dev-box-access';
    /** A server made with cloud:create, rebooted over SSH. */
    case RestartServer = 'restart-server';
    /** A server LaraKube already manages, re-run through k3s provisioning without destroying it. */
    case RepairServer = 'repair-server';
    /** A server Desktop just set up, attached to LaraKube Cloud with a one-time code from a larakube:// link (cloud:attach). */
    case AttachServerToCloud = 'attach-server-to-cloud';
    /** A server's VM resized (CPU/RAM/disk) live via OpenTofu. */
    case ResizeServer = 'resize-server';
    /** Migrating a stack's local OpenTofu state file to remote Cloudflare R2 storage. */
    case MigrateTofuState = 'migrate-tofu-state';
    /** A local command-line tool (kubectl, OpenTofu, …) installed from Setup. */
    case InstallTool = 'install-tool';
    /** The CLI's local setup (container runtime and a local k3s cluster), run with temporary passwordless sudo. */
    case SetupLocal = 'setup-local';
    case InstallClusterTool = 'install-cluster-tool';
    case RemoveClusterTool = 'remove-cluster-tool';
    case RebindClusterTool = 'rebind-cluster-tool';
    /** Scale an installed Cluster Tool's pods to zero to free RAM, and back up to their prior count later. Data (PVCs, Secrets) is untouched. */
    case PauseClusterTool = 'pause-cluster-tool';
    case ResumeClusterTool = 'resume-cluster-tool';
    case UpdateClusterTool = 'update-cluster-tool';
    case UpdateAllClusterTools = 'update-all-cluster-tools';
    case QuickLaunchApp = 'quick-launch-app';
    case ConnectDomain = 'connect-domain';
    case DisconnectDomain = 'disconnect-domain';
    case EnableSsl = 'enable-ssl';
    case PruneTls = 'prune-tls';
    /** Remove empty namespaces and finished pods that `cluster:tidy` lists. */
    case CleanLeftovers = 'clean-leftovers';
    /** A brand-new app scaffolded by one of the CLI's `*:new` commands. */
    case NewProject = 'new-project';
    case CloneProject = 'clone-project';
    case CloneDevBoxProject = 'clone-dev-box-project';
    case InitProject = 'init-project';
    /** A cloud environment created with `env`, bound to an existing server. */
    case LinkServer = 'link-server';
    /** A cloud environment dropped from the project's blueprint with `env:remove` — never touches a live server or cluster. */
    case RemoveEnvironment = 'remove-environment';
    /** A cloud environment deleted with `env:destroy`: its namespace and volumes, its Plex Commons data, then its blueprint entry. */
    case DestroyEnvironment = 'destroy-environment';
    case ConfigureHost = 'configure-host';
    case ConfigureCi = 'configure-ci';
    case ConfigureBackingServices = 'configure-backing-services';
    case ConnectStorage = 'connect-storage';
    case ConfigureReplicas = 'configure-replicas';
    case ConfigureAutoscale = 'configure-autoscale';
    case ConfigureResources = 'configure-resources';
    case DotenvPush = 'dotenv-push';
    case DotenvPull = 'dotenv-pull';
    case DeployApp = 'deploy-app';
    case UpProject = 'up-project';
    case HealProject = 'heal-project';
    case ReloadProject = 'reload-project';
    case RestartProject = 'restart-project';
    case DownProject = 'down-project';
    case StartProject = 'start-project';
    case StopProject = 'stop-project';
    case PreviewUpProject = 'preview-up-project';
    case PreviewDownProject = 'preview-down-project';
    case PlexInit = 'plex-init';
    case PlexStart = 'plex-start';
    case PlexStop = 'plex-stop';
    case PlexJoin = 'plex-join';
    case PlexLeave = 'plex-leave';
    case PlexProvision = 'plex-provision';
    case PlexEvict = 'plex-evict';
    case PlexRotate = 'plex-rotate';
    case PlexUpdate = 'plex-update';
    case ContextImport = 'context-import';
    case ContextSwitch = 'context-switch';
    case ContextBackup = 'context-backup';
    case ContextRestore = 'context-restore';
    case ContextRemove = 'context-remove';
    case ClusterGrant = 'cluster-grant';
    case ClusterRevoke = 'cluster-revoke';
    case CompanionAdd = 'companion-add';
    case CompanionRemove = 'companion-remove';
    case CompanionStart = 'companion-start';
    case CompanionStop = 'companion-stop';
    case CompanionUpdate = 'companion-update';
    case TrustPrune = 'trust-prune';
    case CloudAuth = 'cloud-auth';
    /** Experimental: a development workspace (browser editor and a clone of a repository) on a server. */
    case WorkspaceCreate = 'workspace-create';
    case WorkspaceSuspend = 'workspace-suspend';
    case WorkspaceResume = 'workspace-resume';
    case WorkspaceRemove = 'workspace-remove';
    /** A tunnel from this computer to a workspace editor. Runs until it is stopped. */
    case WorkspaceOpen = 'workspace-open';

    /** Tool wiring & integrations */
    case SsoWire = 'sso-wire';
    case SsoUnwire = 'sso-unwire';
    case MailWire = 'mail-wire';
    case MailUnwire = 'mail-unwire';
    case OpenBaoWire = 'openbao-wire';
    case OpenBaoUnwire = 'openbao-unwire';
    case VpnWire = 'vpn-wire';
    case VpnUnwire = 'vpn-unwire';
    case MeetWire = 'meet-wire';
    case MeetUnwire = 'meet-unwire';
    case DataWire = 'data-wire';
    case DataUnwire = 'data-unwire';

    public function changesClusterTools(): bool
    {
        return in_array($this, [
            self::InstallClusterTool,
            self::RemoveClusterTool,
            self::RebindClusterTool,
            self::PauseClusterTool,
            self::ResumeClusterTool,
            self::UpdateClusterTool,
            self::UpdateAllClusterTools,
            self::ConnectDomain,
            self::DisconnectDomain,
            self::QuickLaunchApp,
            self::SsoWire,
            self::SsoUnwire,
            self::MailWire,
            self::MailUnwire,
            self::OpenBaoWire,
            self::OpenBaoUnwire,
            self::VpnWire,
            self::VpnUnwire,
            self::MeetWire,
            self::MeetUnwire,
            self::DataWire,
            self::DataUnwire,
        ], true);
    }

    /**
     * PlexJoin/PlexLeave excluded on purpose: those carry `project`/`environment`
     * in meta, never `context` — the Plex Commons page's cache is keyed by
     * context, so there's nothing for this run kind to bust there anyway.
     */
    public function changesPlex(): bool
    {
        return in_array($this, [self::PlexInit, self::PlexStart, self::PlexStop, self::PlexProvision, self::PlexEvict, self::PlexRotate, self::PlexUpdate], true);
    }

    /** The Activity this run's completion is worth recording as, if any — deliberately narrow, see Activity. */
    public function activityType(): ?ActivityType
    {
        return match ($this) {
            self::InstallClusterTool => ActivityType::ToolInstalled,
            self::RemoveClusterTool => ActivityType::ToolRemoved,
            default => null,
        };
    }
}
