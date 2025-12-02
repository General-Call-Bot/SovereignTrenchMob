import readline from 'readline';
import { commandProcessor } from './commandProcessor.js';
import { logInfo, logSuccess } from '../utils/logger.js';

/**
 * Interactive command-line interface for companion
 */

export class CommandInterface {
  constructor() {
    this.rl = null;
    this.isActive = false;
  }

  /**
   * Start the interactive interface
   */
  start() {
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: '🤖 > '
    });

    this.isActive = true;

    logSuccess('🤖 Interactive Companion Interface Started');
    logInfo('Type "help" for available commands, or ask questions about the market.');
    logInfo('');

    this.rl.prompt();

    this.rl.on('line', async (line) => {
      const command = line.trim();
      
      if (!command) {
        this.rl.prompt();
        return;
      }

      if (command.toLowerCase() === 'exit' || command.toLowerCase() === 'quit') {
        logInfo('Goodbye!');
        this.stop();
        return;
      }

      try {
        const response = await commandProcessor.processCommand(command);
        console.log('\n' + response + '\n');
      } catch (error) {
        console.log(`\n❌ Error: ${error.message}\n`);
      }

      this.rl.prompt();
    });

    this.rl.on('close', () => {
      this.stop();
    });
  }

  /**
   * Stop the interface
   */
  stop() {
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
    this.isActive = false;
  }
}

export const commandInterface = new CommandInterface();
export default commandInterface;
