import { AsciiMathView } from '@cs-object/react';
import { asciiMathShowcaseGroups } from '../../src/ascii-math/showcase.ts';
import { SiteNav } from '../SiteNav.tsx';
import { AsciiPlayground } from './AsciiPlayground.tsx';

export const dynamic = 'force-static';
export const revalidate = false;

const groupId = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const formatExpression = (expression: string): string =>
  expression.length > 0 ? expression : '<empty>';

const totalExamples = asciiMathShowcaseGroups.reduce(
  (sum, group) => sum + group.examples.length,
  0,
);

export default function AsciiMathPage() {
  return (
    <main className="min-h-screen bg-[#f6f5f1] text-gray-950">
      <SiteNav active="ascii" />
      <div className="mx-auto flex max-w-[1560px] flex-col gap-7 px-4 py-6 min-md:px-8 min-md:py-8">
        <header className="grid gap-5 border-b border-gray-300 pb-6 min-lg:grid-cols-[1fr_280px] min-lg:items-end">
          <div>
            <h1 className="mt-3 font-sans text-[34px] font-semibold leading-tight text-gray-950 min-md:text-[44px]">
              ASCII Notation Playground
            </h1>
            <p className="mt-3 max-w-[760px] font-sans text-[14px] leading-6 text-gray-600">
              Try symbol and unit glyph inputs against the same MathML renderer
              used by FormulaSheet rows. Full parser and MathML conformance
              suites live in the core and React package tests.
            </p>
          </div>

          <dl className="grid grid-cols-2 border border-gray-300 bg-white">
            <div className="border-r border-gray-300 px-4 py-3">
              <dt className="font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">
                Examples
              </dt>
              <dd className="mt-1 font-mono text-[24px] text-gray-950">
                {totalExamples}
              </dd>
            </div>
            <div className="px-4 py-3">
              <dt className="font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">
                Groups
              </dt>
              <dd className="mt-1 font-mono text-[24px] text-gray-950">
                {asciiMathShowcaseGroups.length}
              </dd>
            </div>
          </dl>
        </header>

        <AsciiPlayground />

        <section className="grid gap-4 min-xl:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="min-xl:sticky min-xl:top-6 min-xl:self-start">
            <nav className="border border-gray-300 bg-white">
              <div className="border-b border-gray-300 px-4 py-3">
                <h2 className="font-sans text-[13px] font-semibold uppercase tracking-[0.08em] text-gray-500">
                  Groups
                </h2>
              </div>
              <div className="divide-y divide-gray-200">
                {asciiMathShowcaseGroups.map((group) => (
                  <a
                    key={group.title}
                    href={`#${groupId(group.title)}`}
                    className="grid grid-cols-[1fr_auto] gap-3 px-4 py-3 font-sans text-[13px] text-gray-700 hover:bg-gray-50 hover:text-gray-950"
                  >
                    <span>{group.title}</span>
                    <span className="font-mono text-[12px] text-gray-500">
                      {group.examples.length}
                    </span>
                  </a>
                ))}
              </div>
            </nav>
          </aside>

          <div className="min-w-0 border border-gray-300 bg-white">
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full min-w-[780px] table-fixed border-collapse text-left">
                <thead className="bg-gray-950 text-white">
                  <tr>
                    <th className="w-[180px] px-4 py-3 font-sans text-[11px] font-semibold uppercase tracking-[0.08em]">
                      Example
                    </th>
                    <th className="w-[210px] px-4 py-3 font-sans text-[11px] font-semibold uppercase tracking-[0.08em]">
                      Input
                    </th>
                    <th className="w-[210px] px-4 py-3 font-sans text-[11px] font-semibold uppercase tracking-[0.08em]">
                      ASCII Render
                    </th>
                    <th className="px-4 py-3 font-sans text-[11px] font-semibold uppercase tracking-[0.08em]">
                      Notes
                    </th>
                  </tr>
                </thead>

                {asciiMathShowcaseGroups.map((group) => (
                  <tbody key={group.title} id={groupId(group.title)}>
                    <tr>
                      <th
                        colSpan={4}
                        className="scroll-mt-6 border-y border-gray-300 bg-[#ebe7dd] px-4 py-2.5"
                      >
                        <div className="flex flex-col gap-1 min-md:flex-row min-md:items-end min-md:justify-between">
                          <span className="font-sans text-[15px] font-semibold text-gray-950">
                            {group.title}
                          </span>
                          <span className="font-sans text-[12px] font-normal text-gray-600">
                            {group.description}
                          </span>
                        </div>
                      </th>
                    </tr>

                    {group.examples.map((example) => (
                      <tr
                        key={`${group.title}-${example.label}-${example.expression}`}
                        className="border-b border-gray-200 align-top hover:bg-gray-50"
                      >
                        <td className="px-4 py-4">
                          <div className="font-sans text-[13px] font-semibold text-gray-950">
                            {example.label}
                          </div>
                          {example.consumer === 'optional-unit' && (
                            <div className="mt-2 font-mono text-[11px] text-gray-500">
                              Unit preview
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-4">
                          <code className="flex h-[52px] w-[190px] max-w-full items-center overflow-x-auto whitespace-pre border border-gray-200 bg-gray-50 px-2.5 font-mono text-[12px] text-gray-800">
                            {formatExpression(example.expression)}
                          </code>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex h-[52px] w-[190px] max-w-full items-center overflow-x-auto overflow-y-hidden border border-gray-200 bg-white px-2.5">
                            <math className="text-[18px] text-gray-950">
                              <AsciiMathView
                                expression={example.expression}
                                identifierMathVariant={
                                  example.consumer === 'optional-unit'
                                    ? 'normal'
                                    : undefined
                                }
                                optional={example.consumer === 'optional-unit'}
                              />
                            </math>
                          </div>
                        </td>
                        <td className="px-4 py-4 font-sans text-[13px] leading-5 text-gray-600">
                          {example.note}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
