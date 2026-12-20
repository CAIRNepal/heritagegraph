import { getTranslations } from 'next-intl/server';

import { McpConnect } from './mcp-connect';

/** The server's tools, in the order a newcomer needs them; the last is curator-only. */
const TOOLS = [
  'hg_ask',
  'hg_search',
  'hg_describe',
  'hg_qa_list',
  'hg_qa_run',
  'hg_sparql',
  'hg_generate_sparql',
  'hg_ontology',
  'hg_learned_queries',
  'hg_status',
  'hg_save_query',
] as const;

const EXAMPLES = ['dedication', 'place', 'count', 'festival', 'tradition'] as const;
const ANSWER_POINTS = ['sparql', 'records', 'review', 'hidden', 'notes'] as const;
const LIMIT_POINTS = ['rate', 'rows', 'llm'] as const;
const ACCURACY_POINTS = ['measured', 'llm', 'names', 'scope', 'details'] as const;

const CONTACT = 'info@cair-nepal.org';

const code = (chunks: React.ReactNode) => <code className="text-xs">{chunks}</code>;
const term = (chunks: React.ReactNode) => (
  <span className="font-medium text-foreground">{chunks}</span>
);
const link = (chunks: React.ReactNode) => (
  <a href={`mailto:${CONTACT}`} className="underline decoration-primary underline-offset-[3px] hover:text-primary">
    {chunks}
  </a>
);

function SubHeading({ children }: { children: React.ReactNode }) {
  return <h3 className="font-serif text-lg font-semibold text-foreground">{children}</h3>;
}

interface McpSectionProps {
  /** The public MCP endpoint (NEXT_PUBLIC_MCP_URL). */
  url: string;
}

/** The methods page's guide to the MCP server, laid out like other platforms' MCP docs. */
export async function McpSection({ url }: McpSectionProps) {
  const t = await getTranslations('methods.assistant');

  return (
    <section className="space-y-6" id="ai-assistant">
      <div className="space-y-2">
        <h2 className="font-serif text-xl font-semibold text-foreground">{t('heading')}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{t('intro')}</p>
      </div>

      <div className="space-y-3">
        <SubHeading>{t('server.heading')}</SubHeading>
        <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">{t('server.url')}</dt>
          <dd className="break-all font-mono text-xs">{url}</dd>
          <dt className="text-muted-foreground">{t('server.transport')}</dt>
          <dd>{t('server.transportValue')}</dd>
          <dt className="text-muted-foreground">{t('server.auth')}</dt>
          <dd>{t.rich('server.authValue', { code })}</dd>
          <dt className="text-muted-foreground">{t('server.access')}</dt>
          <dd>{t('server.accessValue')}</dd>
          <dt className="text-muted-foreground">{t('server.requestKey')}</dt>
          <dd>{t.rich('server.requestKeyValue', { link, code })}</dd>
        </dl>
      </div>

      <div className="space-y-3">
        <SubHeading>{t('connect.heading')}</SubHeading>
        <p className="text-xs text-muted-foreground">{t('connect.intro')}</p>
        <McpConnect url={url} />
      </div>

      <div className="space-y-3">
        <SubHeading>{t('examples.heading')}</SubHeading>
        <ul className="space-y-1.5 text-sm">
          {EXAMPLES.map((item) => (
            <li key={item} className="border-l-2 border-border pl-3 text-foreground">
              {t(`examples.items.${item}`)}
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-3">
        <SubHeading>{t('tools.heading')}</SubHeading>
        <div className="overflow-x-auto border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left">
                <th className="p-2 font-medium">{t('tools.tool')}</th>
                <th className="p-2 font-medium">{t('tools.does')}</th>
              </tr>
            </thead>
            <tbody>
              {TOOLS.map((tool) => (
                <tr key={tool} className="border-b border-border last:border-0">
                  <td className="whitespace-nowrap p-2 align-top font-mono text-xs text-foreground">
                    {tool}
                  </td>
                  <td className="p-2 align-top text-muted-foreground">{t(`tools.list.${tool}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">{t.rich('tools.also', { code })}</p>
      </div>

      <div className="space-y-3">
        <SubHeading>{t('answers.heading')}</SubHeading>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          {ANSWER_POINTS.map((point) => (
            <li key={point}>{t.rich(`answers.points.${point}`, { code, term })}</li>
          ))}
        </ul>
      </div>

      <div className="space-y-3">
        <SubHeading>{t('limits.heading')}</SubHeading>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          {LIMIT_POINTS.map((point) => (
            <li key={point}>{t(`limits.points.${point}`)}</li>
          ))}
        </ul>
      </div>

      <div className="space-y-3">
        <SubHeading>{t('accuracy.heading')}</SubHeading>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          {ACCURACY_POINTS.map((point) => (
            <li key={point}>{t.rich(`accuracy.points.${point}`, { code, term })}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
