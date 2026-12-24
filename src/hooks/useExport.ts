// The Export screen's state and the export itself (task T8.1;
// docs/ARCHITECTURE.md, Sections 10 and 11). Contents come from
// src/lib/export.ts, csv.ts and xlsx.ts; this hook reads the repositories,
// writes the file to the app's private cache and opens the share sheet.
//
// - Nothing is written or shared until the user confirms the privacy
//   warning. On confirming, the repositories are read again; if the period
//   or its transaction count changed, the new details are shown for a new
//   confirmation instead of exporting something different.
// - One export at a time, with a run token. Preparation (reading, building,
//   writing) is abandoned, and its file deleted, if the screen unmounts
//   (for example after the app lock relocks) or the app leaves the
//   foreground before the share sheet opens. Once the native share sheet is
//   open, the app leaving the foreground is expected; its result is
//   ignored if the screen is gone. The share sheet is never reopened
//   automatically.
// - Closing the share sheet doesn't show that a file was sent or saved.
//   Tracker can't take back a file another app has received.
// - Files live in the cache folder "tracker-exports". Shared files are
//   kept, so the receiving app can read them; Tracker's own export files
//   older than 24 hours are removed (best effort) when the screen opens and
//   before each export, except files in use. Android may clear the cache
//   sooner. Files that were never shared are deleted at once.
// - Nothing from the export (rows, notes, totals) is logged.

import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { listCategories } from '../db/repositories/categories';
import { listCycleSettings } from '../db/repositories/settings';
import {
  listTransactions,
  type Transaction,
} from '../db/repositories/transactions';
import type { CycleRule } from '../lib/cycle';
import { localDateOf, type LocalDate } from '../lib/dates';
import {
  buildCsv,
  EXPORT_MIME_TYPES,
  exportFileName,
  exportRows,
  exportSummary,
  formatExportedAt,
  resolveExportPeriod,
  staleExportFiles,
  type ExportCategory,
  type ExportFormat,
  type ExportPeriod,
} from '../lib/export';
import type { CycleSelection } from '../lib/home';
import { buildWorkbook } from '../lib/xlsx';

const EXPORT_FOLDER = 'tracker-exports';

// Files handed to a share sheet that hasn't closed yet, across screen
// instances: never removed by the cleanup.
const inUse = new Set<string>();

type Snapshot = {
  rules: CycleRule[];
  transactions: Transaction[];
  categoryById: Map<string, ExportCategory>;
  now: number;
};

function readSnapshot(): Snapshot {
  const rules = listCycleSettings().map(
    ({ id, startDay, effectiveFrom, createdAt }) => ({
      id,
      startDay,
      effectiveFrom,
      createdAt,
    }),
  );
  const categories = listCategories();
  return {
    rules,
    transactions: listTransactions(),
    categoryById: new Map(
      categories.map(({ id, name, type }) => [id, { id, name, type }] as const),
    ),
    now: Date.now(),
  };
}

function exportFolder(): Directory {
  return new Directory(Paths.cache, EXPORT_FOLDER);
}

function removeQuietly(file: File): void {
  try {
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best effort: Android may clear the cache later.
  }
}

// Removes Tracker's export files older than the retention time.
function removeStaleExports(now: number, keep: ReadonlySet<string>): void {
  try {
    const folder = exportFolder();
    if (!folder.exists) {
      return;
    }
    const files = folder
      .list()
      .filter((item): item is File => item instanceof File);
    const stale = new Set(
      staleExportFiles(
        files.map((file) => ({
          name: file.name,
          modifiedAt: file.modificationTime,
        })),
        now,
        keep,
      ),
    );
    for (const file of files) {
      if (stale.has(file.name)) {
        removeQuietly(file);
      }
    }
  } catch {
    // Best effort.
  }
}

// A new, empty file with an unused name.
function newExportFile(format: ExportFormat, slug: string, now: number): File {
  const folder = exportFolder();
  if (!folder.exists) {
    folder.create({ intermediates: true, idempotent: true });
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    const file = new File(folder, exportFileName(format, slug, now, attempt));
    if (!file.exists) {
      file.create();
      return file;
    }
  }
  throw new Error('no free export file name');
}

export type PeriodKind = ExportPeriod['kind'];

export type ExportNotice =
  | 'changed'
  | 'read_failed'
  | 'missing_category'
  | 'too_large'
  | 'unavailable'
  | 'write_failed'
  | 'stopped'
  | 'share_failed'
  | 'closed';

export const EXPORT_MESSAGES: Record<ExportNotice, string> = {
  changed:
    'The period or its transactions changed. Check the details and confirm again.',
  read_failed:
    'Couldn’t read your transactions. Nothing was written or shared.',
  missing_category:
    'Couldn’t export: a transaction’s category couldn’t be found. Nothing was written or shared.',
  too_large:
    'Couldn’t export: an amount is too large for the file. Nothing was written or shared.',
  unavailable: 'Sharing isn’t available on this device. Nothing was written.',
  write_failed: 'Couldn’t create the file. Nothing was shared.',
  stopped:
    'Export stopped because Tracker left the screen. Nothing was shared.',
  share_failed: 'Couldn’t open the share sheet. Nothing was shared.',
  closed:
    'The share sheet was closed. Tracker can’t tell whether the file was sent or saved.',
};

// Shown, with Share file and Cancel, before anything is written (Section 10).
export const EXPORT_WARNING =
  'This file isn’t encrypted. It contains your transactions and notes. Anyone who gets it can read it. Only share it with apps and people you trust.';

export type ExportPhase = 'idle' | 'confirm' | 'preparing' | 'sharing';

// What the user confirmed: exporting must match it exactly.
type Confirmed = {
  key: string;
  label: string;
  count: number;
  format: ExportFormat;
};

export function useExport() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(() => {
    try {
      return readSnapshot();
    } catch {
      return null;
    }
  });
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [kind, setKind] = useState<PeriodKind>('current');
  const [selection, setSelection] = useState<CycleSelection>('current');
  const [range, setRange] = useState<{ from: LocalDate; to: LocalDate } | null>(
    null,
  );
  const [phase, setPhaseState] = useState<ExportPhase>('idle');
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);
  const [notice, setNotice] = useState<ExportNotice | null>(null);

  const phaseRef = useRef<ExportPhase>('idle');
  const tokenRef = useRef(0);
  const mountedRef = useRef(true);

  const setPhase = useCallback((next: ExportPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  // The default custom range: the current cycle's first day to today.
  const defaultRange = useMemo(() => {
    if (snapshot === null) {
      return null;
    }
    const current = resolveExportPeriod(
      { kind: 'current' },
      snapshot.rules,
      [],
      snapshot.now,
    );
    const start =
      current.ok && current.period.selected !== null
        ? localDateOf(current.period.selected.cycle.start)
        : localDateOf(snapshot.now);
    return { from: start, to: localDateOf(snapshot.now) };
  }, [snapshot]);

  const activeRange = range ?? defaultRange;

  const period: ExportPeriod | null = useMemo(() => {
    switch (kind) {
      case 'current':
        return { kind };
      case 'cycle':
        return { kind, selection };
      case 'range':
        return activeRange === null ? null : { kind, ...activeRange };
      case 'everything':
        return { kind };
    }
  }, [kind, selection, activeRange]);

  const preview = useMemo(() => {
    if (snapshot === null || period === null) {
      return null;
    }
    return resolveExportPeriod(
      period,
      snapshot.rules,
      snapshot.transactions,
      snapshot.now,
    );
  }, [snapshot, period]);

  useEffect(() => {
    mountedRef.current = true;
    removeStaleExports(Date.now(), inUse);
    // Leaving the foreground abandons a preparation in progress. An open
    // share sheet is expected to background the app, so it is left alone.
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active' && phaseRef.current === 'preparing') {
        tokenRef.current += 1;
        phaseRef.current = 'idle';
        setPhaseState('idle');
        setConfirmed(null);
        setNotice('stopped');
      }
    });
    return () => {
      mountedRef.current = false;
      tokenRef.current += 1;
      subscription.remove();
    };
  }, []);

  const idle = phase === 'idle';

  const retry = useCallback(() => {
    try {
      setSnapshot(readSnapshot());
    } catch {
      setSnapshot(null);
    }
  }, []);

  const choose = useCallback((change: () => void) => {
    if (phaseRef.current !== 'idle') {
      return;
    }
    setNotice(null);
    change();
  }, []);

  const canExport =
    snapshot !== null &&
    idle &&
    preview !== null &&
    preview.ok &&
    preview.period.transactions.length > 0;

  // Shows the privacy warning; nothing is written yet.
  const requestExport = useCallback(() => {
    if (
      !canExport ||
      phaseRef.current !== 'idle' ||
      preview === null ||
      !preview.ok
    ) {
      return;
    }
    setNotice(null);
    setConfirmed({
      key: preview.period.key,
      label: preview.period.label,
      count: preview.period.transactions.length,
      format,
    });
    setPhase('confirm');
  }, [canExport, preview, format, setPhase]);

  const cancel = useCallback(() => {
    if (phaseRef.current !== 'confirm') {
      return;
    }
    setConfirmed(null);
    setPhase('idle');
  }, [setPhase]);

  const share = useCallback(async () => {
    if (
      phaseRef.current !== 'confirm' ||
      confirmed === null ||
      period === null
    ) {
      return;
    }
    const token = ++tokenRef.current;
    const live = () => mountedRef.current && tokenRef.current === token;
    const finish = (result: ExportNotice) => {
      if (live()) {
        setConfirmed(null);
        setPhase('idle');
        setNotice(result);
      }
    };
    setPhase('preparing');
    setNotice(null);

    let fresh: Snapshot;
    try {
      fresh = readSnapshot();
    } catch {
      finish('read_failed');
      return;
    }
    setSnapshot(fresh);
    const resolved = resolveExportPeriod(
      period,
      fresh.rules,
      fresh.transactions,
      fresh.now,
    );
    if (
      !resolved.ok ||
      resolved.period.key !== confirmed.key ||
      resolved.period.label !== confirmed.label ||
      resolved.period.transactions.length !== confirmed.count ||
      confirmed.format !== format
    ) {
      // Show the new details; the user confirms again from the Export button.
      finish('changed');
      return;
    }
    const { period: chosen } = resolved;

    // One snapshot for both sheets and the CSV.
    const rows = exportRows(chosen.transactions, fresh.categoryById);
    const summary = exportSummary(chosen.transactions, fresh.categoryById);
    if (!rows.ok || !summary.ok) {
      finish('missing_category');
      return;
    }
    let content: string | Uint8Array;
    try {
      content =
        format === 'csv'
          ? buildCsv(rows.rows)
          : buildWorkbook({
              periodLabel: chosen.label,
              exportedAt: formatExportedAt(fresh.now),
              rows: rows.rows,
              summary: summary.summary,
            });
    } catch {
      finish('too_large');
      return;
    }

    let available = false;
    try {
      available = await Sharing.isAvailableAsync();
    } catch {
      available = false;
    }
    if (!live()) {
      return;
    }
    if (!available) {
      finish('unavailable');
      return;
    }

    removeStaleExports(Date.now(), inUse);
    let file: File;
    try {
      file = newExportFile(format, chosen.slug, fresh.now);
    } catch {
      finish('write_failed');
      return;
    }
    try {
      await file.write(content);
    } catch {
      removeQuietly(file);
      finish('write_failed');
      return;
    }
    if (!live() || AppState.currentState !== 'active') {
      // Never shared: remove it. The lifecycle listener already reported it.
      removeQuietly(file);
      finish('stopped');
      return;
    }

    setPhase('sharing');
    inUse.add(file.name);
    try {
      await Sharing.shareAsync(file.uri, {
        mimeType: EXPORT_MIME_TYPES[format],
        dialogTitle: 'Share Tracker export',
      });
      finish('closed');
    } catch {
      removeQuietly(file);
      finish('share_failed');
    } finally {
      inUse.delete(file.name);
    }
  }, [confirmed, period, format, setPhase]);

  if (snapshot === null) {
    return { status: 'error' as const, retry };
  }

  const resolvedOk = preview !== null && preview.ok ? preview.period : null;

  return {
    status: 'ready' as const,
    retry,
    format,
    setFormat: (value: ExportFormat) => choose(() => setFormat(value)),
    kind,
    setKind: (value: PeriodKind) => choose(() => setKind(value)),
    selected: resolvedOk?.selected ?? null,
    setSelection: (value: CycleSelection) => choose(() => setSelection(value)),
    range: activeRange,
    setRange: (value: { from: LocalDate; to: LocalDate }) =>
      choose(() => setRange(value)),
    now: snapshot.now,
    periodLabel: resolvedOk?.label ?? null,
    count: resolvedOk?.transactions.length ?? 0,
    invalidRange: preview !== null && !preview.ok,
    canExport,
    phase,
    confirmed,
    message: notice === null ? null : EXPORT_MESSAGES[notice],
    requestExport,
    cancel,
    share,
  };
}
