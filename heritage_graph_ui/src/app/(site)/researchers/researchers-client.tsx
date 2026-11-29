'use client';

/**
 * For researchers: the front door for audience four. Everything a researcher
 * needs to use the graph in their work, in the order they need it — how to
 * cite it, how to query it, how to get a copy, what is in it, and how it is
 * modelled. Every number on the page is read live.
 */

import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { IconArrowRight, IconCheck, IconCopy, IconExternalLink } from '@tabler/icons-react';

import { CorpusSummary } from '@/components/dashboard/corpus-summary';
import { PageHeader } from '@/components/page-pattern';
import { Button } from '@/components/ui/button';
import { getPublicApiUrl } from '@/lib/api-base';
import {
  HERITAGEGRAPH_CITATION,
  HERITAGEGRAPH_DOI,
  HERITAGEGRAPH_PUBLIC_GRAPH,
  HERITAGEGRAPH_RELEASE,
  HERITAGEGRAPH_REPOSITORY,
  LICENSE_MATRIX,
  publicSparqlEndpoint,
} from '@/lib/provenance';
import { wideColumn } from '@/lib/design';

/** Checked against the published graph: temples and the deity each is dedicated to. */
const EXAMPLE_QUERY = `# Temples and the deity each is dedicated to,
# with the Wikidata item each record matches.
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX hg:   <https://cair-nepal.org/heritagegraph/>

SELECT ?templeName ?deityName ?wikidata WHERE {
  GRAPH <${HERITAGEGRAPH_PUBLIC_GRAPH}> {
    ?temple hg:dedicated_to ?deity ;
            rdfs:label ?templeName ;
            skos:exactMatch ?wikidata .
    ?deity  rdfs:label ?deityName .
    FILTER (lang(?templeName) = "en" && lang(?deityName) = "en")
  }
}
ORDER BY ?deityName`;

function CopyBlock({ text, label }: { text: string; label: string }) {
  const t = useTranslations('researchers');
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-xl border border-border bg-muted/50 p-4 pr-24 font-mono text-xs leading-relaxed whitespace-pre-wrap">
        {text}
      </pre>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="absolute top-3 right-3"
        aria-label={label}
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? <IconCheck className="size-4" aria-hidden="true" /> : <IconCopy className="size-4" aria-hidden="true" />}
        {copied ? t('copied') : t('copy')}
      </Button>
    </div>
  );
}

function Section({ id, title, lede, children }: { id: string; title: string; lede?: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-20 border-b border-border py-12 last:border-0">
      <div className="grid gap-8 @4xl/main:grid-cols-12">
        <div className="@4xl/main:col-span-4">
          <h2 id={`${id}-heading`} className="font-serif text-2xl leading-tight sm:text-3xl">
            {title}
          </h2>
          {lede ? <p className="mt-3 max-w-[48ch] text-sm leading-relaxed text-muted-foreground">{lede}</p> : null}
        </div>
        <div className="min-w-0 @4xl/main:col-span-8">{children}</div>
      </div>
    </section>
  );
}

export function ResearchersClient() {
  const t = useTranslations('researchers');
  const tm = useTranslations('methods');
  const endpoint = publicSparqlEndpoint(getPublicApiUrl());

  return (
    <div className={`${wideColumn} py-10`}>
      <PageHeader
        eyebrow={t('eyebrow')}
        title={t('title')}
        lede={t('lede')}
        actions={
          <Button asChild variant="outline">
            <Link href="/methods">
              {t('methodsLink')}
              <IconArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        }
      />

      <nav aria-label={t('onThisPage')} className="-mt-2 mb-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {(['cite', 'query', 'download', 'statistics', 'model'] as const).map((k) => (
          <a key={k} href={`#${k}`} className="text-primary underline-offset-4 hover:underline">
            {t(`${k}.title`)}
          </a>
        ))}
      </nav>

      <Section id="cite" title={t('cite.title')} lede={t('cite.lede')}>
        <CopyBlock text={HERITAGEGRAPH_CITATION} label={t('cite.copyLabel')} />
        <dl className="mt-5 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted-foreground">{t('cite.release')}</dt>
          <dd className="font-mono text-xs">v{HERITAGEGRAPH_RELEASE}</dd>
          <dt className="text-muted-foreground">DOI</dt>
          <dd className={HERITAGEGRAPH_DOI ? 'font-mono text-xs' : 'text-muted-foreground'}>
            {HERITAGEGRAPH_DOI ?? t('cite.doiPending')}
          </dd>
        </dl>
        <h3 className="mt-8 text-base font-semibold">{t('cite.licences')}</h3>
        <div className="mt-3 overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="p-3 font-medium">{tm('licenses.layer')}</th>
                <th className="p-3 font-medium">{tm('licenses.license')}</th>
              </tr>
            </thead>
            <tbody>
              {LICENSE_MATRIX.map((row) => (
                <tr key={row.key} className="border-t border-border">
                  <td className="p-3 align-top">
                    <span className="font-medium">{tm(`licenses.layers.${row.key}.name`)}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{tm(`licenses.layers.${row.key}.note`)}</span>
                  </td>
                  <td className="p-3 align-top font-mono text-xs">{row.license}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="query" title={t('query.title')} lede={t('query.lede')}>
        <p className="text-sm text-muted-foreground">{t('query.endpoint')}</p>
        <a href={endpoint} className="mt-1 inline-flex items-center gap-1 break-all font-mono text-sm text-primary underline-offset-4 hover:underline">
          {endpoint}
          <IconExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
        </a>
        <p className="mt-6 text-sm text-muted-foreground">{t('query.example')}</p>
        <div className="mt-2">
          <CopyBlock text={EXAMPLE_QUERY} label={t('query.copyLabel')} />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t('query.care')}</p>
      </Section>

      <Section id="download" title={t('download.title')} lede={t('download.lede')}>
        <p className="text-sm leading-relaxed">{t('download.body')}</p>
        <Button asChild variant="outline" className="mt-4">
          <a href={HERITAGEGRAPH_REPOSITORY} target="_blank" rel="noopener noreferrer">
            {t('download.repository')}
            <IconExternalLink className="size-4" aria-hidden="true" />
          </a>
        </Button>
      </Section>

      <Section id="statistics" title={t('statistics.title')} lede={t('statistics.lede')}>
        <CorpusSummary />
      </Section>

      <Section id="model" title={t('model.title')} lede={t('model.lede')}>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="outline">
            <Link href="/about#graph-heading">{t('model.explore')}</Link>
          </Button>
          <Button asChild variant="ghost">
            <a href={`${HERITAGEGRAPH_REPOSITORY}/tree/main/documentation`} target="_blank" rel="noopener noreferrer">
              {t('model.docs')}
              <IconExternalLink className="size-4" aria-hidden="true" />
            </a>
          </Button>
        </div>
      </Section>
    </div>
  );
}
