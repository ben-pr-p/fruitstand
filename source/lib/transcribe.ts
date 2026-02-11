import yargs from 'yargs/yargs';
import {hideBin} from 'yargs/helpers';

import {
	AudioEncoding,
	RealtimeTranscription,
} from '@mistralai/mistralai/extra/realtime';

type Args = {
	model: string;
	encoding: string;
	sampleRate: number;
	apiKey?: string;
	baseUrl: string;
};

function parseArgs(): Args {
	const argv = yargs(hideBin(process.argv))
		.usage('Usage: $0 [options]')
		.option('model', {
			type: 'string',
			default: 'voxtral-mini-transcribe-realtime-2602',
			describe: 'Model ID',
		})
		.option('encoding', {
			type: 'string',
			default: AudioEncoding.PcmS16le,
			describe: 'Audio encoding',
		})
		.option('sample-rate', {
			type: 'number',
			default: 16000,
			describe: 'Sample rate in Hz',
		})
		.option('api-key', {
			type: 'string',
			default: process.env['MISTRAL_API_KEY'],
			describe: 'Mistral API key',
		})
		.option('base-url', {
			type: 'string',
			default: process.env['MISTRAL_BASE_URL'] ?? 'wss://api.mistral.ai',
			describe: 'API base URL',
		})
		.help()
		.parseSync();

	return {
		model: argv.model,
		encoding: argv.encoding,
		sampleRate: argv.sampleRate,
		apiKey: argv.apiKey,
		baseUrl: argv.baseUrl,
	};
}

export async function* captureAudio(
	sampleRate: number,
): AsyncGenerator<Uint8Array, void, unknown> {
	const recorder = Bun.spawn(
		[
			'rec',
			'-q',
			'-t',
			'raw',
			'-b',
			'16',
			'-e',
			'signed-integer',
			'-r',
			String(sampleRate),
			'-c',
			'1',
			'-',
		],
		{stdin: 'ignore', stdout: 'pipe', stderr: 'ignore'},
	);

	try {
		for await (const chunk of recorder.stdout) {
			yield new Uint8Array(chunk);
		}
	} catch (err) {
		const error = err as NodeJS.ErrnoException;
		if (error.code === 'ENOENT') {
			console.error(
				"\nError: 'rec' not found. Install SoX: brew install sox (macOS) or apt install sox (Linux)",
			);
			process.exit(1);
		}
		throw err;
	} finally {
		recorder.kill();
	}
}

function clearLine(): void {
	process.stdout.write('\x1b[2K\r');
}

async function main(): Promise<void> {
	const args = parseArgs();

	const apiKey = args.apiKey ?? process.env['MISTRAL_API_KEY'];
	if (!apiKey) {
		console.error(
			'Missing MISTRAL_API_KEY. Set the environment variable or pass --api-key.',
		);
		process.exit(1);
	}

	const client = new RealtimeTranscription({
		apiKey: apiKey,
		serverURL: args.baseUrl,
	});

	console.log('Listening... (Ctrl+C to stop)\n');

	const audioStream = captureAudio(args.sampleRate);

	process.on('SIGINT', () => {
		clearLine();
		console.log('\nStopped.');
		process.exit(0);
	});

	try {
		for await (const event of client.transcribeStream(audioStream, args.model, {
			audioFormat: {
				encoding: args.encoding,
				sampleRate: args.sampleRate,
			},
		})) {
			if (event.type === 'transcription.text.delta') {
				process.stdout.write(event.text);
				continue;
			}
			if (event.type === 'transcription.done') {
				process.stdout.write('\n');
				break;
			}
			if (event.type === 'error') {
				const errorMessage =
					typeof event.error.message === 'string'
						? event.error.message
						: JSON.stringify(event.error.message);
				console.error(`\nTranscription error: ${errorMessage}`);
				process.exitCode = 1;
				break;
			}
		}
	} finally {
		await audioStream.return?.();
	}
}

export {AudioEncoding, RealtimeTranscription};

import {RealtimeEvent} from '@mistralai/mistralai/extra/realtime';
export const DEFAULT_MODEL = 'voxtral-mini-transcribe-realtime-2602';
export const DEFAULT_ENCODING = AudioEncoding.PcmS16le;
export const DEFAULT_SAMPLE_RATE = 16_000;
export const DEFAULT_BASE_URL = 'wss://api.mistral.ai';

export type TranscribeOptions = {
	apiKey?: string;
	serverURL?: string;
	model?: string;
	encoding?: string;
	sampleRate?: number;
	contextBias?: string[];
};

export async function* transcribe(
	opts: TranscribeOptions = {},
): AsyncGenerator<RealtimeEvent, void, unknown> {
	const apiKey = opts.apiKey ?? process.env['MISTRAL_API_KEY'];
	if (!apiKey) {
		throw new Error('Missing MISTRAL_API_KEY. Set the environment variable.');
	}

	const model = opts.model ?? DEFAULT_MODEL;
	const encoding = opts.encoding ?? DEFAULT_ENCODING;
	const sampleRate = opts.sampleRate ?? DEFAULT_SAMPLE_RATE;
	const serverURL = opts.serverURL ?? DEFAULT_BASE_URL;

	const client = new RealtimeTranscription({
		apiKey,
		serverURL,
	});

	const audioStream = captureAudio(sampleRate);

	const connection = await client.connect(model, {
		audioFormat: {encoding, sampleRate},
	});

	if (opts.contextBias && opts.contextBias.length > 0) {
		// Send context_bias via a raw session.update message
		const ws = (connection as any).websocket;
		const msg = JSON.stringify({
			type: 'session.update',
			session: {context_bias: opts.contextBias},
		});
		await new Promise<void>((resolve, reject) => {
			ws.send(msg, (err: Error | undefined) => {
				if (err) reject(err);
				else resolve();
			});
		});
	}

	let stopRequested = false;
	const sendAudioTask = (async () => {
		try {
			for await (const chunk of audioStream) {
				if (stopRequested || connection.isClosed) break;
				await connection.sendAudio(chunk);
			}
		} finally {
			await connection.endAudio();
		}
	})();

	try {
		for await (const event of connection) {
			yield event;
			if (event.type === 'transcription.done' || event.type === 'error') {
				break;
			}
		}
	} finally {
		stopRequested = true;
		await connection.close();
		await sendAudioTask;
		await audioStream.return?.();
	}
}

if (import.meta.main) {
	await main();
}
