'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { copyToClipboard } from '@/lib/provenance';

const CLIENTS = ['claudeCode', 'claudeDesktop', 'cursor', 'vscode', 'other'] as const;
type Client = (typeof CLIENTS)[number];

const KEY = 'YOUR_API_KEY';

/** The set-up snippet for each client, for the server at `url`. */
export function mcpSnippets(url: string): Record<Exclude<Client, 'other'>, string> {
  const header = `Bearer ${KEY}`;
  return {
    claudeCode: `claude mcp add --transport http heritagegraph ${url} \\\n  --header "Authorization: ${header}"`,
    claudeDesktop: JSON.stringify(
      {
        mcpServers: {
          heritagegraph: {
            command: 'npx',
            args: ['-y', 'mcp-remote', url, '--header', `Authorization: ${header}`],
          },
        },
      },
      null,
      2,
    ),
    cursor: JSON.stringify(
      { mcpServers: { heritagegraph: { url, headers: { Authorization: header } } } },
      null,
      2,
    ),
    vscode: JSON.stringify(
      { servers: { heritagegraph: { type: 'http', url, headers: { Authorization: header } } } },
      null,
      2,
    ),
  };
}

const code = (chunks: React.ReactNode) => <code className="text-xs">{chunks}</code>;

function Snippet({ text }: { text: string }) {
  const t = useTranslations('methods.assistant.connect');
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    if (await copyToClipboard(text)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="relative">
      <pre className="overflow-x-auto border border-border bg-muted/40 p-3 pr-20 text-xs">
        <code>{text}</code>
      </pre>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onCopy}
        className="absolute right-2 top-2 h-7 px-2 text-xs"
        aria-live="polite"
      >
        {copied ? t('copied') : t('copy')}
      </Button>
    </div>
  );
}

interface McpConnectProps {
  url: string;
}

/** How to connect each common MCP client to the HeritageGraph server. */
export function McpConnect({ url }: McpConnectProps) {
  const t = useTranslations('methods.assistant.connect');
  const snippets = mcpSnippets(url);

  return (
    <Tabs defaultValue="claudeCode" className="gap-3">
      <div className="overflow-x-auto">
        <TabsList>
          {CLIENTS.map((client) => (
            <TabsTrigger key={client} value={client} className="text-xs">
              {t(`tabs.${client}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {CLIENTS.map((client) => (
        <TabsContent key={client} value={client} className="space-y-2">
          <p className="text-sm text-muted-foreground">{t.rich(client, { code })}</p>
          {client !== 'other' && <Snippet text={snippets[client]} />}
        </TabsContent>
      ))}
    </Tabs>
  );
}
