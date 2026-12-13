'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import type { Message } from '@/lib/chat/useChatStore';
import { cn } from '@/lib/utils';

function ParsedContent({ content }: { content: string }) {
  const router = useRouter();
  const parts = content.split(/\[\[([^\]]+)\]\]/g);

  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 1) {
          return (
            <button
              key={i}
              onClick={() =>
                router.push(`/graphview?q=${encodeURIComponent(part)}`)
              }
              className="text-primary underline underline-offset-2 decoration-primary/40 hover:decoration-primary transition-colors"
            >
              {part}
            </button>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

export function ChatMessage({ message }: { message: Message }) {
  const isUser = message.role === 'user';
  const t = useTranslations('chat');
  const router = useRouter();

  return (
    <div className={cn('flex flex-col', isUser ? 'items-end' : 'items-start')}>
      <div
        className={cn(
          'max-w-[85%] px-3.5 py-2.5 text-[13px] leading-relaxed',
          isUser
            ? 'bg-primary text-primary-foreground'
            : 'bg-muted text-foreground'
        )}
      >
        <ParsedContent content={message.content} />
      </div>

      {message.actions?.map((action) => (
        <button
          key={action.route_id}
          type="button"
          onClick={() => router.push(action.path)}
          className="mt-1 flex w-fit items-center gap-1.5 border border-border bg-card px-2 py-1 text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ArrowRight size={10} aria-hidden />
          {t('openPage', { label: action.label })}
        </button>
      ))}
    </div>
  );
}

export function TypingIndicator() {
  return (
    <div className="flex items-start">
      <div className="bg-muted px-3.5 py-3 flex items-center gap-1">
        <span className="typing-dot" />
        <span className="typing-dot animation-delay-150" />
        <span className="typing-dot animation-delay-300" />
        <style jsx>{`
          .typing-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: var(--muted-foreground);
            animation: typing-bounce 1.2s ease-in-out infinite;
          }
          .animation-delay-150 {
            animation-delay: 0.15s;
          }
          .animation-delay-300 {
            animation-delay: 0.3s;
          }
          @keyframes typing-bounce {
            0%,
            60%,
            100% {
              transform: translateY(0);
            }
            30% {
              transform: translateY(-4px);
            }
          }
        `}</style>
      </div>
    </div>
  );
}
