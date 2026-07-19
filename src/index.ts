import 'dotenv/config';
import { runAgentLoop } from './agent/loop.js';

const userMessage =
    "My protagonist is named Mira Voss, a marine biologist turned smuggler — " +
    "save that to the story bible. Then search the web for what marine " +
    "biologists actually study day-to-day, so I can make her expertise feel " +
    "authentic.";

const finalText = await runAgentLoop(userMessage);
console.log(finalText);
