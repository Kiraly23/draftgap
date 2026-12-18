import { Table as TanstackTable, flexRender, Row } from "@tanstack/solid-table";
import { createVirtualizer } from "@tanstack/solid-virtual";
import { For, JSX, Show, createMemo } from "solid-js";
import { cn } from "../../utils/style";

interface Props<T> {
    table: TanstackTable<T>;
    onClickRow?: (row: Row<T>) => void;
    rowClassName?: (row: Row<T>) => string;
}

export function Table<T>(props: Props<T> & JSX.HTMLAttributes<HTMLDivElement>) {
    let tableEl: HTMLTableElement | undefined;

    const rows = createMemo(() => props.table.getRowModel().rows);

    const rowVirtualizer = createVirtualizer<Element, Element>({
        getScrollElement: () => tableEl!,
        estimateSize: () => 39,
        get count() {
            return rows().length;
        },
        overscan: 10,
    });

    const virtualRows = createMemo(() => rowVirtualizer.getVirtualItems());
    // Each row keeps its own element across scrolls: a fresh object per
    // render would rebuild every row and swallow clicks landing meanwhile
    const positionOf = createMemo(
        () => new Map(rows().map((row, i) => [row.id, i])),
    );

    const paddingTop = () =>
        virtualRows().length > 0 ? virtualRows()?.[0]?.start || 0 : 0;
    const paddingBottom = () =>
        virtualRows().length > 0
            ? rowVirtualizer.getTotalSize() -
              (virtualRows()?.[virtualRows().length - 1]?.end || 0)
            : 0;

    return (
        <div
            ref={tableEl}
            {...props}
            class={cn(
                "rounded-md overflow-auto max-h-full max-w-full",
                props.class,
            )}
        >
            <table
                class="min-w-full text-[13px]"
                classList={{
                    "divide-y divide-line": rows.length > 0,
                }}
            >
                <thead class="bg-bg sticky top-0 z-1">
                    <For each={props.table.getHeaderGroups()}>
                        {(headerGroup) => (
                            <tr>
                                <For each={headerGroup.headers}>
                                    {(header, i) => (
                                        <th
                                            scope="col"
                                            class={cn(
                                                "py-2 px-2 text-left text-[11px] font-medium text-ink-2 w-full whitespace-nowrap transition-colors",
                                                {
                                                    "pl-4": i() === 0,
                                                    "pr-4":
                                                        i() ===
                                                        headerGroup.headers
                                                            .length -
                                                            1,
                                                    "hover:text-ink-2 cursor-default":
                                                        header.column.getCanSort(),
                                                },
                                                (
                                                    header.column.columnDef
                                                        .meta as any
                                                )?.headerClass,
                                            )}
                                            onClick={header.column.getToggleSortingHandler()}
                                        >
                                            <div class="flex items-center gap-1">
                                                {header.isPlaceholder
                                                    ? null
                                                    : flexRender(
                                                          header.column
                                                              .columnDef.header,
                                                          header.getContext(),
                                                      )}
                                                <Show
                                                    when={
                                                        header.column.getIsSorted() !==
                                                        false
                                                    }
                                                >
                                                    <span class="text-[9px]">
                                                        {
                                                            {
                                                                asc: " ▲",
                                                                desc: " ▼",
                                                            }[
                                                                header.column.getIsSorted() as string
                                                            ]
                                                        }
                                                    </span>
                                                </Show>
                                            </div>
                                        </th>
                                    )}
                                </For>
                            </tr>
                        )}
                    </For>
                </thead>
                <tbody class="divide-y divide-line-soft bg-bg">
                    <Show when={paddingTop() > 0}>
                        <tr>
                            <td style={{ height: `${paddingTop()}px` }} />
                        </tr>
                    </Show>
                    <For
                        each={virtualRows()
                            .map((v) => rows()[v.index])
                            .filter((row) => row)}
                    >
                        {(row) => (
                            <tr
                                // Rows are not all the same height (a duo hint
                                // adds a line): measure them so scroll is exact
                                data-index={positionOf().get(row.id)}
                                ref={(el) =>
                                    queueMicrotask(() =>
                                        rowVirtualizer.measureElement(el),
                                    )
                                }
                                class="transition-colors duration-150 group/row"
                                classList={{
                                    "hover:bg-raised": Boolean(
                                        props.onClickRow,
                                    ),
                                    [props.rowClassName?.(row) ?? ""]: true,
                                }}
                                onClick={() => props.onClickRow?.(row)}
                                tabindex={props.onClickRow ? 0 : undefined}
                                onSubmit={() => props.onClickRow?.(row)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                        props.onClickRow?.(row);
                                    }
                                }}
                            >
                                <For each={row.getVisibleCells()}>
                                    {(cell, i) => (
                                        <td
                                            class={cn(
                                                "whitespace-nowrap py-1.5 px-2 group/cell transition-colors",
                                                {
                                                    "pl-4": i() === 0,
                                                    "pr-4":
                                                        i() ===
                                                        row.getVisibleCells()
                                                            .length -
                                                            1,
                                                    "hover:bg-raised cursor-default":
                                                        Boolean(
                                                            (
                                                                cell.column
                                                                    .columnDef
                                                                    .meta as any
                                                            )?.onClickCell,
                                                        ),
                                                },
                                                (
                                                    cell.column.columnDef
                                                        .meta as any
                                                )?.cellClass,
                                            )}
                                            onClick={(e) =>
                                                (
                                                    cell.column.columnDef
                                                        .meta as any
                                                )?.onClickCell?.(
                                                    e,
                                                    cell.getContext(),
                                                )
                                            }
                                        >
                                            {flexRender(
                                                cell.column.columnDef.cell,
                                                cell.getContext(),
                                            )}
                                        </td>
                                    )}
                                </For>
                            </tr>
                        )}
                    </For>
                    <Show when={paddingBottom() > 0}>
                        <tr>
                            <td style={{ height: `${paddingBottom()}px` }} />
                        </tr>
                    </Show>
                    <Show when={rows().length === 0}>
                        <tr>
                            <td
                                class="py-6 px-2 text-center text-[13px] text-ink-3"
                                colspan="100%"
                            >
                                No results
                            </td>
                        </tr>
                    </Show>
                </tbody>
                <Show
                    when={props.table
                        .getFooterGroups()
                        .flatMap((g) => g.headers)
                        .some((h) => h.column.columnDef.footer)}
                >
                    <tfoot class="bg-bg">
                        <For each={props.table.getFooterGroups()}>
                            {(footerGroup) => (
                                <tr>
                                    <For each={footerGroup.headers}>
                                        {(footer, i) => (
                                            <th
                                                scope="col"
                                                class={cn(
                                                    "py-2 px-2 text-left text-[12px] font-medium text-ink-2 w-full",
                                                    {
                                                        "pl-4": i() === 0,
                                                        "pr-4":
                                                            i() ===
                                                            footerGroup.headers
                                                                .length -
                                                                1,
                                                    },
                                                    (
                                                        footer.column.columnDef
                                                            .meta as any
                                                    )?.footerClass,
                                                )}
                                            >
                                                {footer.isPlaceholder
                                                    ? null
                                                    : flexRender(
                                                          footer.column
                                                              .columnDef.footer,
                                                          footer.getContext(),
                                                      )}
                                            </th>
                                        )}
                                    </For>
                                </tr>
                            )}
                        </For>
                    </tfoot>
                </Show>
            </table>
        </div>
    );
}
