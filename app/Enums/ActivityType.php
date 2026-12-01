<?php

namespace App\Enums;

enum ActivityType: string
{
    case ServerFirstSynced = 'server-first-synced';
    case ServerSyncFailed = 'server-sync-failed';
    case ServerSyncRecovered = 'server-sync-recovered';

    case ToolFirstSynced = 'tool-first-synced';
    case ToolInstalled = 'tool-installed';
    case ToolRemoved = 'tool-removed';
    case ToolSyncFailed = 'tool-sync-failed';

    case DomainsSyncFailed = 'domains-sync-failed';
    case PlexSyncFailed = 'plex-sync-failed';
}
