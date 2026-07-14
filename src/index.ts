import 'dotenv/config';
import { runAgentLoop } from './agent/loop.js';

const userMessage = 'Can I afford a $450,000 house with a $50,000 down payment, a 6.5% interest rate, and a monthly budget of $3000?';

runAgentLoop(userMessage);