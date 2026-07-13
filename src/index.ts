import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({
   apiKey: process.env['ANTHROPIC_API_KEY'],
});

const message = await client.messages.create({
    max_tokens: 1024,
    messages: [{role: 'user', content: 'Hello, World'}],
    model: 'claude-sonnet-5'
});

console.log(message);