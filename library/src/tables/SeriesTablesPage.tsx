import type { CalculationDefinition } from '@cs-object/core';
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  fetchSectionSeriesList,
  fetchSeriesSections,
  SERIES_SHORT_LABELS,
  type SectionCatalogEntryDto,
  type SectionSeriesId,
  type SectionSeriesSummaryDto,
} from '../catalog/api.ts';
import {
  type BatchProgress,
  buildBatchCacheKey,
  buildDrilldownHref,
  buildSeriesTableRows,
  evaluateSizingRow,
  executeChunkedBatch,
  fetchReportDefinition,
  filterAndSortTableRows,
  getCachedBatchResult,
  getCachedSeriesMass,
  type MergedBatchResult,
  prepareBatchInputRows,
  type SeriesTableRow,
  selectLightestPassingSection,
  setCachedBatchResult,
  setCachedSeriesMass,
  type TableFilterState,
  type TableSortState,
} from './batch-engine.ts';
import {
  buildCsvExport,
  buildExportFilename,
  buildXlsxExport,
  triggerFileDownload,
} from './export.ts';
import {
  formatScaledValue,
  getPropertiesReportIdForProfile,
  getReportIdForProfileMode,
  getSupportedModesForProfile,
  QUICK_SERIES_IDS,
  resolveBatchOutputKeys,
  resolveModeForReportId,
  resolveParameterControls,
  resolveTableColumns,
  SERIES_GROUPS,
  TABLE_MODES,
  type TableColumnSpec,
  type TableModeId,
  type TableParameterControl,
} from './table-config.ts';

export interface SeriesTablesPageProps {
  readonly onNavigate: (href: string) => void;
}

function readInitialTableParams(): {
  readonly series?: string;
  readonly mode?: string;
  readonly report?: string;
} {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  return {
    series: params.get('series')?.trim().toLowerCase() || undefined,
    mode: params.get('mode')?.trim().toLowerCase() || undefined,
    report: params.get('report')?.trim() || undefined,
  };
}

function formatParameterValueForDisplay(
  control: TableParameterControl,
  value: number,
): string {
  const choice = control.choices?.find((item) => item.value === value);
  if (choice?.label) return choice.label;
  return control.unit ? `${value} ${control.unit}` : String(value);
}

function buildDefaultParamState(controls: readonly TableParameterControl[]): {
  readonly committed: Record<string, number>;
  readonly draft: Record<string, string>;
} {
  const committed: Record<string, number> = {};
  const draft: Record<string, string> = {};
  for (const control of controls) {
    committed[control.name] = control.defaultValue;
    draft[control.name] = String(control.defaultValue);
  }
  return { committed, draft };
}

export function SeriesTablesPage({ onNavigate }: SeriesTablesPageProps) {
  const initialQuery = useMemo(() => readInitialTableParams(), []);
  const [seriesList, setSeriesList] = useState<
    readonly SectionSeriesSummaryDto[]
  >([]);
  const [selectedSeriesId, setSelectedSeriesId] =
    useState<SectionSeriesId>('ub');
  const [selectedMode, setSelectedMode] = useState<TableModeId>('properties');
  const [loadedContext, setLoadedContext] = useState<{
    readonly seriesId: SectionSeriesId;
    readonly reportId: string;
    readonly sections: readonly SectionCatalogEntryDto[];
    readonly definition: CalculationDefinition;
  }>();
  const [committedParams, setCommittedParams] = useState<
    Record<string, number>
  >({});
  const [draftParams, setDraftParams] = useState<Record<string, string>>({});
  const [batchResult, setBatchResult] = useState<MergedBatchResult>();
  const [massBySectionId, setMassBySectionId] = useState<
    ReadonlyMap<string, number>
  >(() => new Map());
  const [progress, setProgress] = useState<BatchProgress>();
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingContext, setLoadingContext] = useState(false);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState<string>();
  const [runRevision, setRunRevision] = useState(0);
  const [filter, setFilter] = useState<TableFilterState>({
    query: '',
    maxDepthMm: undefined,
    maxMassKgM: undefined,
    passingOnly: false,
  });
  const [maxDepthInput, setMaxDepthInput] = useState('');
  const [maxMassInput, setMaxMassInput] = useState('');
  const [sort, setSort] = useState<TableSortState>({
    column: 'designation',
    direction: 'asc',
  });

  const initializedFromUrlRef = useRef(false);

  useEffect(() => {
    let active = true;
    setLoadingCatalog(true);
    void fetchSectionSeriesList()
      .then((list) => {
        if (!active) return;
        setSeriesList(list);
        if (!initializedFromUrlRef.current && list.length > 0) {
          initializedFromUrlRef.current = true;
          const requestedSeries = list.find(
            (item) => item.id === initialQuery.series,
          );
          const chosenSeries = requestedSeries ?? list[0];
          setSelectedSeriesId(chosenSeries.id);
          const supported = getSupportedModesForProfile(chosenSeries.profile);
          const requestedMode = supported.find(
            (item) => item.id === initialQuery.mode,
          )?.id;
          if (requestedMode) {
            setSelectedMode(requestedMode);
          } else if (initialQuery.report) {
            setSelectedMode(
              resolveModeForReportId(chosenSeries.profile, initialQuery.report),
            );
          } else {
            setSelectedMode(supported[0]?.id ?? 'properties');
          }
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load standard section catalog',
          );
        }
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => {
      active = false;
    };
  }, [initialQuery]);

  const seriesById = useMemo(
    () => new Map(seriesList.map((item) => [item.id, item])),
    [seriesList],
  );

  const activeSeries = seriesById.get(selectedSeriesId);
  const supportedModes = useMemo(
    () =>
      activeSeries ? getSupportedModesForProfile(activeSeries.profile) : [],
    [activeSeries],
  );
  const activeModeMeta = TABLE_MODES[selectedMode];
  const activeReportId = activeSeries
    ? getReportIdForProfileMode(activeSeries.profile, selectedMode)
    : undefined;

  useEffect(() => {
    if (!activeSeries) return;
    if (!supportedModes.some((mode) => mode.id === selectedMode)) {
      setSelectedMode(supportedModes[0]?.id ?? 'properties');
    }
  }, [activeSeries, selectedMode, supportedModes]);

  useEffect(() => {
    if (typeof window === 'undefined' || !activeSeries) return;
    if (window.location.pathname !== '/tables') return;
    const params = new URLSearchParams();
    params.set('series', selectedSeriesId);
    params.set('mode', selectedMode);
    const nextUrl = `/tables?${params.toString()}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [activeSeries, selectedSeriesId, selectedMode]);

  useEffect(() => {
    if (!activeSeries || !activeReportId) return;
    let active = true;
    setLoadingContext(true);
    setError(undefined);
    setBatchResult(undefined);
    setProgress(undefined);
    setLoadedContext(undefined);
    setFilter((prev) => ({ ...prev, passingOnly: false }));

    void Promise.all([
      fetchSeriesSections(selectedSeriesId),
      fetchReportDefinition(activeReportId),
    ])
      .then(([loadedSections, loadedDef]) => {
        if (!active) return;
        const controls = resolveParameterControls(selectedMode, loadedDef);
        const { committed, draft } = buildDefaultParamState(controls);
        setCommittedParams(committed);
        setDraftParams(draft);
        setSort(
          TABLE_MODES[selectedMode].isSizing
            ? {
                column: activeSeries.profile === 'bolts' ? 'depth' : 'mass',
                direction: 'asc',
              }
            : { column: 'designation', direction: 'asc' },
        );
        setLoadedContext({
          seriesId: selectedSeriesId,
          reportId: activeReportId,
          sections: loadedSections,
          definition: loadedDef,
        });
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load series or calculation definition',
          );
        }
      })
      .finally(() => {
        if (active) setLoadingContext(false);
      });

    return () => {
      active = false;
    };
  }, [activeSeries, activeReportId, selectedSeriesId, selectedMode]);

  const isContextMatching =
    loadedContext !== undefined &&
    loadedContext.seriesId === selectedSeriesId &&
    loadedContext.reportId === activeReportId;
  const sections = isContextMatching ? loadedContext.sections : [];
  const definition = isContextMatching ? loadedContext.definition : undefined;

  const parameterControls = useMemo(
    () =>
      definition ? resolveParameterControls(selectedMode, definition) : [],
    [definition, selectedMode],
  );

  const columns = useMemo<readonly TableColumnSpec[]>(
    () => (definition ? resolveTableColumns(selectedMode, definition) : []),
    [definition, selectedMode],
  );

  const declaredInputNames = useMemo(
    () => new Set(definition?.inputs.map((item) => item.name) ?? []),
    [definition],
  );

  const hasPendingParamEdits = useMemo(
    () =>
      parameterControls.some((control) => {
        const raw = draftParams[control.name];
        if (raw === undefined) return false;
        const parsed = Number(raw);
        return (
          !Number.isFinite(parsed) || parsed !== committedParams[control.name]
        );
      }),
    [parameterControls, draftParams, committedParams],
  );

  useEffect(() => {
    if (
      !activeSeries ||
      !activeReportId ||
      !definition ||
      sections.length === 0
    )
      return;

    const controller = new AbortController();
    const outputKeys = resolveBatchOutputKeys(
      selectedMode,
      definition,
      columns,
    );

    const fixedForBatch: Record<string, number> = {};
    for (const [key, value] of Object.entries(committedParams)) {
      if (declaredInputNames.has(key) && Number.isFinite(value)) {
        fixedForBatch[key] = value;
      }
    }

    const modeCacheKey = buildBatchCacheKey(
      selectedSeriesId,
      activeReportId,
      fixedForBatch,
      outputKeys,
    );
    const propsReportId = getPropertiesReportIdForProfile(activeSeries.profile);
    const needSeparateMass =
      propsReportId !== undefined &&
      propsReportId !== activeReportId &&
      !outputKeys.includes('mass_per_metre');
    const cachedMassMap = needSeparateMass
      ? getCachedSeriesMass(selectedSeriesId)
      : undefined;

    const cachedMode = getCachedBatchResult(modeCacheKey);

    if (cachedMode && (!needSeparateMass || cachedMassMap)) {
      setBatchResult(cachedMode);
      setMassBySectionId(cachedMassMap ?? new Map());
      setComputing(false);
      setProgress(undefined);
      return;
    }

    let active = true;
    setComputing(true);
    setError(undefined);

    const run = async () => {
      const modeInputRows = prepareBatchInputRows(
        sections,
        activeReportId,
        declaredInputNames,
      );

      const modeRes = cachedMode
        ? cachedMode
        : await executeChunkedBatch({
            reportId: activeReportId,
            rows: modeInputRows,
            fixed: fixedForBatch,
            outputs: outputKeys,
            signal: controller.signal,
            onProgress: (nextProgress) => {
              if (active) setProgress(nextProgress);
            },
          });

      if (!active) return;

      if (!cachedMode) {
        setCachedBatchResult(modeCacheKey, modeRes);
      }

      if (outputKeys.includes('mass_per_metre')) {
        const massMap = new Map<string, number>();
        sections.forEach((entry, idx) => {
          const mass = modeRes.outputsByRow[idx]?.mass_per_metre;
          if (mass !== undefined) massMap.set(entry.id, mass);
        });
        if (massMap.size > 0) {
          setCachedSeriesMass(selectedSeriesId, massMap);
        }
        setMassBySectionId(massMap);
        setBatchResult(modeRes);
        return;
      }

      let resolvedMassMap = cachedMassMap;
      if (needSeparateMass && propsReportId && !resolvedMassMap) {
        const propsDef = await fetchReportDefinition(propsReportId);
        const propsDeclared = new Set(propsDef.inputs.map((item) => item.name));
        const propsRows = prepareBatchInputRows(
          sections,
          propsReportId,
          propsDeclared,
        );
        const massRes = await executeChunkedBatch({
          reportId: propsReportId,
          rows: propsRows,
          outputs: ['mass_per_metre'],
          signal: controller.signal,
        });
        if (!active) return;
        const nextMass = new Map<string, number>();
        sections.forEach((entry, idx) => {
          const mass = massRes.outputsByRow[idx]?.mass_per_metre;
          if (mass !== undefined) nextMass.set(entry.id, mass);
        });
        setCachedSeriesMass(selectedSeriesId, nextMass);
        resolvedMassMap = nextMass;
      }

      setMassBySectionId(resolvedMassMap ?? new Map());
      setBatchResult(modeRes);
    };

    void run()
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof Error
            ? err.message
            : 'Series batch calculation failed',
        );
      })
      .finally(() => {
        if (active) {
          setComputing(false);
          setProgress(undefined);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    activeSeries,
    activeReportId,
    columns,
    committedParams,
    declaredInputNames,
    definition,
    runRevision,
    sections,
    selectedMode,
    selectedSeriesId,
  ]);

  const allRows = useMemo<readonly SeriesTableRow[]>(() => {
    if (!batchResult || sections.length === 0) return [];
    return buildSeriesTableRows(sections, batchResult, massBySectionId);
  }, [sections, batchResult, massBySectionId]);

  const sizingContext = useMemo(
    () =>
      activeModeMeta.isSizing
        ? { mode: selectedMode, reportId: activeReportId }
        : undefined,
    [activeModeMeta.isSizing, selectedMode, activeReportId],
  );

  const sizingSummary = useMemo(() => {
    if (!sizingContext || allRows.length === 0) return undefined;
    return selectLightestPassingSection(allRows, sizingContext);
  }, [sizingContext, allRows]);

  const displayedRows = useMemo(
    () => filterAndSortTableRows(allRows, filter, sort, sizingContext),
    [allRows, filter, sort, sizingContext],
  );

  const isLoading =
    loadingCatalog ||
    loadingContext ||
    computing ||
    (!error &&
      (!activeSeries ||
        !isContextMatching ||
        (sections.length > 0 && !batchResult)));

  const handleSort = useCallback((columnKey: string) => {
    setSort((current) => {
      if (current.column === columnKey) {
        return {
          column: columnKey,
          direction: current.direction === 'asc' ? 'desc' : 'asc',
        };
      }
      return {
        column: columnKey,
        direction:
          columnKey === 'designation' ||
          columnKey === 'mass' ||
          columnKey === 'depth'
            ? 'asc'
            : 'desc',
      };
    });
  }, []);

  function commitDraftParameters(event?: FormEvent) {
    event?.preventDefault();
    const next: Record<string, number> = { ...committedParams };
    for (const control of parameterControls) {
      const raw = draftParams[control.name];
      if (raw === undefined || raw.trim() === '') continue;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) continue;
      if (control.numericType === 'int' && !Number.isInteger(parsed)) continue;
      next[control.name] = parsed;
    }
    setCommittedParams(next);
    setRunRevision((rev) => rev + 1);
  }

  function handleSelectParamChange(name: string, rawValue: string) {
    const parsed = Number(rawValue);
    setDraftParams((prev) => ({ ...prev, [name]: rawValue }));
    if (Number.isFinite(parsed)) {
      setCommittedParams((prev) => ({ ...prev, [name]: parsed }));
    }
  }

  function handleRowDrilldown(entry: SectionCatalogEntryDto) {
    if (!activeReportId) return;
    const href = buildDrilldownHref(
      activeReportId,
      entry,
      committedParams,
      declaredInputNames,
    );
    onNavigate(href);
  }

  function buildExportData() {
    if (!activeSeries || !activeReportId) return undefined;
    return {
      metadata: {
        seriesName: activeSeries.name,
        seriesId: activeSeries.id,
        standard: activeSeries.standard,
        modeLabel: activeModeMeta.label,
        modeId: selectedMode,
        reportId: activeReportId,
        parameters: parameterControls.map((control) => ({
          label: control.label,
          value: formatParameterValueForDisplay(
            control,
            committedParams[control.name] ?? control.defaultValue,
          ),
        })),
        includeStatus: Boolean(activeModeMeta.isSizing),
        utilizationKey: activeModeMeta.utilizationKey,
      },
      columns,
      rows: displayedRows,
    };
  }

  function handleExportCsv() {
    const data = buildExportData();
    if (!data) return;
    const csv = buildCsvExport(data);
    triggerFileDownload(
      buildExportFilename(selectedSeriesId, selectedMode, 'csv'),
      csv,
      'text/csv;charset=utf-8',
    );
  }

  function handleExportXlsx() {
    const data = buildExportData();
    if (!data) return;
    const bytes = buildXlsxExport(data);
    triggerFileDownload(
      buildExportFilename(selectedSeriesId, selectedMode, 'xlsx'),
      bytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }

  const lightestId = sizingSummary?.lightest?.entry.id;

  return (
    <div className="flex min-h-dvh flex-col bg-background font-mono text-foreground">
      <header className="sticky top-0 z-40 flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-background px-4 py-2 sm:flex-nowrap sm:px-6 sm:py-0">
        <a
          href="/"
          onClick={(event) => {
            if (
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey
            ) {
              event.preventDefault();
              onNavigate('/');
            }
          }}
          className="shrink-0 font-heading text-base font-semibold tracking-tight text-foreground hover:text-primary"
        >
          CSO Library
        </a>

        <nav
          aria-label="Workspace views"
          className="flex items-center gap-1 border-l border-border pl-3 text-xs"
        >
          <a
            href="/"
            onClick={(event) => {
              if (
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey
              ) {
                event.preventDefault();
                onNavigate('/');
              }
            }}
            className="px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            Calculations
          </a>
          <a
            href="/tables"
            aria-current="page"
            onClick={(event) => event.preventDefault()}
            className="bg-primary/10 px-2.5 py-1.5 font-medium text-primary"
          >
            Series Tables
          </a>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            id="export-csv"
            disabled={displayedRows.length === 0 || isLoading}
            onClick={handleExportCsv}
            className="h-8 cursor-pointer border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
          >
            Export CSV
          </button>
          <button
            type="button"
            id="export-xlsx"
            disabled={displayedRows.length === 0 || isLoading}
            onClick={handleExportXlsx}
            className="h-8 cursor-pointer border border-primary bg-primary px-2.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/85 disabled:pointer-events-none disabled:opacity-50"
          >
            Export Excel (.xlsx)
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        <section className="space-y-3 border border-border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h1 className="font-heading text-lg font-semibold tracking-tight text-foreground">
                Eurocode 3 Series Resistance &amp; Member Sizing Tables
              </h1>
              <p className="text-xs text-muted-foreground">
                {activeSeries
                  ? `${activeSeries.name} · ${activeSeries.standard} · ${activeSeries.count} nominal designations · Live verified batch execution`
                  : 'Loading standard steel section catalog…'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="series-selector"
                className="text-[11px] font-medium text-muted-foreground"
              >
                Series
              </label>
              <select
                id="series-selector"
                aria-label="Select standard section series"
                disabled={loadingCatalog}
                value={selectedSeriesId}
                onChange={(event) =>
                  setSelectedSeriesId(
                    event.currentTarget.value as SectionSeriesId,
                  )
                }
                className="h-8 min-w-56 border border-input bg-background px-2.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
              >
                {SERIES_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.ids.map((id) => {
                      const summary = seriesById.get(id);
                      if (!summary) return null;
                      return (
                        <option key={id} value={id}>
                          {summary.name} ({summary.count})
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>

          <fieldset className="flex flex-wrap gap-1 border-0 p-0">
            <legend className="sr-only">Quick series switcher</legend>
            {QUICK_SERIES_IDS.map((seriesId) => {
              const summary = seriesById.get(seriesId);
              if (!summary) return null;
              const active = selectedSeriesId === seriesId;
              return (
                <button
                  key={seriesId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedSeriesId(seriesId)}
                  className={`cursor-pointer border px-2 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {SERIES_SHORT_LABELS[seriesId]}
                </button>
              );
            })}
          </fieldset>

          <div className="border-t border-border pt-3">
            <div
              role="tablist"
              aria-label="Design table mode"
              className="flex flex-wrap gap-1.5"
            >
              {supportedModes.map((mode) => {
                const active = selectedMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedMode(mode.id)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 border px-2.5 py-1.5 text-xs transition-colors ${
                      active
                        ? 'border-primary bg-primary/10 font-medium text-primary'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    <span>{mode.shortLabel}</span>
                    {mode.isSizing && (
                      <span className="border border-primary/40 bg-primary/10 px-1 py-px text-[9px] font-semibold tracking-wider text-primary uppercase">
                        Sizer
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {activeModeMeta.description}
            </p>
          </div>

          {parameterControls.length > 0 && (
            <form
              onSubmit={commitDraftParameters}
              className="flex flex-wrap items-end gap-3 border-t border-border pt-3"
            >
              {parameterControls.map((control) => (
                <div key={control.name} className="flex flex-col gap-1">
                  <label
                    htmlFor={`param-${control.name}`}
                    className="text-[11px] text-muted-foreground"
                  >
                    {control.label}
                    {control.unit ? ` (${control.unit})` : ''}
                  </label>
                  {control.choices && control.choices.length > 0 ? (
                    <select
                      id={`param-${control.name}`}
                      value={
                        draftParams[control.name] ??
                        String(control.defaultValue)
                      }
                      onChange={(event) =>
                        handleSelectParamChange(
                          control.name,
                          event.currentTarget.value,
                        )
                      }
                      className="h-8 min-w-28 border border-input bg-background px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
                    >
                      {control.choices.map((choice) => (
                        <option key={choice.value} value={String(choice.value)}>
                          {choice.label ?? String(choice.value)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={`param-${control.name}`}
                      type="number"
                      step={control.numericType === 'int' ? '1' : 'any'}
                      min={control.min}
                      max={control.max}
                      value={
                        draftParams[control.name] ??
                        String(control.defaultValue)
                      }
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setDraftParams((prev) => ({
                          ...prev,
                          [control.name]: value,
                        }));
                      }}
                      className="h-8 w-28 border border-input bg-background px-2 text-xs tabular-nums outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
                    />
                  )}
                </div>
              ))}

              <button
                type="submit"
                id="compute-table"
                disabled={computing}
                className={`h-8 cursor-pointer border px-3 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${
                  hasPendingParamEdits
                    ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/85'
                    : 'border-border bg-secondary text-secondary-foreground hover:bg-muted'
                }`}
              >
                {computing ? 'Computing…' : 'Compute table'}
              </button>
            </form>
          )}
        </section>

        {error && (
          <div
            role="alert"
            className="border border-destructive/40 bg-destructive/5 px-4 py-3 text-xs text-destructive"
          >
            {error}
          </div>
        )}

        {activeModeMeta.isSizing && sizingSummary && !isLoading && (
          <section
            aria-label="Member sizing recommendation"
            data-slot="lightest-passing-banner"
            className={
              sizingSummary.lightest
                ? 'flex flex-wrap items-center justify-between gap-3 border border-primary/40 bg-primary/5 px-4 py-3'
                : 'flex flex-wrap items-center justify-between gap-3 border border-destructive/40 bg-destructive/5 px-4 py-3'
            }
          >
            {sizingSummary.lightest ? (
              <>
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="bg-primary px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-primary-foreground uppercase">
                      Lightest passing section
                    </span>
                    <span className="font-heading text-sm font-semibold text-foreground">
                      {sizingSummary.lightest.designation}
                    </span>
                    {sizingSummary.lightest.massPerMetre !== undefined && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {sizingSummary.lightest.massPerMetre.toFixed(1)} kg/m
                      </span>
                    )}
                    <span className="text-xs font-medium text-primary tabular-nums">
                      η = {(sizingSummary.lightestUtilization ?? 0).toFixed(2)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {sizingSummary.passingCount} passing ·{' '}
                    {sizingSummary.failingCount} failing
                    {sizingSummary.errorCount > 0
                      ? ` · ${sizingSummary.errorCount} outside scope`
                      : ''}{' '}
                    of {sizingSummary.totalCount} designations in{' '}
                    {SERIES_SHORT_LABELS[selectedSeriesId]}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    sizingSummary.lightest &&
                    handleRowDrilldown(sizingSummary.lightest.entry)
                  }
                  className="h-8 cursor-pointer border border-primary bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/85"
                >
                  Open FormulaSheet →
                </button>
              </>
            ) : (
              <div className="space-y-0.5">
                <p className="text-xs font-medium text-destructive">
                  No passing section in {activeSeries?.name ?? selectedSeriesId}{' '}
                  for the current design actions (η ≤ 1.00).
                </p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {sizingSummary.lowestUtilization && (
                    <>
                      Closest candidate:{' '}
                      {sizingSummary.lowestUtilization.designation} (η ={' '}
                      {(sizingSummary.lowestUtilizationValue ?? 0).toFixed(2)}
                      ).{' '}
                    </>
                  )}
                  {sizingSummary.errorCount > 0
                    ? `${sizingSummary.errorCount} outside scope of ${sizingSummary.totalCount} designations. `
                    : ''}
                  Try a heavier series, different bolt class, or revised design
                  parameters.
                </p>
              </div>
            )}
          </section>
        )}

        <section className="flex flex-wrap items-center justify-between gap-3 border border-border bg-muted/25 px-3 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={filter.query}
              onChange={(event) => {
                const nextQuery = event.currentTarget.value;
                setFilter((prev) => ({
                  ...prev,
                  query: nextQuery,
                }));
              }}
              placeholder="Filter designation (e.g. 457x191)…"
              aria-label="Filter sections by designation"
              className="h-7 w-52 border border-input bg-background px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
            />
            <input
              type="number"
              min={0}
              step="any"
              value={maxDepthInput}
              onChange={(event) => {
                const raw = event.currentTarget.value;
                setMaxDepthInput(raw);
                const parsed = raw.trim() === '' ? undefined : Number(raw);
                setFilter((prev) => ({
                  ...prev,
                  maxDepthMm:
                    parsed !== undefined && Number.isFinite(parsed)
                      ? parsed
                      : undefined,
                }));
              }}
              placeholder="Max depth (mm)"
              aria-label="Maximum depth in millimetres"
              className="h-7 w-32 border border-input bg-background px-2 text-xs tabular-nums outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
            />
            {activeSeries?.profile !== 'bolts' && (
              <input
                type="number"
                min={0}
                step="any"
                value={maxMassInput}
                onChange={(event) => {
                  const raw = event.currentTarget.value;
                  setMaxMassInput(raw);
                  const parsed = raw.trim() === '' ? undefined : Number(raw);
                  setFilter((prev) => ({
                    ...prev,
                    maxMassKgM:
                      parsed !== undefined && Number.isFinite(parsed)
                        ? parsed
                        : undefined,
                  }));
                }}
                placeholder="Max mass (kg/m)"
                aria-label="Maximum mass per metre"
                className="h-7 w-36 border border-input bg-background px-2 text-xs tabular-nums outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50"
              />
            )}
            {activeModeMeta.isSizing && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 pl-1 text-xs select-none">
                <input
                  type="checkbox"
                  checked={filter.passingOnly}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setFilter((prev) => ({
                      ...prev,
                      passingOnly: checked,
                    }));
                  }}
                  className="size-3.5 accent-primary"
                />
                <span>Passing only</span>
              </label>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-muted-foreground tabular-nums">
            {isLoading ? (
              <span role="status" aria-live="polite" className="text-primary">
                {computing
                  ? progress
                    ? `Computing ${progress.completedRows}/${progress.totalRows} sections (batch ${Math.min(progress.chunkIndex + 1, progress.totalChunks)}/${progress.totalChunks})…`
                    : 'Computing verified series…'
                  : 'Loading section catalog…'}
              </span>
            ) : (
              <>
                <span>
                  {displayedRows.length} of {allRows.length} rows
                </span>
                {batchResult && (
                  <span className="border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    {batchResult.verificationStatus === 'passed'
                      ? 'Verified'
                      : batchResult.verificationStatus}
                  </span>
                )}
              </>
            )}
          </div>
        </section>

        <div className="relative overflow-x-auto border border-border bg-background">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-muted/95 text-[11px] text-muted-foreground">
              <tr>
                <SortableHeader
                  label="Designation"
                  unit="Click row for FormulaSheet"
                  align="left"
                  sort={sort}
                  columnKey="designation"
                  onSort={handleSort}
                />
                {activeSeries?.profile !== 'bolts' && (
                  <SortableHeader
                    label="Mass"
                    unit="kg/m"
                    align="right"
                    sort={sort}
                    columnKey="mass"
                    onSort={handleSort}
                  />
                )}
                <SortableHeader
                  label={activeSeries?.profile === 'bolts' ? 'd_b' : 'h / D'}
                  unit="mm"
                  align="right"
                  sort={sort}
                  columnKey="depth"
                  onSort={handleSort}
                />
                {columns.map((column) => (
                  <SortableHeader
                    key={column.key}
                    label={column.label}
                    unit={column.unit}
                    align="right"
                    sort={sort}
                    columnKey={column.key}
                    onSort={handleSort}
                  />
                ))}
                {activeModeMeta.isSizing && (
                  <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                    <div>Status</div>
                    <div className="text-[10px] font-normal text-muted-foreground/80">
                      η ≤ 1.00
                    </div>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading && displayedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length + 4}
                    className="px-4 py-12 text-center text-xs text-muted-foreground"
                  >
                    {computing
                      ? 'Running verified Eurocode 3 batch evaluation…'
                      : 'Loading standard section catalog and calculation definition…'}
                  </td>
                </tr>
              ) : displayedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length + 4}
                    className="px-4 py-12 text-center text-xs text-muted-foreground"
                  >
                    {error
                      ? 'Unable to display sections until the error above is resolved.'
                      : 'No sections match the active filters.'}
                  </td>
                </tr>
              ) : (
                displayedRows.map((row) => {
                  const evaluation = sizingContext
                    ? evaluateSizingRow(row, sizingContext)
                    : undefined;
                  const isPass = evaluation?.status === 'pass';
                  const isFail = evaluation?.status === 'fail';
                  const isNotApplicable =
                    evaluation?.status === 'not-applicable';
                  const isLightest = row.entry.id === lightestId;
                  const drilldownHref = activeReportId
                    ? buildDrilldownHref(
                        activeReportId,
                        row.entry,
                        committedParams,
                        declaredInputNames,
                      )
                    : '/';

                  return (
                    <tr
                      key={`${row.entry.series}:${row.entry.id}`}
                      onClick={() => handleRowDrilldown(row.entry)}
                      className={`cursor-pointer transition-colors hover:bg-muted/60 ${
                        isLightest
                          ? 'bg-primary/10'
                          : isFail
                            ? 'bg-destructive/5'
                            : isNotApplicable
                              ? 'bg-muted/30'
                              : ''
                      }`}
                    >
                      <td className="px-3 py-2 font-medium whitespace-nowrap">
                        <a
                          href={drilldownHref}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (
                              !event.metaKey &&
                              !event.ctrlKey &&
                              !event.shiftKey &&
                              !event.altKey
                            ) {
                              event.preventDefault();
                              handleRowDrilldown(row.entry);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 text-foreground hover:text-primary hover:underline"
                        >
                          <span>{row.designation}</span>
                          {isLightest && (
                            <span className="bg-primary px-1 py-px text-[9px] font-semibold tracking-wider text-primary-foreground uppercase">
                              Lightest
                            </span>
                          )}
                          {!activeModeMeta.isSizing && row.error && (
                            <span
                              title={row.error}
                              className="inline-block border border-border bg-muted px-1 py-px text-[9px] font-medium text-muted-foreground"
                            >
                              N/A
                            </span>
                          )}
                        </a>
                      </td>
                      {activeSeries?.profile !== 'bolts' && (
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-muted-foreground">
                          {row.massPerMetre !== undefined
                            ? row.massPerMetre.toFixed(1)
                            : '—'}
                        </td>
                      )}
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-muted-foreground">
                        {row.depthMm !== undefined
                          ? row.depthMm.toFixed(1)
                          : '—'}
                      </td>
                      {columns.map((column) => {
                        const rawVal = row.outputs[column.key];
                        const isOverUtil =
                          column.kind === 'utilization' &&
                          rawVal !== undefined &&
                          rawVal > 1.0;
                        const isSafeUtil =
                          column.kind === 'utilization' &&
                          !isNotApplicable &&
                          rawVal !== undefined &&
                          rawVal <= 1.0;
                        return (
                          <td
                            key={column.key}
                            className={`px-3 py-2 text-right tabular-nums whitespace-nowrap ${
                              isOverUtil
                                ? 'font-medium text-destructive'
                                : isSafeUtil
                                  ? 'font-medium text-primary'
                                  : isNotApplicable
                                    ? 'text-muted-foreground'
                                    : ''
                            }`}
                          >
                            {row.error
                              ? '—'
                              : formatScaledValue(rawVal, column)}
                          </td>
                        );
                      })}
                      {activeModeMeta.isSizing && (
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {isNotApplicable ? (
                            <span
                              title={evaluation.reason}
                              className="inline-block border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                            >
                              N/A
                            </span>
                          ) : isPass ? (
                            <span className="inline-block border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                              PASS
                            </span>
                          ) : isFail ? (
                            <span className="inline-block border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                              FAIL
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 pb-4 text-[11px] text-muted-foreground">
          <p>
            Click any section row to open the full verified EN 1993 FormulaSheet
            pre-populated with its exact dimensions and active design
            parameters.
          </p>
          <p>
            Apache-2.0 ("AS IS"). Qualified structural engineer review and
            sign-off remain required before design use.
          </p>
        </footer>
      </main>
    </div>
  );
}

interface SortableHeaderProps {
  readonly label: string;
  readonly unit: string;
  readonly align: 'left' | 'right';
  readonly sort: TableSortState;
  readonly columnKey: string;
  readonly onSort: (columnKey: string) => void;
}

function SortableHeader({
  label,
  unit,
  align,
  sort,
  columnKey,
  onSort,
}: SortableHeaderProps) {
  const active = sort.column === columnKey;
  const arrow = active ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : '';
  return (
    <th
      aria-sort={
        active
          ? sort.direction === 'asc'
            ? 'ascending'
            : 'descending'
          : 'none'
      }
      className={`px-3 py-2 font-medium whitespace-nowrap ${
        align === 'right' ? 'text-right' : 'text-left'
      }`}
    >
      <button
        type="button"
        onClick={() => onSort(columnKey)}
        className={`inline-flex cursor-pointer flex-col ${
          align === 'right' ? 'items-end' : 'items-start'
        } text-inherit transition-colors hover:text-foreground`}
      >
        <span className={active ? 'font-semibold text-foreground' : ''}>
          {label}
          {arrow}
        </span>
        <span className="text-[10px] font-normal text-muted-foreground/80">
          {unit}
        </span>
      </button>
    </th>
  );
}
