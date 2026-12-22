import { nodeProblemOf } from './node-gate.js';

const STOP_LINE = 'Setup stopped. Nothing was written to the projects folder.';

const problem = nodeProblemOf(process.versions.node);
if (problem === null) {
  const { runSetup, depsOf } = await import('./run.js');
  process.exitCode = await runSetup(
    process.argv.slice(2),
    depsOf({ env: process.env, platform: process.platform }),
  );
} else {
  console.log(problem);
  console.log(STOP_LINE);
  process.exitCode = 1;
}
