import type { CalculationAppInputToolbarContext } from '@cs-object/react/workspace';
import { useEffect, useMemo, useState } from 'react';
import {
  buildCanonicalTableHref,
  detectJurisdictionFromReportId,
} from '../lib/routes.ts';
import {
  type DesignBasisId,
  isSeriesPrimaryForBasis,
  orderCompatibleSeriesForBasis,
  resolveModeForReportId,
} from '../tables/table-config.ts';
import {
  fetchSectionSeriesList,
  fetchSeriesSections,
  filterCatalogEntries,
  findCompatibleSeries,
  formatSectionDimensionsSummary,
  projectPresetInputsForCalculation,
  SERIES_SHORT_LABELS,
  type SectionCatalogEntryDto,
  type SectionSeriesId,
  type SectionSeriesSummaryDto,
} from './api.ts';

export const MAX_VISIBLE_PRESETS = 120;

export function presetEntryKey(
  entry: Pick<SectionCatalogEntryDto, 'series' | 'id'>,
): string {
  return `${entry.series}:${entry.id}`;
}

export interface SectionPresetPickerProps {
  readonly context: CalculationAppInputToolbarContext;
  readonly activeBasis?: DesignBasisId;
  readonly onOpenTables?: (href: string) => void;
  readonly onPresetApplied?: (entry: SectionCatalogEntryDto) => void;
}

export function SectionPresetPicker({
  context,
  activeBasis,
  onOpenTables,
  onPresetApplied,
}: SectionPresetPickerProps) {
  const { reportId, definition, busy, applyInputs } = context;
  const [seriesList, setSeriesList] = useState<
    readonly SectionSeriesSummaryDto[]
  >([]);
  const [selectedSeries, setSelectedSeries] = useState<
    SectionSeriesId | 'all' | 'regional'
  >('all');
  const [sectionsBySeries, setSectionsBySeries] = useState<
    Readonly<
      Partial<Record<SectionSeriesId, readonly SectionCatalogEntryDto[]>>
    >
  >({});
  const [query, setQuery] = useState('');
  const [autoCalculate, setAutoCalculate] = useState(true);
  const [appliedPreset, setAppliedPreset] = useState<{
    readonly key: string;
    readonly label: string;
  }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    void fetchSectionSeriesList()
      .then((list) => {
        if (active) setSeriesList(list);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load section catalog',
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const reportBasis = detectJurisdictionFromReportId(reportId);
  const sheetBasis: DesignBasisId =
    reportBasis !== 'cen' ? reportBasis : (activeBasis ?? 'cen');

  const compatibleSeries = useMemo(
    () =>
      orderCompatibleSeriesForBasis(
        findCompatibleSeries(seriesList, reportId),
        sheetBasis,
      ),
    [seriesList, reportId, sheetBasis],
  );

  const primaryRegionalSeries = useMemo(
    () =>
      sheetBasis === 'cen'
        ? []
        : compatibleSeries.filter((item) =>
            isSeriesPrimaryForBasis(item, sheetBasis),
          ),
    [compatibleSeries, sheetBasis],
  );

  const showRegionalPresetFilter =
    sheetBasis !== 'cen' &&
    primaryRegionalSeries.length > 1 &&
    primaryRegionalSeries.length < compatibleSeries.length;

  useEffect(() => {
    setAppliedPreset(undefined);
    setQuery('');
    if (compatibleSeries.length === 1) {
      setSelectedSeries(compatibleSeries[0].id);
    } else {
      setSelectedSeries('all');
    }
  }, [reportId, compatibleSeries]);

  useEffect(() => {
    if (selectedSeries === 'regional' && !showRegionalPresetFilter) {
      setSelectedSeries('all');
    }
  }, [selectedSeries, showRegionalPresetFilter]);

  const seriesToLoad = useMemo<readonly SectionSeriesId[]>(() => {
    if (compatibleSeries.length === 0) return [];
    if (selectedSeries === 'all') {
      return compatibleSeries.map((item) => item.id);
    }
    if (selectedSeries === 'regional') {
      return showRegionalPresetFilter
        ? primaryRegionalSeries.map((item) => item.id)
        : compatibleSeries.map((item) => item.id);
    }
    return compatibleSeries.some((item) => item.id === selectedSeries)
      ? [selectedSeries]
      : [compatibleSeries[0].id];
  }, [
    compatibleSeries,
    primaryRegionalSeries,
    selectedSeries,
    showRegionalPresetFilter,
  ]);

  useEffect(() => {
    if (seriesToLoad.length === 0) {
      setLoading(false);
      return;
    }
    const missing = seriesToLoad.filter((id) => !sectionsBySeries[id]);
    if (missing.length === 0) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(undefined);
    void Promise.all(
      missing.map(async (id) => [id, await fetchSeriesSections(id)] as const),
    )
      .then((entries) => {
        if (!active) return;
        setSectionsBySeries((previous) => {
          const next = { ...previous };
          for (const [id, list] of entries) {
            next[id] = list;
          }
          return next;
        });
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load sections',
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [seriesToLoad, sectionsBySeries]);

  const declaredInputNames = useMemo(
    () => new Set(definition.inputs.map((input) => input.name)),
    [definition.inputs],
  );

  const visibleEntries = useMemo(() => {
    const combined: SectionCatalogEntryDto[] = [];
    for (const seriesId of seriesToLoad) {
      const items = sectionsBySeries[seriesId];
      if (items) combined.push(...items);
    }
    return filterCatalogEntries(combined, query);
  }, [seriesToLoad, sectionsBySeries, query]);

  if (compatibleSeries.length === 0) {
    return null;
  }

  const defaultTablesSeriesObj =
    selectedSeries === 'all'
      ? compatibleSeries[0]
      : selectedSeries === 'regional'
        ? (primaryRegionalSeries[0] ?? compatibleSeries[0])
        : (compatibleSeries.find((item) => item.id === selectedSeries) ??
          compatibleSeries[0]);
  const defaultTablesMode = resolveModeForReportId(
    defaultTablesSeriesObj.shape,
    reportId,
  );
  const tablesHref = buildCanonicalTableHref(
    defaultTablesSeriesObj.id,
    defaultTablesMode,
    sheetBasis,
  );

  function handleSelectPreset(entry: SectionCatalogEntryDto) {
    const projected = projectPresetInputsForCalculation(
      entry,
      declaredInputNames,
    );
    onPresetApplied?.(entry);
    applyInputs(projected, { calculate: autoCalculate });
    setAppliedPreset({
      key: presetEntryKey(entry),
      label:
        compatibleSeries.length > 1
          ? `${entry.designation} (${SERIES_SHORT_LABELS[entry.series]})`
          : entry.designation,
    });
  }

  return (
    <section
      aria-labelledby="section-preset-title"
      data-slot="section-preset-picker"
      className="space-y-2.5 border border-border bg-muted/30 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="section-preset-title"
          className="font-heading text-xs font-semibold tracking-tight text-foreground"
        >
          Standard section preset
        </h2>
        <a
          href={tablesHref}
          onClick={(event) => {
            if (
              onOpenTables &&
              !event.defaultPrevented &&
              event.button === 0 &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey
            ) {
              event.preventDefault();
              onOpenTables(tablesHref);
            }
          }}
          className="text-[11px] font-medium text-primary hover:underline"
        >
          Open tables ↗
        </a>
      </div>

      {compatibleSeries.length > 1 && (
        <fieldset className="flex flex-wrap gap-1 border-0 p-0">
          <legend className="sr-only">Filter by standard series</legend>
          <button
            type="button"
            aria-pressed={selectedSeries === 'all'}
            onClick={() => setSelectedSeries('all')}
            className={`cursor-pointer border px-1.5 py-0.5 text-[10px] transition-colors ${
              selectedSeries === 'all'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            }`}
          >
            All ({compatibleSeries.reduce((sum, s) => sum + s.count, 0)})
          </button>
          {showRegionalPresetFilter && (
            <button
              type="button"
              data-slot="preset-region-filter"
              aria-pressed={selectedSeries === 'regional'}
              onClick={() => setSelectedSeries('regional')}
              className={`cursor-pointer border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                selectedSeries === 'regional'
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15'
              }`}
            >
              {sheetBasis === 'uk' ? 'UK' : 'EU / DIN'} (
              {primaryRegionalSeries.reduce((sum, s) => sum + s.count, 0)})
            </button>
          )}
          {compatibleSeries.map((series) => {
            const active = selectedSeries === series.id;
            return (
              <button
                key={series.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedSeries(series.id)}
                className={`cursor-pointer border px-1.5 py-0.5 text-[10px] transition-colors ${
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                }`}
              >
                {SERIES_SHORT_LABELS[series.id]}
              </button>
            );
          })}
        </fieldset>
      )}

      <div className="space-y-1.5">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="Search designation (e.g. IPE 300, 457x191)…"
          aria-label="Search standard section presets"
          className="h-8 w-full border border-input bg-background px-2.5 text-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
        />
        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="tabular-nums">
            {loading
              ? 'Loading catalog…'
              : visibleEntries.length > MAX_VISIBLE_PRESETS
                ? `Showing first ${MAX_VISIBLE_PRESETS} of ${visibleEntries.length} presets — type to narrow`
                : `${visibleEntries.length} ${visibleEntries.length === 1 ? 'preset' : 'presets'}`}
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
            <input
              type="checkbox"
              checked={autoCalculate}
              onChange={(event) =>
                setAutoCalculate(event.currentTarget.checked)
              }
              className="size-3 accent-primary"
            />
            <span>Auto-calculate</span>
          </label>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-[11px] text-destructive">
          {error}
        </p>
      )}

      <div
        role="listbox"
        aria-label="Matching standard presets"
        className="max-h-48 divide-y divide-border overflow-y-auto border border-border bg-background"
      >
        {visibleEntries.length === 0 ? (
          <p className="px-2.5 py-4 text-center text-[11px] text-muted-foreground">
            {loading
              ? 'Loading standard catalog…'
              : 'No matching designations.'}
          </p>
        ) : (
          <>
            {visibleEntries.slice(0, MAX_VISIBLE_PRESETS).map((entry) => {
              const entryKey = presetEntryKey(entry);
              const isApplied = appliedPreset?.key === entryKey;
              return (
                <button
                  key={entryKey}
                  type="button"
                  role="option"
                  aria-selected={isApplied}
                  disabled={busy}
                  onClick={() => handleSelectPreset(entry)}
                  className={`flex w-full cursor-pointer flex-col gap-0.5 px-2.5 py-1.5 text-left transition-colors disabled:opacity-50 ${
                    isApplied
                      ? 'bg-primary/10 text-foreground'
                      : 'hover:bg-muted/60 text-foreground'
                  }`}
                >
                  <span className="flex items-center justify-between gap-2 text-xs font-medium">
                    <span className="truncate">{entry.designation}</span>
                    <span className="shrink-0 text-[10px] font-normal text-muted-foreground">
                      {isApplied
                        ? compatibleSeries.length > 1
                          ? `${SERIES_SHORT_LABELS[entry.series]} · Applied`
                          : 'Applied'
                        : SERIES_SHORT_LABELS[entry.series]}
                    </span>
                  </span>
                  <span className="truncate text-[10px] text-muted-foreground tabular-nums">
                    {formatSectionDimensionsSummary(entry)}
                  </span>
                </button>
              );
            })}
            {visibleEntries.length > MAX_VISIBLE_PRESETS && (
              <p
                data-slot="preset-truncation-notice"
                className="bg-muted/30 px-2.5 py-1.5 text-center text-[10px] text-muted-foreground"
              >
                Showing first {MAX_VISIBLE_PRESETS} of {visibleEntries.length}{' '}
                presets — type to narrow
              </p>
            )}
          </>
        )}
      </div>

      {appliedPreset && (
        <p
          role="status"
          aria-live="polite"
          className="text-[11px] font-medium text-primary"
        >
          Loaded nominal dimensions for {appliedPreset.label}.
        </p>
      )}
    </section>
  );
}
