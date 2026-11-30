'use client';

import { notFound } from 'next/navigation';
import { useState } from 'react';
import Image from 'next/image';
import { Card, CardContent } from '@/components/ui/card';

export default function WikiPage() {
  if (process.env.NODE_ENV === 'production') {
    notFound();
  }

  const [tab, setTab] = useState<'article' | 'talk'>('article');
  const [view, setView] = useState<'read' | 'source' | 'history'>('read');

  const data = {
    title: 'Banana',
    image: 'https://i.imgur.com/Qs0IADF.png',
    imageCaption:
      'Fruits of different cultivars: plantain, red banana, apple banana, Cavendish',
    sourcePlant: 'Musa',
    parts: 'Fruit',
    uses: 'Food, textiles, ornamental plants',
    family: 'Musaceae',
    origin: 'Indomalaya & Australia',
    production: 'India & China (26% of total, 2022)',
    scientificName: 'Musa acuminata × Musa balbisiana',
  };

  const seeAlso = [
    'Corporación Bananera Nacional',
    'Domesticated plants and animals of Austronesia',
    'Orange, another fruit exported and consumed in large quantities',
    'United Brands Company v Commission of the European Communities',
  ];

  const references = [
    'Morton, Julia F. (2013). "Banana". Fruits of warm climates. Echo Point Books & Media. pp. 29–46. ISBN 978-1-62654-976-0. OCLC 861735500.',
    'Picq, Claudine; INIBAP, eds. (2000). Bananas (PDF). Montpellier: INIBAP/IPGRI.',
    'Stover & Simmonds 1987, pp. 5–17.',
    'Flindt, Rainer (2006). Amazing Numbers in Biology. Springer Verlag. ISBN 978-354030146-2.',
    '"Musa acuminata \'Dwarf Cavendish\' (AAA Group) (F)". Royal Horticultural Society.',
    'Ploetz et al. 2007, p. 12.',
    'Office of the Gene Technology Regulator 2008.',
    '"Banana plant". Britannica. Retrieved March 12, 2024.',
    'Smith, James P. (1977). Vascular Plant Families. Mad River Press.',
  ];

  return (
    <div className="flex flex-col lg:flex-row max-w-7xl mx-auto px-4 sm:px-6 py-6 gap-6">
      {/* Main content */}
      <div className="flex-1">
        {/* Tabs */}
        <div className="border-b border-border mb-4 text-base">
          <ul className="flex gap-6">
            <li
              className={`cursor-pointer py-2 transition-all ${
                tab === 'article'
                  ? 'font-semibold border-b-2 border-primary/30 dark:border-primary/30 text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              onClick={() => setTab('article')}
            >
              Article
            </li>
            <li
              className={`cursor-pointer py-2 transition-all ${
                tab === 'talk'
                  ? 'font-semibold border-b-2 border-primary/30 dark:border-primary/30 text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              onClick={() => setTab('talk')}
            >
              Talk
            </li>
          </ul>
        </div>

        {/* View options */}
        <div className="flex gap-2 text-sm mb-6">
          {['read', 'source', 'history'].map((v) => (
            <button
              key={v}
              onClick={() => setView(v as typeof view)}
              className={`px-3 py-1.5 rounded-md transition-all ${
                view === v
                  ? 'bg-primary/10 dark:bg-primary/10 text-primary dark:text-primary font-medium shadow-sm'
                  : 'bg-muted text-muted-foreground hover:bg-muted'
              }`}
            >
              {v === 'read' ? 'Read' : v === 'source' ? 'View source' : 'View history'}
            </button>
          ))}
        </div>

        {/* Content */}
        {view === 'read' && (
          <article className="prose dark:prose-invert lg:prose-lg max-w-none">
            <p className="text-muted-foreground leading-relaxed">
              <strong className="font-semibold">Banana</strong> is an elongated, edible
              fruit—botanically a berry—produced by several kinds of large herbaceous
              flowering plants in the genus <em>Musa</em>. In many regions, cooking
              bananas are distinguished as <em>plantains</em>.
            </p>

            <h2 className="text-xl font-semibold mt-8 mb-4 pb-2 border-b border-border text-foreground">
              Description
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              Banana plants are the world’s largest herbaceous flowering plants. What
              appears to be a trunk is actually a pseudostem formed by tightly packed
              leaf sheaths. Leaves can grow up to 2.7 m (8.9 ft) long. When mature, the
              plant produces a flower spike or “banana heart,” which develops into a
              hanging bunch containing hands of bananas.
            </p>

            <h2 className="text-xl font-semibold mt-8 mb-4 pb-2 border-b border-border text-foreground">
              Distribution and Cultivation
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              Native to tropical Indomalaya and Australia, bananas were domesticated in
              New Guinea. Today they are cultivated in 135 countries, with India and
              China producing more than a quarter of the world’s supply.
            </p>

            <h2 className="text-xl font-semibold mt-8 mb-4 pb-2 border-b border-border text-foreground">
              Uses
            </h2>
            <ul className="list-disc pl-5 text-muted-foreground space-y-1.5">
              <li>
                <strong className="font-medium">Food:</strong> Consumed raw or cooked in
                dishes such as curries, fritters, and chips.
              </li>
              <li>
                <strong className="font-medium">Textiles & Paper:</strong> Fibers from
                the plant are used in traditional crafts.
              </li>
              <li>
                <strong className="font-medium">Ornamental:</strong> Grown for
                decorative foliage and flowers.
              </li>
            </ul>

            <h2 className="text-xl font-semibold mt-8 mb-4 pb-2 border-b border-border text-foreground">
              Diseases
            </h2>
            <p className="text-muted-foreground leading-relaxed">
              Bananas are vulnerable to pests and diseases such as Panama disease and
              black sigatoka. These threaten Cavendish bananas, the most common variety
              in Western markets.
            </p>

            {/* See also */}
            <Card className="mt-8 shadow-sm border border-border rounded-lg overflow-hidden">
              <CardContent className="p-5">
                <h2 className="text-lg font-semibold mb-3 pb-2 border-b border-border text-foreground">
                  See also
                </h2>
                <ul className="list-disc pl-5 space-y-2 text-muted-foreground">
                  {seeAlso.map((item, i) => (
                    <li
                      key={i}
                      className="hover:text-primary dark:hover:text-primary transition-colors cursor-pointer"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>

            {/* References */}
            <h2 className="text-xl font-semibold mt-8 mb-4 pb-2 border-b border-border text-foreground">
              References
            </h2>
            <Card className="border border-border rounded-lg overflow-hidden shadow-sm">
              <div className="bg-muted px-5 py-3 font-medium text-foreground text-sm border-b border-border">
                Reference list
              </div>
              <ol className="divide-y divide-border">
                {references.map((ref, i) => (
                  <li
                    key={i}
                    className={`px-5 py-3 text-sm leading-relaxed transition-colors ${
                      i % 2 === 0
                        ? 'bg-white'
                        : 'bg-muted'
                    } hover:bg-muted text-muted-foreground`}
                  >
                    <span className="font-medium text-muted-foreground mr-2">
                      [{i + 1}]
                    </span>
                    {ref}
                  </li>
                ))}
              </ol>
            </Card>
          </article>
        )}

        {view === 'source' && (
          <Card className="border border-border rounded-lg overflow-hidden">
            <div className="bg-muted px-4 py-2.5 font-medium text-foreground text-sm border-b border-border">
              Source code
            </div>
            <pre className="bg-muted text-sm p-5 overflow-x-auto text-muted-foreground font-mono">
              {`== Banana ==
'''Banana''' is an elongated, edible fruit...
== Description ==
Banana plants are the world's largest herbaceous flowering plants...
[[Category:Fruit]]
[[Category:Musa]]
`}
            </pre>
          </Card>
        )}

        {view === 'history' && (
          <Card className="border border-border rounded-lg overflow-hidden">
            <div className="bg-muted px-4 py-2.5 font-medium text-foreground text-sm border-b border-border">
              Revision history
            </div>
            <div className="p-5 text-sm text-muted-foreground space-y-3">
              <div className="pb-2 border-b border-border last:border-b-0 last:pb-0">
                <p className="font-medium">2 Sept 2025</p>
                  <p className="text-muted-foreground">
                    User{' '}
                    <span className="text-primary dark:text-primary">Editor42</span>{' '}
                    added &quot;Diseases&quot; section.
                  </p>
              </div>
              <div className="pb-2 border-b border-border last:border-b-0 last:pb-0">
                <p className="font-medium">28 Aug 2025</p>
                <p className="text-muted-foreground">
                  User{' '}
                  <span className="text-primary dark:text-primary">FruitLover</span>{' '}
                  updated production statistics.
                </p>
              </div>
              <div className="pb-2 border-b border-border last:border-b-0 last:pb-0">
                <p className="font-medium">15 Aug 2025</p>
                <p className="text-muted-foreground">
                  Page created by{' '}
                  <span className="text-primary dark:text-primary">Seedling99</span>.
                </p>
              </div>
            </div>
          </Card>
        )}
      </div>

      {/* Infobox */}
      <aside className="w-full lg:w-80 border border-border rounded-lg text-sm bg-white shadow-sm self-start sticky top-6">
        <div className="bg-muted px-4 py-3 font-bold text-center text-lg border-b border-border text-foreground">
          {data.title}
        </div>
        <div className="p-4 space-y-4">
          <div className="relative w-full aspect-square border rounded-md overflow-hidden">
            <Image
              src={data.image}
              alt={data.imageCaption}
              fill
              className="object-cover"
              sizes="(max-width: 1024px) 100vw, 320px"
              priority
            />
          </div>
          <p className="text-xs text-muted-foreground italic text-center">
            {data.imageCaption}
          </p>
          <table className="w-full text-xs border-t border-border pt-2">
            <tbody className="divide-y divide-border">
              <tr>
                <td className="font-medium py-2 pr-2 align-top text-muted-foreground">
                  Scientific name
                </td>
                <td className="py-2 text-muted-foreground">
                  {data.scientificName}
                </td>
              </tr>
              <tr>
                <td className="font-medium py-2 pr-2 align-top text-muted-foreground">
                  Family
                </td>
                <td className="py-2 text-muted-foreground">{data.family}</td>
              </tr>
              <tr>
                <td className="font-medium py-2 pr-2 align-top text-muted-foreground">
                  Source plant(s)
                </td>
                <td className="py-2 text-muted-foreground">
                  {data.sourcePlant}
                </td>
              </tr>
              <tr>
                <td className="font-medium py-2 pr-2 align-top text-muted-foreground">
                  Part(s) of plant
                </td>
                <td className="py-2 text-muted-foreground">{data.parts}</td>
              </tr>
              <tr>
                <td className="font-medium py-2 pr-2 align-top text-muted-foreground">
                  Uses
                </td>
                <td className="py-2 text-muted-foreground">{data.uses}</td>
              </tr>
              <tr>
                <td className="font-medium py-2 pr-2 align-top text-muted-foreground">
                  Origin
                </td>
                <td className="py-2 text-muted-foreground">{data.origin}</td>
              </tr>
              <tr>
                <td className="font-medium py-2 pr-2 align-top text-muted-foreground">
                  Production
                </td>
                <td className="py-2 text-muted-foreground">
                  {data.production}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </aside>
    </div>
  );
}
