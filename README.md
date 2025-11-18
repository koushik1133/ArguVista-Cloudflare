# cf_ai_arguvista

An AI-powered argument assistant built on Cloudflare.

- Uses **Workers AI** (Llama 3.x) to summarize and analyze arguments.
- Uses a **Cloudflare Worker** for coordination / workflow.
- Provides a **chat-style UI** for user input.
- Uses **Workers KV** to store conversation history (memory).

## How it works

1. User types an argument or message in the chat UI.
2. The frontend sends it to `/api/chat` on the Worker.
3. The Worker:
   - Loads previous conversation from `ARGUVISTA_KV`.
   - Calls `env.AI.run` with the full context and new message.
   - Saves updated history in KV.
   - Returns the AI reply.
4. The UI shows the AI response and continues the conversation.

## Running locally

1. Install dependencies:

   ```bash
   npm install
