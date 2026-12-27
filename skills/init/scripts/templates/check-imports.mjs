import process from 'node:process';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

const config = '.gmstack/dependency-cruiser.json';
const result = spawnSync('depcruise', ['--config', config, '--output-type', 'json', process.argv[2]], {
	encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'],
});
if (result.error) {
	throw result.error;
}

const {modules, summary} = JSON.parse(result.stdout);
for (const {from, to} of JSON.parse(readFileSync(config, 'utf8')).forbidden) {
	const origin = from.pathNot ? from.pathNot[0] : from.path;
	for (const path of [origin, to.path]) {
		if (!path) {
			continue;
		}

		const match = new RegExp(path);
		if (!modules.some(m => match.test(m.source))) {
			throw new Error('No source matches ' + path);
		}
	}
}

for (const {rule, from, to} of summary.violations) {
	console.error(rule.name, from, '->', to);
}

console.log('Architecture:', modules.length, 'modules,', summary.error, 'errors');
if (result.status !== 0 || summary.error !== 0) {
	process.exitCode = 1;
}
