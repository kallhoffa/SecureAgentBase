import chalk from 'chalk';

export class CLIError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CLIError';
  }
}

const REPORT_HINT =
  'Stuck? Report it with this output: https://github.com/kallhoffa/SecureAgentBase/issues/new/choose';

export function handleError(err: unknown): void {
  if (err instanceof CLIError) {
    console.error(chalk.red(`✖ ${err.message}`));
    console.error(chalk.dim(`ℹ ${REPORT_HINT}`));
    process.exit(1);
  }
  if (err instanceof Error) {
    console.error(chalk.red(`✖ ${err.message}`));
    if (process.env.DEBUG && err.stack) {
      console.error(chalk.dim(err.stack));
    }
    console.error(chalk.dim(`ℹ ${REPORT_HINT}`));
    process.exit(1);
  }
  console.error(chalk.red('✖ An unknown error occurred'));
  console.error(chalk.dim(`ℹ ${REPORT_HINT}`));
  process.exit(1);
}
