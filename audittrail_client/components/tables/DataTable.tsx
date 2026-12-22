"use client";
import {
  columnFilteringFeature, columnVisibilityFeature, createFilteredRowModel, createPaginatedRowModel, createSortedRowModel,
  filterFn_includesString, globalFilteringFeature, rowPaginationFeature, rowSelectionFeature, rowSortingFeature,
  sortFn_alphanumeric, sortFn_text, tableFeatures, useTable,
  type ColumnDef, type RowData, type PaginationState, type RowSelectionState, type SortingState, type ColumnVisibilityState,
} from "@tanstack/react-table";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@/components/icons/Icon";
import { Button, Checkbox, EmptyState, Input, Select, Skeleton, cx } from "@/components/ui";
import { Menu } from "@/components/ui/overlays";
import { downloadCsv } from "@/utils/export";

// Every feature this table uses is registered explicitly (required by TanStack Table v9).
export const TABLE_FEATURES = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  columnVisibilityFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
  filterFns: { includesString: filterFn_includesString },
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Col<T extends RowData> = ColumnDef<typeof TABLE_FEATURES, T, any>;

export interface CsvSpec<T> { fileName: string; headers: string[]; row: (r: T) => (string | number | null | undefined)[] }

export function DataTable<T extends RowData>({
  data, columns, getRowId, loading, searchPlaceholder = "Search", toolbar, bulkActions, csv, totals, empty, rowHref, initialSort,
  pageSize = 25, hiddenColumns = [], rightAlign = [], caption, searchValue, onSearchChange, selectable,
}: {
  data: T[];
  columns: Col<T>[];
  getRowId: (r: T) => string;
  loading?: boolean;
  searchPlaceholder?: string;
  toolbar?: ReactNode;
  bulkActions?: (rows: T[], clear: () => void) => ReactNode;
  csv?: CsvSpec<T>;
  totals?: { label: string; cells: Record<string, (rows: T[]) => ReactNode> };
  empty?: ReactNode;
  rowHref?: (r: T) => string;
  initialSort?: SortingState;
  pageSize?: number;
  hiddenColumns?: string[];
  rightAlign?: string[];
  caption: string;
  searchValue?: string;
  onSearchChange?: (v: string) => void;
  selectable?: boolean;
}) {
  const [sorting, setSorting] = useState<SortingState>(initialSort ?? []);
  const [innerSearch, setInnerSearch] = useState("");
  const globalFilter = searchValue ?? innerSearch;
  const setGlobalFilter = onSearchChange ?? setInnerSearch;
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize });
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>(() => Object.fromEntries(hiddenColumns.map((c) => [c, false])));
  const canSelect = Boolean(bulkActions) || selectable;

  const cols = useMemo<Col<T>[]>(() => {
    if (!canSelect) return columns;
    const sel: Col<T> = {
      id: "__select",
      enableSorting: false,
      enableHiding: false,
      header: ({ table }) => (
        <Checkbox label="Select all rows on this page" srOnlyLabel checked={table.getIsAllPageRowsSelected()} indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()}
          onChange={(v) => table.toggleAllPageRowsSelected(v)} />
      ),
      cell: ({ row }) => <Checkbox label={`Select row ${row.id}`} srOnlyLabel checked={row.getIsSelected()} onChange={(v) => row.toggleSelected(v)} />,
    };
    return [sel, ...columns];
  }, [columns, canSelect]);

  const table = useTable({
    features: TABLE_FEATURES,
    columns: cols,
    data,
    getRowId: (r) => getRowId(r),
    state: { sorting, globalFilter, pagination, rowSelection, columnVisibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: setPagination,
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: "includesString",
    enableRowSelection: canSelect,
  });

  // reset to the first page when the data set or search changes
  useEffect(() => { setPagination((p) => ({ ...p, pageIndex: 0 })); }, [globalFilter, data.length]);
  // drop selections that no longer exist
  useEffect(() => {
    setRowSelection((sel) => {
      const ids = new Set(data.map(getRowId));
      const next = Object.fromEntries(Object.entries(sel).filter(([k]) => ids.has(k)));
      return Object.keys(next).length === Object.keys(sel).length ? sel : next;
    });
  }, [data, getRowId]);

  const filteredRows = table.getFilteredRowModel().rows.map((r) => r.original);
  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  const rows = table.getRowModel().rows;
  const pageCount = table.getPageCount();
  const leaf = table.getVisibleLeafColumns();
  const clear = () => setRowSelection({});
  const toggleable = table.getAllLeafColumns().filter((c) => c.id !== "__select" && c.columnDef.enableHiding !== false);

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <div className="relative w-full min-w-0 sm:w-72">
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-500"><Icon name="search" size={16} /></span>
          <Input type="search" aria-label={searchPlaceholder} placeholder={searchPlaceholder} value={globalFilter ?? ""} onChange={(e) => setGlobalFilter(e.target.value)} className="pl-8" />
        </div>
        {toolbar}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {toggleable.length > 2 && (
            <Menu label="Columns" width={220}
              items={toggleable.map((c) => ({ label: typeof c.columnDef.header === "string" ? c.columnDef.header : c.id, checked: c.getIsVisible(), onSelect: () => c.toggleVisibility(!c.getIsVisible()) }))}
              trigger={({ toggle, ref, props }) => <Button ref={ref} size="sm" icon="columns" onClick={toggle} {...props}>Columns</Button>} />
          )}
          {csv && <Button size="sm" icon="download" onClick={() => downloadCsv(csv.fileName, csv.headers, filteredRows.map(csv.row))} disabled={!filteredRows.length}>Export CSV</Button>}
        </div>
      </div>

      {canSelect && selectedRows.length > 0 && bulkActions && (
        <div className="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-[10px] border border-brand-200 bg-brand-50 px-3 py-2" role="region" aria-label="Bulk actions">
          <span className="text-sm font-medium text-ink-900">{selectedRows.length} selected</span>
          <div className="flex flex-wrap items-center gap-2">{bulkActions(selectedRows, clear)}</div>
          <Button size="sm" variant="ghost" className="ml-auto" onClick={clear}>Clear selection</Button>
        </div>
      )}

      <div className="scroll-x border-t border-line">
        <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            {table.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                {g.headers.map((h) => {
                  const sorted = h.column.getIsSorted();
                  const canSort = h.column.getCanSort();
                  const right = rightAlign.includes(h.column.id);
                  return (
                    <th key={h.id} scope="col" aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : canSort ? "none" : undefined}
                      className={cx("sticky top-0 z-[1] whitespace-nowrap border-b border-line bg-canvas px-3 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-ink-500", right ? "text-right" : "text-left", h.column.id === "__select" && "w-10")}>
                      {h.isPlaceholder ? null : canSort ? (
                        <button type="button" onClick={h.column.getToggleSortingHandler()} className={cx("inline-flex items-center gap-1 uppercase hover:text-ink-900", right && "flex-row-reverse")}>
                          <table.FlexRender header={h} />
                          <Icon name={sorted === "asc" ? "arrow-up" : sorted === "desc" ? "arrow-down" : "sort"} size={13} className={sorted ? "text-accent-text" : "opacity-60"} />
                        </button>
                      ) : <table.FlexRender header={h} />}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading ? Array.from({ length: 6 }).map((_, i) => (
              <tr key={i}>{leaf.map((c) => <td key={c.id} className="border-b border-line px-3 py-3"><Skeleton className="h-4 w-full max-w-[160px]" /></td>)}</tr>
            )) : rows.length === 0 ? (
              <tr><td colSpan={leaf.length} className="border-b border-line">{empty ?? <EmptyState title={globalFilter ? "No results match your search" : "Nothing here yet"} body={globalFilter ? "Try a different search or clear the filters." : undefined} action={globalFilter ? <Button size="sm" onClick={() => setGlobalFilter("")}>Clear search</Button> : undefined} />}</td></tr>
            ) : rows.map((row) => {
              const href = rowHref?.(row.original);
              return (
                <tr key={row.id} className={cx("group transition-colors hover:bg-brand-50/60", row.getIsSelected() && "bg-brand-50")}>
                  {row.getVisibleCells().map((cell, ci) => {
                    const right = rightAlign.includes(cell.column.id);
                    const firstLink = href && ci === (canSelect ? 1 : 0);
                    return (
                      <td key={cell.id} className={cx("border-b border-line px-3 py-2.5 align-middle text-ink-900", right && "text-right tnum")}>
                        {firstLink ? <Link href={href} className="font-medium text-ink-900 no-underline hover:text-accent-text hover:underline"><table.FlexRender cell={cell} /></Link> : <table.FlexRender cell={cell} />}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          {totals && !loading && filteredRows.length > 0 && (
            <tfoot>
              <tr>
                {leaf.map((c, i) => (
                  <td key={c.id} className={cx("border-t-2 border-line-strong bg-canvas px-3 py-2.5 text-[13px] font-semibold text-ink-900", rightAlign.includes(c.id) && "text-right tnum")}>
                    {totals.cells[c.id] ? totals.cells[c.id](filteredRows) : i === (canSelect ? 1 : 0) ? `${totals.label} (${filteredRows.length})` : null}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13px] text-ink-500">
        <span className="tnum">
          {filteredRows.length === 0 ? "0 results" : `${pagination.pageIndex * pagination.pageSize + 1}–${Math.min((pagination.pageIndex + 1) * pagination.pageSize, filteredRows.length)} of ${filteredRows.length.toLocaleString()}`}
        </span>
        <label className="ml-auto flex items-center gap-2">
          <span>Rows per page</span>
          <Select aria-label="Rows per page" value={pagination.pageSize} onChange={(e) => setPagination({ pageIndex: 0, pageSize: Number(e.target.value) })} className="h-8 w-20">
            {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
        </label>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" icon="chevron-left" aria-label="Previous page" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()} />
          <span className="tnum px-1">Page {pageCount ? pagination.pageIndex + 1 : 0} of {pageCount}</span>
          <Button size="sm" variant="ghost" icon="chevron" aria-label="Next page" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()} />
        </div>
      </div>
    </div>
  );
}

export function FilterSelect({ label, value, onChange, options, className }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; className?: string }) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cx("h-9 w-auto min-w-[140px]", className)}>
      <option value="">{label}: All</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </Select>
  );
}
