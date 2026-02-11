import {spawn} from 'bun-pty';

// Create a new terminal
const terminal = spawn('bash', [], {
	name: 'xterm-256color',
	cols: 80,
	rows: 24,
});

// Handle data from the terminal
terminal.onData(data => {
	console.log('Received:', data);
});

// Handle terminal exit
terminal.onExit(({exitCode, signal}) => {
	console.log(`Process exited with code ${exitCode} and signal ${signal}`);
});

// Write to the terminal
terminal.write('echo Hello from Bun PTY\n');

// Resize the terminal
terminal.resize(100, 40);

// Kill the process when done
setTimeout(() => {
	terminal.kill();
}, 5000);
