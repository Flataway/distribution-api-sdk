/**
 * The OnSeason command line, shipped with the SDK:
 *
 *     npx @onseason/distribution-api-sdk setup     # guided one-time setup, then the go-live check
 *     npx @onseason/distribution-api-sdk check     # the go-live check
 *
 * Node only; the library itself never loads it.
 */
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';

import { type Environment, OnSeason } from './client';
import { OnSeasonError } from './core/errors';
import { VERSION } from './core/version';
import { envFile } from './cli/env_file';
import {
    Cancelled,
    describeChanged,
    type Io,
    parseCommission,
    parseEvents,
    runCheck,
    runSetup,
    WEBHOOK_EVENTS,
} from './cli/setup';

const HELP = `OnSeason Distribution API, ${VERSION}

Usage
  npx @onseason/distribution-api-sdk setup [options]   Guided setup: webhook and its events, secret, saving to .env,
                                                       commission, a test delivery; then the go-live check
  npx @onseason/distribution-api-sdk check [options]   The go-live check: key, webhook, listings

Run setup again any time: each step shows what is set now, and Enter keeps it.
On PRODUCTION, setup in a terminal asks once before it changes anything.
Both exit 0 when you're ready, 2 when the go-live check fails, and 1 when they stop.

Options
  --environment STAGING|PRODUCTION   Which API (default: ONSEASON_ENVIRONMENT, or STAGING)
  --base-url <url>                   Another API address instead
  --webhook-url <url>                Set your webhook URL (creates the webhook if you have none)
  --events <list>                    What your webhook receives: "all", or event types, comma-separated:
                                     ${Object.values(WEBHOOK_EVENTS).map(({ type }) => type.replace('channel.', '')).join(', ')}
  --commission <percent>             Set your commission
  --rotate-secret                    Replace your webhook secret
  --dotenv <path>                    Save your key, environment and any new webhook secret there
                                     (asked in a terminal; default .env.local if there is one, else .env)
  --test                             Send a signed test delivery to your webhook
  --no-input                         Ask nothing: apply the options above only (the default when not in a terminal)
  -h, --help                         This help

Your API key comes from ONSEASON_API_KEY, then the env file, or the setup asks for it.`;

function terminalIo(): Io & { close(): void } {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let closed = false;
    rl.on('close', () => {
        closed = true;
    });
    // Ctrl-C ends the questions the same way as Ctrl-D.
    rl.on('SIGINT', () => rl.close());
    const prompt = async (text: string): Promise<string> => {
        if (closed) throw new Cancelled();
        try {
            return await rl.question(text);
        } catch (error) {
            if (closed) throw new Cancelled();
            throw error;
        }
    };
    return {
        print: (line = '') => console.log(line),
        async ask(question, fallback) {
            const answer = (await prompt(fallback ? `${question} [${fallback}]: ` : `${question}: `)).trim();
            return answer || fallback || '';
        },
        async confirm(question, fallback) {
            const answer = (await prompt(`${question} ${fallback ? '[Y/n]' : '[y/N]'}: `)).trim().toLowerCase();
            return answer ? answer.startsWith('y') : fallback;
        },
        close: () => rl.close(),
    };
}

/** Reads a line without showing it: each character shows as a star. */
function readHidden(question: string): Promise<string> {
    const { stdin, stdout } = process;
    stdout.write(`${question}: `);
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    let value = '';
    return new Promise((resolve, reject) => {
        const finish = (outcome: () => void) => {
            stdin.off('data', onData);
            stdin.setRawMode(false);
            stdin.pause();
            stdout.write('\n');
            outcome();
        };
        const onData = (chunk: string) => {
            for (const character of chunk) {
                if (character === '\r' || character === '\n') return finish(() => resolve(value.trim()));
                // Ctrl-C, Ctrl-D
                if (character === '\u0003' || character === '\u0004') return finish(() => reject(new Cancelled()));
                if (character === '\u007f' || character === '\b') {
                    if (value) {
                        value = value.slice(0, -1);
                        stdout.write('\b \b');
                    }
                    continue;
                }
                value += character;
                stdout.write('*');
            }
        };
        stdin.on('data', onData);
    });
}

function isEnvironment(value: string): value is Environment {
    return value === 'STAGING' || value === 'PRODUCTION';
}

const plainIo: Io = {
    print: (line = '') => console.log(line),
    ask: async (_question, fallback) => fallback ?? '',
    confirm: async (_question, fallback) => fallback,
};

function parseCommandLine() {
    return parseArgs({
        allowPositionals: true,
        options: {
            environment: { type: 'string' },
            'base-url': { type: 'string' },
            'webhook-url': { type: 'string' },
            events: { type: 'string' },
            commission: { type: 'string' },
            dotenv: { type: 'string' },
            'rotate-secret': { type: 'boolean' },
            test: { type: 'boolean' },
            'no-input': { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
    });
}

async function main(): Promise<number> {
    let parsed: ReturnType<typeof parseCommandLine>;
    try {
        parsed = parseCommandLine();
    } catch (error) {
        // Node's own message, first sentence only: "Unknown option '--x'".
        console.error(`${(error as Error).message.split('. ')[0]}. See --help.`);
        return 1;
    }
    const { values, positionals } = parsed;
    const command = positionals[0];
    if (values.help || (command !== 'setup' && command !== 'check')) {
        console.log(HELP);
        return values.help ? 0 : 1;
    }

    let events;
    try {
        events = values.events === undefined ? undefined : parseEvents(values.events);
    } catch (error) {
        console.error((error as Error).message);
        return 1;
    }
    const commission = values.commission === undefined ? undefined : parseCommission(values.commission);
    if (values.commission !== undefined && commission === undefined) {
        console.error(`--commission is a percentage, such as 10, not "${values.commission}".`);
        return 1;
    }

    const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY && !values['no-input']);
    let terminal: ReturnType<typeof terminalIo> | undefined;
    /** What setup already changed, to say so if it stops midway. */
    const changed: string[] = [];
    try {
        // Read for your key on a second run; saved to only when asked (or --dotenv).
        // Not --env-file: Node takes that one as its own, even after the script name.
        const env = envFile(values.dotenv ?? (existsSync('.env.local') ? '.env.local' : '.env'));
        const saved = await env.read();
        let apiKey = process.env.ONSEASON_API_KEY ?? saved.ONSEASON_API_KEY;
        // Before the questions start: the hidden read has the terminal to itself.
        if (!apiKey && interactive) apiKey = await readHidden('Your API key');
        terminal = interactive ? terminalIo() : undefined;
        if (!apiKey) {
            console.error('Set ONSEASON_API_KEY, or run this in a terminal to be asked for it.');
            return 1;
        }
        const baseUrl = values['base-url'] ?? process.env.ONSEASON_BASE_URL ?? saved.ONSEASON_BASE_URL;
        const environment = values.environment ?? process.env.ONSEASON_ENVIRONMENT ?? saved.ONSEASON_ENVIRONMENT ?? 'STAGING';
        const where = baseUrl ? { baseUrl } : isEnvironment(environment) ? { environment } : undefined;
        if (!where) {
            console.error(`The environment is STAGING or PRODUCTION, exactly, not "${environment}".`);
            return 1;
        }
        const onseason = new OnSeason({ apiKey, ...where });
        console.log(`OnSeason Distribution API: ${baseUrl ?? environment}\n`);

        const production = !baseUrl && environment === 'PRODUCTION';
        const ready = command === 'check'
            ? await runCheck(onseason, plainIo, production)
            : await runSetup(onseason, terminal ?? plainIo, {
                  interactive,
                  flags: {
                      ...(values['webhook-url'] && { webhookUrl: values['webhook-url'] }),
                      ...(events && { events }),
                      ...(commission !== undefined && { commission }),
                      rotateSecret: values['rotate-secret'],
                      test: values.test,
                      saveEnv: values.dotenv !== undefined,
                  },
                  // Without a terminal, only an env file you name is written to.
                  ...((interactive || values.dotenv !== undefined) && { env }),
                  connection: { ONSEASON_API_KEY: apiKey, ...(baseUrl ? { ONSEASON_BASE_URL: baseUrl } : { ONSEASON_ENVIRONMENT: environment }) },
                  production,
                  changed,
              });
        return ready ? 0 : 2;
    } catch (error) {
        if (!(error instanceof Cancelled)) {
            console.error(error instanceof OnSeasonError ? `${error.name}: ${error.message}` : error);
        }
        // check changes nothing, so only setup says what it had done.
        if (command === 'setup' || error instanceof Cancelled) {
            const stopped = error instanceof Cancelled ? '\nStopped.' : 'Stopped.';
            console.log(
                changed.length > 0
                    ? `${stopped} Already done: ${describeChanged(changed)}. Nothing else was changed.`
                    : `${stopped} Nothing was changed.`,
            );
        }
        return 1;
    } finally {
        terminal?.close();
    }
}

process.exitCode = await main();
