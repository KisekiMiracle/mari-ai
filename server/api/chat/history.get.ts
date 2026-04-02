import { client } from "../../utils/db";

interface Query {
  id: string;
}

export default defineEventHandler(async (event) => {
  const { id } = getQuery<Query>(event);
  const history = await client.query(
    /* sql */ `
      SELECT role, content, created_at FROM messages
        WHERE conversation_id = $1;
    `,
    [id],
  );

  return { success: true, history: history.rows };
});
