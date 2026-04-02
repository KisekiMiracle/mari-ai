import { Message } from "~~/server/schema/chat";
import { client } from "../../utils/db";
import { readFile } from "fs/promises";
import { resolve } from "path";

import { tools } from "~~/server/config/tools";

interface Query {
  id: string;
}

function extractToolCall(text: string) {
  if (!text) return null;

  const cleaned = text.replace(/```json|```/g, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);

  if (!match) return null;

  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

export default defineEventHandler(async (event) => {
  const promptPath = resolve("server/config/system.json");
  const promptFile = await readFile(promptPath, "utf-8");
  const prompt = JSON.parse(promptFile);

  const ollama = useOllama();

  try {
    const body = await readBody<Message>(event);
    const { id } = getQuery<Query>(event);

    // =========================
    // Save user message
    // =========================
    const message = (
      await client.query(
        /* sql */ `INSERT INTO messages (conversation_id, role, content)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [id, body.role, body.content],
      )
    ).rows[0];

    // =========================
    // Embedding
    // =========================
    const embeddingRes = await fetch(
      "http://192.168.18.6:11434/api/embeddings",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "nomic-embed-text",
          prompt: body.content,
        }),
      },
    );

    const embeddingData = await embeddingRes.json();

    if (!embeddingData.embedding) {
      throw createError({ statusCode: 500, message: "Embedding failed" });
    }

    const embeddingString = `[${embeddingData.embedding.join(",")}]`;

    await client.query(
      /* sql */ `INSERT INTO message_embeddings (message_id, embedding)
       VALUES ($1, $2)`,
      [message.id, embeddingString],
    );

    // =========================
    // 🧠 TOOL DECISION STEP
    // =========================
    const { message: toolDecision } = await ollama.chat({
      model: body.model ?? "gemma3:4b",
      messages: [
        {
          role: "system",
          content: `${prompt.execution}\n\n${prompt.tools}`,
        },
        {
          role: "user",
          content: body.content,
        },
      ],
    });

    const toolCall = extractToolCall(toolDecision.content);

    let toolResult: any = null;

    // =========================
    // ⚙️ TOOL EXECUTION
    // =========================
    if (toolCall?.tool && toolCall.tool in tools) {
      const toolFn = tools[toolCall.tool as keyof typeof tools];

      try {
        toolResult = toolFn();
      } catch (err) {
        toolResult = `Tool execution error: ${err}`;
      }
    }

    // =========================
    // 🧠 MEMORY (semantic)
    // =========================
    const history = await client.query(
      /* sql */ `
      SELECT DISTINCT ON (messages.content) messages.content
      FROM messages
      JOIN message_embeddings me ON me.message_id = messages.id
      WHERE messages.id != $2
        AND messages.role = 'user'
        AND me.embedding <-> $1 < 0.7
      ORDER BY
        messages.content,
        me.embedding <-> $1,
        messages.created_at ASC
      LIMIT 5;
      `,
      [embeddingString, message.id],
    );

    const context = history.rows.length
      ? [
          "Relevant past conversations:",
          ...history.rows.map((e: Message) => `- ${e.content}`),
        ].join("\n")
      : "";

    // =========================
    // 🧠 RECENT CHAT
    // =========================
    const recentLogs = await client.query(
      /* sql */ `
      SELECT role, content
      FROM messages
      WHERE conversation_id = $1
      ORDER BY created_at DESC
      LIMIT 5;
      `,
      [id],
    );

    const recentChats = recentLogs.rows.reverse();

    // =========================
    // 🧠 FINAL LLM CALL
    // =========================
    const { message: finalMessage } = await ollama.chat({
      model: body.model ?? "gemma3:4b",
      messages: [
        { role: "system", content: prompt.base },
        { role: "system", content: prompt.personality },
        { role: "system", content: prompt.memory },
        ...(toolResult
          ? [
              {
                role: "system",
                content: `Tool result: ${JSON.stringify(toolResult)}`,
              },
            ]
          : []),
        ...(context ? [{ role: "system", content: context }] : []),
        ...recentChats,
        { role: "user", content: body.content },
      ],
      stream: false,
    });

    // =========================
    // Save assistant
    // =========================
    const assistantMessage = (
      await client.query(
        /* sql */ `INSERT INTO messages (conversation_id, role, content)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [id, finalMessage.role, finalMessage.content],
      )
    ).rows[0];

    // =========================
    // Save embedding
    // =========================
    const emb2 = await fetch("http://192.168.18.6:11434/api/embeddings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "nomic-embed-text",
        prompt: finalMessage.content,
      }),
    });

    const emb2Data = await emb2.json();

    if (emb2Data.embedding) {
      const embStr = `[${emb2Data.embedding.join(",")}]`;

      await client.query(
        /* sql */ `INSERT INTO message_embeddings (message_id, embedding)
         VALUES ($1, $2)`,
        [assistantMessage.id, embStr],
      );
    }

    return {
      success: true,
      response: finalMessage,
      toolCall,
      toolResult,
    };
  } catch (error) {
    throw createError({
      statusCode: 500,
      message: error as string,
    });
  }
});
