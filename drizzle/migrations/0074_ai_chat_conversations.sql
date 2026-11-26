CREATE TABLE public.ai_chat_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL DEFAULT 'New conversation' CHECK (char_length(title) BETWEEN 1 AND 120),
  assistant text NOT NULL DEFAULT 'business' CHECK (char_length(assistant) <= 40),
  language text NOT NULL DEFAULT 'English' CHECK (char_length(language) <= 40),
  pinned boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_chat_conversations_owner_idx ON public.ai_chat_conversations (business_id, user_id, updated_at DESC);

CREATE TABLE public.ai_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.ai_chat_conversations(id) ON DELETE CASCADE,
  business_id text NOT NULL,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 20000),
  model text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_chat_messages_conv_idx ON public.ai_chat_messages (conversation_id, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_chat_conversations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_chat_messages TO authenticated;
GRANT ALL ON public.ai_chat_conversations TO service_role;
GRANT ALL ON public.ai_chat_messages TO service_role;

ALTER TABLE public.ai_chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_chat_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Own AI chats in permitted businesses" ON public.ai_chat_conversations
  FOR ALL TO authenticated
  USING (user_id = auth.uid() AND public.has_business_permission(business_id, 'ai.use'))
  WITH CHECK (user_id = auth.uid() AND public.has_business_permission(business_id, 'ai.use'));

CREATE POLICY "Own AI chat messages" ON public.ai_chat_messages
  FOR ALL TO authenticated
  USING (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.ai_chat_conversations c WHERE c.id = conversation_id AND c.user_id = auth.uid() AND c.business_id = ai_chat_messages.business_id))
  WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.ai_chat_conversations c WHERE c.id = conversation_id AND c.user_id = auth.uid() AND c.business_id = ai_chat_messages.business_id));

CREATE OR REPLACE FUNCTION public.ai_chat_touch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
begin
  update public.ai_chat_conversations set updated_at = now() where id = new.conversation_id;
  return new;
end $$;
REVOKE EXECUTE ON FUNCTION public.ai_chat_touch() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER ai_chat_messages_touch AFTER INSERT ON public.ai_chat_messages FOR EACH ROW EXECUTE FUNCTION public.ai_chat_touch();