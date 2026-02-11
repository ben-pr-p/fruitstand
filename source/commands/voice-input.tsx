import React, {useEffect, useState} from 'react';
import {Text} from 'ink';
import zod from 'zod';
import {transcribe} from '../lib/transcribe.js';

const DEFAULT_SEND = 'banana';
const DEFAULT_INTERRUPT = 'avocado';
const DEFAULT_CLEAR = 'papaya';
const DEFAULT_SLASH_CLEAR = 'kiwi';
const DEFAULT_TOGGLE_MODE = 'mango';

export const description =
	'Voice input panel (used internally by tmux command)';

export const options = zod.object({
	send: zod.string().default(DEFAULT_SEND).describe(`Keyword to send message (default: ${DEFAULT_SEND})`),
	interrupt: zod.string().default(DEFAULT_INTERRUPT).describe(`Keyword to interrupt (default: ${DEFAULT_INTERRUPT})`),
	clear: zod.string().default(DEFAULT_CLEAR).describe(`Keyword to clear buffer (default: ${DEFAULT_CLEAR})`),
	slashClear: zod.string().default(DEFAULT_SLASH_CLEAR).describe(`Keyword to /clear conversation (default: ${DEFAULT_SLASH_CLEAR})`),
	toggleMode: zod.string().default(DEFAULT_TOGGLE_MODE).describe(`Keyword to toggle mode (default: ${DEFAULT_TOGGLE_MODE})`),
});

type Props = {
	options: zod.infer<typeof options>;
};

function stripTriggerWord(text: string, trigger: string): string {
	const pattern = new RegExp(`\\s*\\b${trigger}\\b[\\s.,!?]*$`, 'i');
	return text.replace(pattern, '').trim();
}

function sendText(text: string): void {
	const targetPane = process.env['HFA_TARGET_PANE'];
	if (targetPane) {
		Bun.spawnSync(['tmux', 'send-keys', '-t', targetPane, '-l', text]);
		Bun.spawnSync(['tmux', 'send-keys', '-t', targetPane, 'Enter']);
	} else {
		process.stderr.write(`${text}\n`);
	}
}

function sendEscape(): void {
	const targetPane = process.env['HFA_TARGET_PANE'];
	if (targetPane) {
		Bun.spawnSync(['tmux', 'send-keys', '-t', targetPane, 'Escape']);
	}
}

function sendSlashClear(): void {
	const targetPane = process.env['HFA_TARGET_PANE'];
	if (targetPane) {
		Bun.spawnSync(['tmux', 'send-keys', '-t', targetPane, '-l', '/clear']);
		Bun.spawnSync(['tmux', 'send-keys', '-t', targetPane, 'Enter']);
	}
}

function sendShiftTab(): void {
	const targetPane = process.env['HFA_TARGET_PANE'];
	if (targetPane) {
		Bun.spawnSync(['tmux', 'send-keys', '-t', targetPane, 'BTab']);
	}
}

export default function VoiceInput({options: opts}: Props) {
	const TRIGGER_SEND = opts.send;
	const TRIGGER_INTERRUPT = opts.interrupt;
	const TRIGGER_CLEAR = opts.clear;
	const TRIGGER_SLASH_CLEAR = opts.slashClear;
	const TRIGGER_TOGGLE_MODE = opts.toggleMode;
	const ALL_TRIGGERS = [
		TRIGGER_SEND,
		TRIGGER_INTERRUPT,
		TRIGGER_CLEAR,
		TRIGGER_SLASH_CLEAR,
		TRIGGER_TOGGLE_MODE,
	];

	const [status, setStatus] = useState('🎤 Listening...');
	const [lastSent, setLastSent] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		let transcriptBuffer = '';

		function matchTriggerLocal(text: string): string | null {
			for (const trigger of ALL_TRIGGERS) {
				const pattern = new RegExp(`\\b${trigger}\\b`, 'i');
				if (pattern.test(text)) return trigger;
			}
			return null;
		}

		async function run() {
			try {
				for await (const event of transcribe({})) {
					if (cancelled) break;

					if (event.type === 'transcription.text.delta') {
						const delta = (event as {text: string}).text;
						transcriptBuffer += delta;
						setStatus(`🎤 ${transcriptBuffer}`);

						const trigger = matchTriggerLocal(transcriptBuffer);
						if (trigger === TRIGGER_SEND) {
							const textToSend = stripTriggerWord(transcriptBuffer, trigger);
							transcriptBuffer = '';

							if (textToSend) {
								setLastSent(textToSend);
								setStatus(`✅ Sent: "${textToSend}"`);
								sendText(textToSend);
							} else {
								setStatus('🎤 Listening...');
							}

							setTimeout(() => {
								if (!cancelled) setStatus('🎤 Listening...');
							}, 2000);
						} else if (trigger === TRIGGER_INTERRUPT) {
							transcriptBuffer = '';
							setStatus('⛔ Interrupted');
							sendEscape();

							setTimeout(() => {
								if (!cancelled) setStatus('🎤 Listening...');
							}, 2000);
						} else if (trigger === TRIGGER_CLEAR) {
							transcriptBuffer = '';
							setStatus('🗑️  Cleared');

							setTimeout(() => {
								if (!cancelled) setStatus('🎤 Listening...');
							}, 2000);
						} else if (trigger === TRIGGER_SLASH_CLEAR) {
							transcriptBuffer = '';
							setStatus('🧹 /clear');
							sendSlashClear();

							setTimeout(() => {
								if (!cancelled) setStatus('🎤 Listening...');
							}, 2000);
						} else if (trigger === TRIGGER_TOGGLE_MODE) {
							transcriptBuffer = '';
							setStatus('🔀 Toggle mode');
							sendShiftTab();

							setTimeout(() => {
								if (!cancelled) setStatus('🎤 Listening...');
							}, 2000);
						}

						continue;
					}

					if (event.type === 'error') {
						const err = event as {error: {message: string | unknown}};
						const errorMessage =
							typeof err.error.message === 'string'
								? err.error.message
								: JSON.stringify(err.error.message);
						setStatus(`❌ ${errorMessage}`);
						break;
					}

					if (event.type === 'transcription.done') {
						setStatus('🎤 Restarting...');
						transcriptBuffer = '';
						if (!cancelled) {
							void run();
						}
						return;
					}
				}
			} catch (err: unknown) {
				const message = err instanceof Error ? err.message : String(err);
				setStatus(`❌ ${message}`);
			}
		}

		void run();

		return () => {
			cancelled = true;
		};
	}, []);

	return (
		<Text>
			<Text dimColor>{'─'.repeat(process.stdout.columns || 80)}</Text>
			{'\n'}
			<Text bold color="cyan">
				┃ fruitstand{' '}
			</Text>
			<Text dimColor>│</Text>
			<Text dimColor>
				{' '}
				<Text color="yellow">{TRIGGER_SEND}</Text>=send{' '}
				<Text color="red">{TRIGGER_INTERRUPT}</Text>=stop{' '}
				<Text color="blue">{TRIGGER_CLEAR}</Text>=clear{' '}
				<Text color="green">{TRIGGER_SLASH_CLEAR}</Text>=/clear{' '}
				<Text color="magenta">{TRIGGER_TOGGLE_MODE}</Text>=mode
			</Text>
			{lastSent && <Text dimColor> │ last: "{lastSent}"</Text>}
			{'\n'}
			<Text> {status} </Text>
		</Text>
	);
}
