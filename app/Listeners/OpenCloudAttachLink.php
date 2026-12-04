<?php

namespace App\Listeners;

use App\Support\CloudAttachLink;
use Native\Desktop\Events\App\OpenedFromURL;
use Native\Desktop\Facades\Window;
use Throwable;

/** Opens the existing-server form, pre-filled, when LaraKube Cloud sends a server to set up and attach. */
class OpenCloudAttachLink
{
    public function handle(OpenedFromURL $event): void
    {
        $link = CloudAttachLink::parse((string) $event->url);
        if ($link === null) {
            return;
        }

        CloudAttachLink::hold($link);

        try {
            Window::open('main')
                ->title(config('app.name'))
                ->width(1180)
                ->height(780)
                ->minWidth(960)
                ->minHeight(640)
                ->rememberState()
                ->url(route('servers.create', ['cloud_attach' => $link['name']]));
        } catch (Throwable) {
        }
    }
}
