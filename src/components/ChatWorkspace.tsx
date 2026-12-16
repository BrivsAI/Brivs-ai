import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, Copy, Loader2, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import { MarkdownContent } from './MarkdownContent';

const STARTER_PROMPTS = [
  'I want to start a clothing brand. Walk me through naming, first pieces, and launch steps.',
  'Explain how moving averages and RSI work in plain English.',
  'Help me plan a realistic, stress-free weekly schedule.',
  'Who created you and what can you help me do?',
];

export function ChatWorkspace() {
  const {
    conversations,
    activeConversationId,
    setActiveConversationId,
    startNewConversation,
    saveConversationTurn,
    deleteConversation,
    pendingChatPrompt,
    setPendingChatPrompt,
    incrementUsage,
    launchMakeWithIdea,
    personalProfile,
    setPersonalizeOpen,
  } = useWorkspace();

  const activeConv = conversations.find((c) => c.id === activeConversationId) ?? null;

  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingUserMsg, setStreamingUserMsg] = useState<string | null>(null);
  const [streamingReply, setStreamingReply] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const sentPendingRef = useRef(false);

  const handleCopyTurn = async (turnId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedTurnId(turnId);
      setTimeout(() => setCopiedTurnId(null), 2000);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  const sendMessage = useCallback(
    async (textToSend: string) => {
      const trimmed = textToSend.trim();
      if (!trimmed || isStreaming) return;

      setErrorMsg(null);
      setInput('');
      setIsStreaming(true);
      setStreamingUserMsg(trimmed);
      setStreamingReply('');

      const history = (activeConv?.messages ?? []).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      try {
        const res = await authFetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: history,
            message: trimmed,
            personalization: personalProfile,
          }),
        });

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || 'Unable to get a response right now.');
        }

        const reader = res.body?.getReader();
        if (!reader) {
          throw new Error('Streaming connection unavailable.');
        }

        const decoder = new TextDecoder();
        let buffer = '';
        let fullText = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const part of parts) {
            const line = part.trim();
            if (!line.startsWith('data:')) continue;
            const payloadStr = line.slice(5).trim();
            if (!payloadStr) continue;
            const payload = JSON.parse(payloadStr) as { delta?: string; done?: boolean; error?: string };
            if (payload.error) {
              throw new Error(payload.error);
            }
            if (payload.delta) {
              fullText += payload.delta;
              setStreamingReply(fullText);
            }
          }
        }

        const finalReply = fullText.trim() || 'I finished processing your request, though no text was returned.';
        await saveConversationTurn(activeConversationId, trimmed, finalReply, 'chat');
        await incrementUsage('message');
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Something went wrong while chatting.');
      } finally {
        setIsStreaming(false);
        setStreamingUserMsg(null);
        setStreamingReply('');
      }
    },
    [activeConv, activeConversationId, incrementUsage, isStreaming, personalProfile, saveConversationTurn]
  );

  useEffect(() => {
    if (pendingChatPrompt && !sentPendingRef.current) {
      sentPendingRef.current = true;
      const prompt = pendingChatPrompt;
      setPendingChatPrompt(null);
      void sendMessage(prompt).finally(() => {
        sentPendingRef.current = false;
      });
    }
  }, [pendingChatPrompt, sendMessage, setPendingChatPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.messages.length, streamingReply]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="h-[calc(100vh-3.5rem)] flex flex-col lg:flex-row">
      {/* Conversation History Rail */}
      <aside
        className={`lg:w-64 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex-col gap-3 shrink-0 ${
          conversations.length === 0 ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            startNewConversation();
            setErrorMsg(null);
          }}
          className="hidden lg:inline-flex w-full items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New Conversation</span>
        </button>

        <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-y-auto lg:flex-1">
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 px-2 py-2 hidden lg:block">
              Your conversation history will appear here.
            </p>
          ) : (
            conversations.map((conv) => {
              const isSelected = conv.id === activeConversationId;
              return (
                <div
                  key={conv.id}
                  className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-sm transition-colors shrink-0 max-w-[220px] lg:max-w-none ${
                    isSelected
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConversationId(conv.id);
                      setErrorMsg(null);
                    }}
                    className="flex-1 text-left truncate"
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete conversation ${conv.title}`}
                    onClick={() => void deleteConversation(conv.id)}
                    className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 opacity-70 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Chat Canvas */}
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50 dark:bg-slate-950">
        <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
          <div className="max-w-3xl mx-auto space-y-6">
            {!activeConv && !streamingUserMsg ? (
              <div className="py-8 md:py-14 space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-2">
                    <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                      Ask BRIVS AI anything
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Ask a question, test an idea, or pick one of these starters to see how BRIVS AI guides you step by step.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPersonalizeOpen(true)}
                    className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Personalize AI</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="text-left p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 dark:hover:border-blue-500/60 text-sm text-slate-700 dark:text-slate-300 leading-relaxed transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {(activeConv?.messages ?? []).map((turn) => (
                  <div
                    key={turn.id}
                    className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                        turn.role === 'user'
                          ? 'bg-blue-600 text-white'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 w-full'
                      }`}
                    >
                      {turn.role === 'user' ? (
                        <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{turn.content}</p>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                            <span>BRIVS AI · {turn.createdAtLabel}</span>
                            <div className="flex items-center gap-3 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleCopyTurn(turn.id, turn.content)}
                                className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                              >
                                {copiedTurnId === turn.id ? (
                                  <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>{copiedTurnId === turn.id ? 'Copied' : 'Copy'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => launchMakeWithIdea(turn.content.slice(0, 1200))}
                                className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                              >
                                Turn into Project
                              </button>
                            </div>
                          </div>
                          <MarkdownContent content={turn.content} />
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {streamingUserMsg && (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl px-4 py-3 bg-blue-600 text-white">
                      <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{streamingUserMsg}</p>
                    </div>
                  </div>
                )}

                {isStreaming && (
                  <div className="flex justify-start">
                    <div className="w-full rounded-2xl px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span>BRIVS AI is thinking</span>
                      </div>
                      {streamingReply ? (
                        <MarkdownContent content={streamingReply} />
                      ) : (
                        <p className="text-sm text-slate-400">Preparing a clear answer...</p>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </div>

        {/* Chat Input Bar */}
        <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 md:px-8 py-3">
          <form onSubmit={handleSubmit} className="max-w-3xl mx-auto flex items-end gap-2.5">
            <label htmlFor="chat-message-input" className="sr-only">
              Message BRIVS AI
            </label>
            <textarea
              id="chat-message-input"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(input);
                }
              }}
              placeholder="Ask anything or describe an idea..."
              className="flex-1 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-2.5 text-sm md:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              disabled={isStreaming || !input.trim()}
              aria-label="Send message"
              className="h-10 w-10 rounded-xl bg-blue-600 text-white flex items-center justify-center hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
            >
              {isStreaming ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUp className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
