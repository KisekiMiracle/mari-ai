import { client } from "../../utils/db";

export default defineEventHandler(async (event) => {
  try {
    await client.query(/* sql */ `CREATE EXTENSION IF NOT EXISTS vector;`);
    await client.query(/* sql */ `
        CREATE TABLE IF NOT EXISTS messages (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          conversation_id UUID,
          role TEXT,
          content TEXT,
          created_at TIMESTAMP DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS message_embeddings (
          id UUID PRIMARY KEY default gen_random_uuid(),
          message_id UUID REFERENCES messages(id),
          embedding VECTOR(768) -- depends on model!
        );
      `);

    return { success: true };
  } catch (error) {
    throw createError({
      statusCode: 500,
      message: error as string,
    });
  }
});
