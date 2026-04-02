export interface Message {
  id?: string;
  model?: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  created_at?: Date;
}

export interface AssistantResponse {
  model: string;
  created_at: Date;
  message: {
    role: "user" | "assistant";
    content: string;
  };
  done: boolean;
  done_reason: string;
  total_duration: EpochTimeStamp;
  load_duration: EpochTimeStamp;
  prompt_eval_count: number;
  prompt_eval_duration: EpochTimeStamp;
  eval_count: number;
  eval_duration: EpochTimeStamp;
}

export interface Query {
  id: string;
}
