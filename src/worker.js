const HTML_PAGE = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>cf_ai_arguvista</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body {
        font-family: system-ui, sans-serif;
        max-width: 800px;
        margin: 0 auto;
        padding: 1rem;
      }
      #messages {
        border: 1px solid #ddd;
        padding: 1rem;
        height: 400px;
        overflow-y: auto;
        margin-bottom: 1rem;
        white-space: pre-wrap;
      }
      .user {
        font-weight: bold;
        margin-top: 0.5rem;
      }
      .bot {
        margin-left: 0.5rem;
      }
      form {
        display: flex;
        gap: 0.5rem;
      }
      textarea {
        flex: 1;
        resize: vertical;
      }
    </style>
  </head>
  <body>
    <h1>cf_ai_arguvista</h1>
    <p>
      Paste an argument, debate, or opinion. The AI will summarize and track
      your conversation.
    </p>

    <div id="messages"></div>

    <form id="chat-form">
      <textarea
        id="input"
        rows="3"
        placeholder="Type your argument or question..."
      ></textarea>
      <button type="submit">Send</button>
    </form>

    <script>
      const messagesDiv = document.getElementById("messages");
      const form = document.getElementById("chat-form");
      const input = document.getElementById("input");

      let conversationId =
        localStorage.getItem("arguvista_conversation_id") ||
        (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
      localStorage.setItem("arguvista_conversation_id", conversationId);

      const API_URL = "/api/chat";

      function appendMessage(role, text) {
        const div = document.createElement("div");
        if (role === "user") {
          div.className = "user";
          div.textContent = "You: " + text;
        } else {
          div.className = "bot";
          div.textContent = "ArguVista: " + text;
        }
        messagesDiv.appendChild(div);
        messagesDiv.scrollTop = messagesDiv.scrollHeight;
      }

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;

        appendMessage("user", text);
        input.value = "";

        try {
          const res = await fetch(API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ conversationId, text }),
          });

          const data = await res.json();
          if (data.reply) {
            appendMessage("bot", data.reply);
          } else if (data.error) {
            appendMessage("bot", "Server error: " + data.error);
          } else {
            appendMessage("bot", "Unknown server response.");
          }
        } catch (err) {
          console.error(err);
          appendMessage("bot", "Error talking to server.");
        }
      });
    </script>
  </body>
</html>`;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Serve the simple chat UI
    if (url.pathname === "/" && request.method === "GET") {
      return new Response(HTML_PAGE, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=UTF-8" },
      });
    }

    // Chat API endpoint
    if (url.pathname === "/api/chat") {
      return handleChat(request, env);
    }

    return new Response("Not found", { status: 404 });
  },
};

async function handleChat(request, env) {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
  };

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "Invalid JSON body" }),
      {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      }
    );
  }

  const { conversationId, text } = body;

  if (!conversationId || !text) {
    return new Response(
      JSON.stringify({ error: "conversationId and text are required" }),
      {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      }
    );
  }

  const key = `conv:${conversationId}`;

  try {
    // 1) Load previous conversation from KV (memory)
    const history = (await env.arguvista_kv.get(key)) || "";

    const prompt = `
You are ArguVista, an AI that helps users analyze and summarize arguments.

Conversation so far:
${history}

New user message:
"${text}"

1. Briefly summarize the user's main point.
2. List key arguments as bullet points.
3. If relevant, show pros vs cons.
Keep it clear and concise.
`;

    // 2) Call Workers AI (Llama 3.1 instruct model with messages API)
    const { response } = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
      messages: [
        {
          role: "system",
          content:
            "You are ArguVista, a helpful assistant that summarizes and analyzes arguments.",
        },
        { role: "user", content: prompt },
      ],
    });

    const answer =
      typeof response === "string" ? response : JSON.stringify(response);

    // 3) Save updated history back to KV
    const newHistory =
      history +
      `\nUser: ${text}\nArguVista: ${answer}\n------------------------\n`;

    await env.arguvista_kv.put(key, newHistory);

    // 4) Return reply to frontend
    return new Response(JSON.stringify({ reply: answer }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
    } catch (err) {
    console.error("AI error:", err);

    const fallbackAnswer = `
[Fallback response – AI model was unavailable]

Main point (detected from your message):
${text}

Basic argument structure:
- Claim: ${text}
- Support: You can add reasons, examples, or evidence.
- Counterpoint: Think about what someone who disagrees might argue.
- Response: How would you respond to that counterpoint?
`.trim();

    const history = (await env.arguvista_kv.get(key)) || "";
    const newHistory =
      history +
      `\nUser: ${text}\nArguVista (fallback): ${fallbackAnswer}\n------------------------\n`;

    await env.arguvista_kv.put(key, newHistory);

    return new Response(
      JSON.stringify({
        reply: fallbackAnswer,
        error: String(err),
      }),
      {
        status: 200,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      }
    );
  }
}
