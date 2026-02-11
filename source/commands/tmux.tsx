import React from 'react';
import {Text} from 'ink';
import zod from 'zod';

export const isDefault = true;
export const description = 'Launch Claude Code with voice control in a tmux session';

export const options = zod.object({
	continue: zod.boolean().default(false).describe('Continue the most recent conversation'),
	resume: zod.string().optional().describe('Resume a specific conversation by ID'),
	send: zod.string().optional().describe('Override keyword for sending messages (default: banana)'),
	interrupt: zod.string().optional().describe('Override keyword for interrupting (default: avocado)'),
	clear: zod.string().optional().describe('Override keyword for clearing buffer (default: papaya)'),
	slashClear: zod.string().optional().describe('Override keyword for /clear (default: kiwi)'),
	toggleMode: zod.string().optional().describe('Override keyword for toggling mode (default: mango)'),
});

type Props = {
	options: zod.infer<typeof options>;
};

function randomSessionName(): string {
	const chars = 'abcdefghijklmnopqrstuvwxyz';
	let name = 'fs-';
	for (let i = 0; i < 6; i++) {
		name += chars[Math.floor(Math.random() * chars.length)];
	}
	return name;
}

async function spawnTmuxLayout(opts: zod.infer<typeof options>): Promise<void> {
	const sessionName = randomSessionName();
	const cliPath = new URL('../cli.tsx', import.meta.url).pathname;
	const bunPath = process.argv[0] || 'bun';

	const claudeArgs = ['claude', '--dangerously-skip-permissions'];
	if (opts.continue) {
		claudeArgs.push('--continue');
	}
	if (opts.resume) {
		claudeArgs.push('--resume', opts.resume);
	}

	// Create a detached tmux session running Claude Code in the main pane
	const createResult = Bun.spawnSync([
		'tmux', 'new-session', '-d', '-s', sessionName,
		'-x', String(process.stdout.columns || 120),
		'-y', String(process.stdout.rows || 40),
		...claudeArgs,
	]);

	if (createResult.exitCode !== 0) {
		const stderr = createResult.stderr.toString();
		if (stderr.includes('duplicate session')) {
			console.error(`tmux session "${sessionName}" already exists. Kill it first: tmux kill-session -t ${sessionName}`);
		} else {
			console.error(`Failed to create tmux session: ${stderr}`);
		}
		process.exit(1);
	}

	// Enable mouse support so scrolling works naturally
	Bun.spawnSync(['tmux', 'set-option', '-t', sessionName, 'mouse', 'on']);

	// Increase scroll-back buffer (default is 2000)
	Bun.spawnSync(['tmux', 'set-option', '-t', sessionName, 'history-limit', '50000']);

	// Split a bottom pane (fixed 5 rows) for voice-input.
	// Claude stays as pane 0 (top), voice-input becomes pane 1 (bottom).
	const voiceInputArgs = [bunPath, cliPath, 'voice-input'];
	if (opts.send) voiceInputArgs.push('--send', opts.send);
	if (opts.interrupt) voiceInputArgs.push('--interrupt', opts.interrupt);
	if (opts.clear) voiceInputArgs.push('--clear', opts.clear);
	if (opts.slashClear) voiceInputArgs.push('--slash-clear', opts.slashClear);
	if (opts.toggleMode) voiceInputArgs.push('--toggle-mode', opts.toggleMode);

	const splitResult = Bun.spawnSync([
		'tmux', 'split-window', '-v', '-l', '5',
		'-e', `HFA_TARGET_PANE=${sessionName}:0.0`,
		'-t', `${sessionName}:0`,
		...voiceInputArgs,
	]);

	if (splitResult.exitCode !== 0) {
		console.error(`Failed to split tmux pane: ${splitResult.stderr.toString()}`);
		Bun.spawnSync(['tmux', 'kill-session', '-t', sessionName]);
		process.exit(1);
	}

	// When the Claude pane exits (Ctrl+C, /exit, etc.), kill the whole session
	Bun.spawnSync([
		'tmux', 'set-hook', '-t', sessionName,
		'pane-exited', `kill-session -t ${sessionName}`,
	]);

	// Focus the top pane (Claude Code) so it gets keyboard input
	Bun.spawnSync(['tmux', 'select-pane', '-t', `${sessionName}:0.0`]);

	// Attach to the session
	const attach = Bun.spawn(['tmux', 'attach-session', '-t', sessionName], {
		stdin: 'inherit',
		stdout: 'inherit',
		stderr: 'inherit',
	});

	const exitCode = await attach.exited;

	// Cleanup on detach/exit
	Bun.spawnSync(['tmux', 'kill-session', '-t', sessionName]);

	process.exit(exitCode);
}

export default function Tmux({options: opts}: Props) {
	void spawnTmuxLayout(opts);
	return <Text dimColor>Starting tmux session...</Text>;
}
