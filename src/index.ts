import './env.js'; // must be first - loads .env before client.ts reads process.env
import readline from 'node:readline/promises';
import { createConversation } from './agent/conversation.js';

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

let conversation = createConversation();

console.log('Writing assistant. Type your message, or:');
console.log('  /paste  start a multi-line block; end it with a single "." on its own line');
console.log('  /new    start a fresh conversation');
console.log('  /exit   quit\n');

// Only animate when stdout is a TTY - piped input (scripted verification,
// `printf ... | npx tsx`) would otherwise fill the transcript with dots.
const isTTY = process.stdout.isTTY;

async function respond(input: string): Promise<void> {
    const spinner = isTTY
        ? setInterval(() => process.stdout.write('.'), 500)
        : undefined;

    const clearSpinner = () => {
        if (spinner !== undefined) {
            clearInterval(spinner);
            process.stdout.write('\r\x1b[K');
        }
    };

    try {
        const reply = await conversation.send(input);
        clearSpinner();
        console.log(`\n${reply}\n`);
    } catch (error) {
        clearSpinner();
        // Keep the REPL alive on an API error - losing the whole conversation
        // because one request failed would be worse than the error itself.
        console.error(`\n[error] ${error instanceof Error ? error.message : String(error)}\n`);
    }
}

// The async-iterator interface (rather than repeated rl.question()) is what
// makes both input modes work: it ends cleanly at EOF instead of throwing
// ERR_USE_AFTER_CLOSE, and it buffers piped lines while an await is in
// flight so none are dropped.
rl.setPrompt('> ');
rl.prompt();

// Multi-line capture. Without this, every newline is its own API turn, which
// fragments exactly the input this tool exists to receive - a pasted outline
// or a paragraph of prose becomes N separate messages instead of one piece of
// work to critique.
let pasteBuffer: string[] | undefined;

for await (const line of rl) {
    if (pasteBuffer !== undefined) {
        if (line.trim() === '.') {
            const block = pasteBuffer.join('\n').trim();
            pasteBuffer = undefined;
            if (block === '') {
                console.log('\nNothing to send.\n');
                rl.prompt();
                continue;
            }
            await respond(block);
        } else {
            // Preserve the line verbatim - indentation and blank lines are
            // meaningful in prose and outlines.
            pasteBuffer.push(line);
        }
        rl.prompt();
        continue;
    }

    const input = line.trim();

    if (input === '/exit') break;

    if (input === '') {
        rl.prompt();
        continue;
    }

    if (input === '/paste') {
        pasteBuffer = [];
        console.log('(multi-line mode - end with a single "." on its own line)');
        rl.prompt();
        continue;
    }

    if (input === '/new') {
        conversation = createConversation();
        console.log('\nStarted a fresh conversation.\n');
        rl.prompt();
        continue;
    }

    await respond(input);
    rl.prompt();
}

rl.close();
