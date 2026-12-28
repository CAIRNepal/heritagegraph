'use client';

import { usePathname } from 'next/navigation';
import { ChatContextProvider, type Surface } from './ChatContextProvider';
import { ChatWidget } from '@/components/chat/ChatWidget';

// Sign-in and legal pages carry no assistant.
const WITHOUT_CHAT = /^\/(auth|privacy|terms|services)(\/|$)/;

interface ChatContextWrapperProps {
  children: React.ReactNode;
  surface: Surface;
}

export function ChatContextWrapper({
  children,
  surface,
}: ChatContextWrapperProps) {
  const pathname = usePathname();

  return (
    <ChatContextProvider value={{ surface, currentPath: pathname }}>
      {children}
      {!WITHOUT_CHAT.test(pathname ?? '') && <ChatWidget />}
    </ChatContextProvider>
  );
}
