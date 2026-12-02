/**
 * The env file the setup reads your key from and saves to: `.env.local`
 * when there is one (Next.js), else `.env`, or the one you name.
 */
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

export interface EnvFile {
    /** As shown to the user. */
    path: string;
    read(): Promise<Record<string, string>>;
    /** Sets these values, keeping the rest of the file as it is. */
    write(values: Record<string, string>): Promise<void>;
    /** Whether git ignores it: undefined outside a git repository, or without git. */
    ignoredByGit(): Promise<boolean | undefined>;
}

async function contents(path: string): Promise<string> {
    try {
        return await readFile(path, 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
        throw error;
    }
}

/** A value as a line can hold it: bare when it can be, else double-quoted. */
function quoted(value: string): string {
    return /^[\w.:/@+=-]*$/.test(value) ? value : JSON.stringify(value);
}

/**
 * The file's text with these values set: a key already there is changed on
 * its own line, a new one is added at the end. Comments and every other line
 * stay as they were.
 */
export function withValues(text: string, values: Record<string, string>): string {
    const left = new Map(Object.entries(values));
    const lines = text.split('\n').map((line) => {
        const key = /^\s*(?:export\s+)?([\w.-]+)\s*=/.exec(line)?.[1];
        if (key === undefined || !left.has(key)) return line;
        const value = left.get(key)!;
        left.delete(key);
        return `${key}=${quoted(value)}`;
    });
    while (lines.length > 0 && lines.at(-1) === '') lines.pop();
    for (const [key, value] of left) lines.push(`${key}=${quoted(value)}`);
    return `${lines.join('\n')}\n`;
}

export function envFile(path: string): EnvFile {
    return {
        path,
        read: async () => parseEnv(await contents(path)) as Record<string, string>,
        async write(values) {
            // A new file is readable by you only: it holds your key.
            await writeFile(path, withValues(await contents(path), values), { mode: 0o600 });
        },
        ignoredByGit: () =>
            new Promise((resolve) => {
                execFile('git', ['check-ignore', '-q', path], (error) => {
                    if (!error) return resolve(true);
                    // 1: not ignored; anything else: not a repository, or no git.
                    resolve(error.code === 1 ? false : undefined);
                });
            }),
    };
}
