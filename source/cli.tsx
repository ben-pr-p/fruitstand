#!/usr/bin/env bun
import {homedir} from 'os';
import {join} from 'path';
import Pastel from 'pastel';

// Load ~/.fruitstand as env vars (KEY=VALUE, one per line)
const configPath = join(homedir(), '.fruitstand');
const configFile = Bun.file(configPath);
if (await configFile.exists()) {
	const text = await configFile.text();
	for (const line of text.split('\n')) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const eq = trimmed.indexOf('=');
		if (eq === -1) continue;
		const key = trimmed.slice(0, eq).trim();
		const value = trimmed.slice(eq + 1).trim();
		if (key && !(key in process.env)) {
			process.env[key] = value;
		}
	}
}

const app = new Pastel({
	importMeta: import.meta,
});

await app.run();
