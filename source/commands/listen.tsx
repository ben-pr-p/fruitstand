import React, {useEffect, useState} from 'react';
import {Text, useApp} from 'ink';
import zod from 'zod';
import {
	transcribe,
	DEFAULT_MODEL,
	DEFAULT_ENCODING,
	DEFAULT_SAMPLE_RATE,
} from '../lib/transcribe.js';

export const description = 'Debug: raw voice transcription output';

export const options = zod.object({
	model: zod
		.string()
		.default(DEFAULT_MODEL)
		.describe('Model ID'),
	encoding: zod
		.string()
		.default(DEFAULT_ENCODING)
		.describe('Audio encoding'),
	sampleRate: zod
		.number()
		.default(DEFAULT_SAMPLE_RATE)
		.describe('Sample rate in Hz'),
	bias: zod
		.array(zod.string())
		.optional()
		.describe('Words/phrases to bias transcription toward (context bias)'),
	until: zod
		.string()
		.optional()
		.describe('Stop word — exit when this word is spoken (case-insensitive)'),
});

type Props = {
	options: zod.infer<typeof options>;
};

function stripStopWord(text: string, stopWord: string): string {
	const pattern = new RegExp(
		`\\s*\\b${stopWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b[\\s.,!?]*$`,
		'i',
	);
	return text.replace(pattern, '');
}

export default function Listen({options: opts}: Props) {
	const {exit} = useApp();
	const [transcript, setTranscript] = useState('');
	const [status, setStatus] = useState('Listening... (Ctrl+C to stop)');
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		let fullText = '';

		async function run() {
			try {
				for await (const event of transcribe({
					model: opts.model,
					encoding: opts.encoding,
					sampleRate: opts.sampleRate,
					contextBias: opts.bias,
				})) {
					if (cancelled) break;

					if (event.type === 'transcription.text.delta') {
						const delta = (event as {text: string}).text;
						fullText += delta;

						if (opts.until) {
							const pattern = new RegExp(
								`\\b${opts.until.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
								'i',
							);
							if (pattern.test(fullText)) {
								setTranscript(stripStopWord(fullText, opts.until));
								setStatus('Done.');
								exit();
								return;
							}
						}

						setTranscript(fullText);
						continue;
					}

					if (event.type === 'transcription.done') {
						setStatus('Done.');
						break;
					}

					if (event.type === 'error') {
						const err = event as {error: {message: string | unknown}};
						const errorMessage =
							typeof err.error.message === 'string'
								? err.error.message
								: JSON.stringify(err.error.message);
						setError(`Transcription error: ${errorMessage}`);
						break;
					}
				}
			} catch (err: unknown) {
				const message = err instanceof Error ? err.message : String(err);
				setError(message);
			}
		}

		void run();

		return () => {
			cancelled = true;
		};
	}, []);

	if (error) {
		return <Text color="red">{error}</Text>;
	}

	return (
		<Text>
			<Text dimColor>{status}</Text>
			{'\n'}
			{transcript}
		</Text>
	);
}
