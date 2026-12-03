<?php

/** Desktop uses LaraKube Cloud's design system (ADR 0027): no old tokens, no pixel font sizes. */

use Symfony\Component\Finder\Finder;

function designGuardOffences(string $pattern): array
{
    $finder = Finder::create()->files()
        ->in([resource_path('js'), resource_path('views')])
        ->name(['*.tsx', '*.ts', '*.blade.php']);

    $offences = [];

    foreach ($finder as $file) {
        foreach (preg_split('/\R/', $file->getContents()) as $number => $line) {
            if (preg_match($pattern, $line, $match) === 1) {
                $offences[] = $file->getRelativePathname().':'.($number + 1).'  '.$match[0];
            }
        }
    }

    return $offences;
}

test('no page uses Desktop\'s old colour tokens', function (): void {
    $offences = designGuardOffences(
        '/(?<![\w-])(?:bg|text|border|ring|fill|stroke|divide|outline|from|to|via|placeholder|accent|caret)-(?:paper|surface|ink|soft|faint|line|badge|ok|warn|busy|tools|servers|brand|setup)(?:-(?:tint|line|hover|muted))?(?:\/\d+)?(?![\w-])/'
    );

    expect($offences)->toBe([]);
});

test('no page uses an arbitrary pixel font size', function (): void {
    expect(designGuardOffences('/(?<![\w-])text-\[\d+(?:\.\d+)?px\]/'))->toBe([]);
});
