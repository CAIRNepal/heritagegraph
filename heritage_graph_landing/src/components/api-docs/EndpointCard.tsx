export interface ApiParam {
  name: string;
  type: string;
  required?: boolean;
  description: string;
}

export interface Endpoint {
  id: string;
  title: string;
  path: string;
  summary: string;
  params: ApiParam[];
  curl: string;
  fetch: string;
  response: string;
  notes?: string;
}

interface CodeProps {
  label: string;
  children: string;
}

function Code({ label, children }: CodeProps) {
  return (
    <div className="min-w-0">
      <span className="label-caps text-secondary">{label}</span>
      <pre className="mt-1 overflow-x-auto border bg-surface-low p-3 font-mono text-xs leading-5">
        <code>{children}</code>
      </pre>
    </div>
  );
}

interface EndpointCardProps {
  endpoint: Endpoint;
}

export function EndpointCard({ endpoint }: EndpointCardProps) {
  return (
    <article id={endpoint.id} className="scroll-mt-24 border bg-background p-5 md:p-6">
      <h2 className="text-2xl">{endpoint.title}</h2>
      <p className="mt-2 break-all font-mono text-sm text-accent">
        <span className="font-semibold">GET</span> {endpoint.path}
      </p>
      <p className="mt-3 max-w-[65ch] text-muted-foreground">{endpoint.summary}</p>
      {endpoint.notes ? (
        <p className="mt-2 max-w-[65ch] text-sm text-muted-foreground">{endpoint.notes}</p>
      ) : null}

      <h3 className="label-caps mt-6 text-secondary">Parameters</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-4 font-semibold">Name</th>
              <th className="py-2 pr-4 font-semibold">Type</th>
              <th className="py-2 font-semibold">Description</th>
            </tr>
          </thead>
          <tbody>
            {endpoint.params.map((p) => (
              <tr key={p.name} className="border-b align-top">
                <td className="py-2 pr-4 font-mono">
                  {p.name}
                  {p.required ? <span className="text-error"> *</span> : null}
                </td>
                <td className="py-2 pr-4 font-mono text-muted-foreground">{p.type}</td>
                <td className="py-2 text-muted-foreground">{p.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Code label="curl">{endpoint.curl}</Code>
        <Code label="fetch">{endpoint.fetch}</Code>
      </div>
      <div className="mt-4">
        <Code label="Response shape">{endpoint.response}</Code>
      </div>
    </article>
  );
}
