/** How long ago a CLI timestamp ("2026-10-02 03:09:00" or ISO) was. */
export function ago(timestamp: string | null): string {
    if (!timestamp) {
        return 'never';
    }

    const then = new Date(
        timestamp.includes('T') ? timestamp : `${timestamp.replace(' ', 'T')}Z`,
    );
    const seconds = Math.max(
        0,
        Math.round((Date.now() - then.getTime()) / 1000),
    );

    if (Number.isNaN(seconds)) {
        return timestamp;
    }

    if (seconds < 3600) {
        return `${Math.max(1, Math.round(seconds / 60))} min ago`;
    }

    if (seconds < 86400) {
        return `${Math.round(seconds / 3600)} h ago`;
    }

    return `${Math.round(seconds / 86400)} days ago`;
}
