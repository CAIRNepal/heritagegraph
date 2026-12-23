'use client';

import * as React from 'react';
import Link from 'next/link';
import { dataApiPath } from '@/lib/api-paths';
import { apiFetchJson, getApiErrorMessage } from '@/lib/api-client';
import { limitOffsetSearchParams, totalPages } from '@/lib/drf-pagination';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconChevronsRight,
  IconGripVertical,
  IconLayoutColumns,
  IconLoader,
  IconPlus,
  IconTrendingUp,
} from '@tabler/icons-react';
import {
  ColumnDef,
  ColumnFiltersState,
  FilterFn,
  flexRender,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  Row,
  SortingState,
  useReactTable,
  VisibilityState,
} from '@tanstack/react-table';
import { toast } from 'sonner';
import { z } from 'zod';

import { useIsMobile } from '@/hooks/use-mobile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { rankItem } from '@tanstack/match-sorter-utils';

import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card';
import { useState } from 'react';
import { useFormat } from '@/hooks/use-format';

// --- 1. UPDATED SCHEMA TO MATCH API RESPONSE ---
export const schema = z.object({
  id: z.union([z.number(), z.string()]),
  title: z.string(),
  description: z.string(),
  contributor: z.string(),
  status: z.string(),
  created_at: z.string(),
  name: z.string(),
  aliases: z.string().optional().nullable(),
  birth_date: z.string().optional().nullable(),
  death_date: z.string().optional().nullable(),
  occupation: z.string().optional().nullable(),
  biography: z.string().optional().nullable(),
});

// Create a separate component for the drag handle
function DragHandle({ id }: { id: string | number }) {
  const { attributes, listeners } = useSortable({
    id,
  });

  return (
    <Button
      {...attributes}
      {...listeners}
      variant="ghost"
      size="icon"
      className="text-muted-foreground size-7 hover:bg-transparent"
    >
      <IconGripVertical className="text-muted-foreground size-3" />
      <span className="sr-only">Drag to reorder</span>
    </Button>
  );
}

// Custom fuzzy filter
const fuzzyFilter: FilterFn<unknown> = (row, columnId, value, addMeta) => {
  const itemRank = rankItem(row.getValue(columnId), value);
  addMeta({ itemRank });
  return itemRank.passed;
};

// --- 2. UPDATED COLUMNS DEFINITION ---
function DateCell({ value, fallback }: { value?: string | null; fallback?: string }) {
  const { date } = useFormat();
  return <>{value ? date(value) : fallback}</>;
}

const columns: ColumnDef<z.infer<typeof schema>>[] = [
  {
    id: 'drag',
    header: () => null,
    cell: ({ row }) => <DragHandle id={row.original.id} />,
    enableHiding: false,
  },
  {
    id: 'select',
    header: ({ table }) => (
      <div className="flex items-center justify-center">
        <Checkbox
          checked={
            table.getIsAllPageRowsSelected() ||
            (table.getIsSomePageRowsSelected() && 'indeterminate')
          }
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label="Select all"
        />
      </div>
    ),
    cell: ({ row }) => (
      <div className="flex items-center justify-center">
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label="Select row"
        />
      </div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: 'title', // Displaying Title (e.g., Lord Shiva)
    header: 'Title',
    cell: ({ row }) => {
      return <TableCellViewer item={row.original} />;
    },
    enableHiding: false,
    enableColumnFilter: true,
  },
  {
    accessorKey: 'name', // Added Name column (e.g., Mahadev)
    header: 'Name',
    cell: ({ row }) => <span>{row.original.name}</span>,
    enableColumnFilter: true,
  },
  {
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => (
      <div className="max-w-xs truncate">
        {row.original.description || 'No description'}
      </div>
    ),
    enableColumnFilter: true,
  },
  {
    accessorKey: 'contributor', // Mapped to 'contributor' from JSON
    header: 'Contributor',
    cell: ({ row }) => {
      const contributor = row.original.contributor;
      return (
        <Link href={`/users/${contributor}`}>
          <Badge variant="secondary" className="cursor-pointer">
            @{contributor}
          </Badge>
        </Link>
      );
    },
    enableColumnFilter: true,
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => (
      <Badge
        variant="outline"
        className={
          row.original.status === 'approved'
            ? 'text-success'
            : row.original.status === 'pending'
            ? 'text-warning'
            : 'text-destructive'
        }
      >
        {row.original.status.charAt(0).toUpperCase() +
          row.original.status.slice(1)}
      </Badge>
    ),
    enableColumnFilter: true,
    filterFn: (row, columnId, value: string) =>
      row
        .getValue<string>(columnId)
        .toLowerCase()
        .includes(value.toLowerCase()),
  },
  {
    accessorKey: 'created_at',
    header: 'Created At',
    cell: ({ row }) => <DateCell value={row.original.created_at} />,
    enableColumnFilter: true,
    filterFn: (row, columnId, value: string) => {
      // Match against the stored ISO date: the displayed text depends on the interface locale.
      return String(row.getValue<string>(columnId) ?? '').includes(value);
    },
  },
  // Added Actions Button back for direct access
  {
    id: 'actions',
    header: 'Actions',
    cell: ({ row }) => {
      const id = row.original.id;
      return (
        <Button variant="ghost" size="sm" asChild>
           <Link href={`/knowledge/entity/view/${id}`}>View</Link>
        </Button>
      );
    },
    enableColumnFilter: false,
  },
];

function DraggableRow({ row }: { row: Row<z.infer<typeof schema>> }) {
  // Use id instead of submission_id
  const { transform, transition, setNodeRef, isDragging } = useSortable({
    id: row.original.id, 
  });

  return (
    <TableRow
      data-state={row.getIsSelected() && 'selected'}
      data-dragging={isDragging}
      ref={setNodeRef}
      className="relative z-0 data-[dragging=true]:z-10 data-[dragging=true]:opacity-80"
      style={{
        transform: CSS.Transform.toString(transform),
        transition: transition,
      }}
    >
      {row.getVisibleCells().map((cell) => (
        <TableCell key={cell.id}>
          {flexRender(cell.column.columnDef.cell, cell.getContext())}
        </TableCell>
      ))}
    </TableRow>
  );
}

export function DataTable() {
  const [data, setData] = React.useState<z.infer<typeof schema>[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [rowSelection, setRowSelection] = React.useState({});
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({});
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([]);
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [pagination, setPagination] = React.useState({
    pageIndex: 0,
    pageSize: 10,
  });

  const [pageCount, setPageCount] = React.useState(-1);

  const sortableId = React.useId();
  const sensors = useSensors(
    useSensor(MouseSensor, {}),
    useSensor(TouchSensor, {}),
    useSensor(KeyboardSensor, {}),
  );

  const dataIds = React.useMemo<UniqueIdentifier[]>(
    () => (Array.isArray(data) ? data.map((d) => d.id) : []),
    [data]
  );

  const table = useReactTable({
    data,
    columns,
    filterFns: {
      fuzzy: fuzzyFilter,
    },
    state: {
      sorting,
      columnVisibility,
      rowSelection,
      columnFilters,
      pagination,
    },
    // Updated to use 'id'
    getRowId: (row) => row.id.toString(), 
    enableRowSelection: true,
    onRowSelectionChange: setRowSelection,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    manualPagination: true,
    pageCount,
  });

  // --- 3. FETCH LOGIC UPDATED ---
  React.useEffect(() => {
    const fetchData = async () => {
      try {
        const sp = limitOffsetSearchParams(
          pagination.pageIndex + 1,
          pagination.pageSize,
        );
        const result = await apiFetchJson<{
          count: number;
          results: Array<{
            submission_id: string;
            title: string;
            description: string;
            contributor: number;
            contributor_username?: string;
            status: string;
            created_at: string;
          }>;
        }>(`${dataApiPath('submissions')}?${sp}`, {
          headers: { Accept: 'application/json' },
        });
        const rows = (result.results ?? []).map((row) => ({
          id: row.submission_id,
          title: row.title,
          description: row.description ?? '',
          contributor: String(row.contributor_username ?? row.contributor),
          status: row.status,
          created_at: row.created_at,
          name: row.title,
        }));
        setData(rows);
        setPageCount(totalPages(result.count, pagination.pageSize));

      } catch (error) {
        toast.error(
          getApiErrorMessage(error, 'Could not load search results. Please try again.')
        );
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [pagination.pageIndex, pagination.pageSize]);


  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (active && over && active.id !== over.id) {
      setData((old) => {
        const safeData = Array.isArray(old) ? old : [];
        const oldIndex = safeData.findIndex((item) => item.id === active.id);
        const newIndex = safeData.findIndex((item) => item.id === over.id);
        return arrayMove(safeData, oldIndex, newIndex);
      });
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <IconLoader className="animate-spin h-8 w-8" />
      </div>
    );
  }

  return (
    <Tabs defaultValue="outline" className="w-full flex-col justify-start gap-6">
      <div className="flex items-center justify-between px-4 lg:px-6">
        <Label htmlFor="view-selector" className="sr-only">
          View
        </Label>
        <Select defaultValue="outline">
          <SelectTrigger
            className="flex w-fit @4xl/main:hidden"
            size="sm"
            id="view-selector"
          >
            <SelectValue placeholder="Select a view" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="outline">Outline</SelectItem>
            <SelectItem value="past-performance">Under Review</SelectItem>
            <SelectItem value="key-personnel">Reviewed</SelectItem>
            <SelectItem value="focus-documents">Accepted</SelectItem>
          </SelectContent>
        </Select>
        <TabsList className="**:data-[slot=badge]:bg-muted-foreground/30 hidden **:data-[slot=badge]:size-5 **:data-[slot=badge]:rounded-full **:data-[slot=badge]:px-1 @4xl/main:flex">
          <TabsTrigger value="outline">All Submissions</TabsTrigger>
          <TabsTrigger value="past-performance">
            Under Review <Badge variant="secondary">3</Badge>
          </TabsTrigger>
          <TabsTrigger value="key-personnel">
            Reviewed <Badge variant="secondary">2</Badge>
          </TabsTrigger>
          <TabsTrigger value="focus-documents">Accepted</TabsTrigger>
        </TabsList>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <IconLayoutColumns />
                <span className="hidden lg:inline">Customize Columns</span>
                <span className="lg:hidden">Columns</span>
                <IconChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {table
                .getAllColumns()
                .filter(
                  (column) =>
                    typeof column.accessorFn !== 'undefined' && column.getCanHide(),
                )
                .map((column) => {
                  return (
                    <DropdownMenuCheckboxItem
                      key={column.id}
                      className="capitalize"
                      checked={column.getIsVisible()}
                      onCheckedChange={(value) => column.toggleVisibility(!!value)}
                    >
                      {column.id}
                    </DropdownMenuCheckboxItem>
                  );
                })}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button variant="outline" size="sm">
            <IconPlus />
            <span className="hidden lg:inline">Add Submission</span>
          </Button>
        </div>
      </div>
      <TabsContent
        value="outline"
        className="relative flex flex-col gap-4 overflow-auto px-4 lg:px-6"
      >
        <div className="overflow-hidden border">
          <DndContext
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragEnd={handleDragEnd}
            sensors={sensors}
            id={sortableId}
          >
            <Table>
              <TableHeader className="bg-muted">
                {/* Header Row */}
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => (
                      <TableHead key={header.id} colSpan={header.colSpan}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}

                {/* Filter Row */}
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={`${headerGroup.id}-filter`} className="bg-background">
                    {headerGroup.headers.map((header) => {
                      const column = header.column;
                      return (
                        <TableHead key={`${header.id}-filter`}>
                          {column.getCanFilter() ? (
                            <div className="w-full pt-2">
                              <Input
                                placeholder={`Filter ${
                                  typeof header.column.columnDef.header === 'function'
                                    ? header.column.columnDef
                                        .header(header.getContext())
                                        ?.toString() || ''
                                    : header.column.columnDef.header || ''
                                }`}
                                value={(column.getFilterValue() as string) ?? ''}
                                onChange={(e) => column.setFilterValue(e.target.value)}
                                className="h-10 text-sm"
                                onClick={(e) => e.stopPropagation()}
                              />{' '}
                            </div>
                          ) : (
                            <div className="pt-2" />
                          )}
                        </TableHead>
                      );
                    })}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody className="**:data-[slot=table-cell]:first:w-10">
                {table.getRowModel().rows?.length ? (
                  <SortableContext
                    items={dataIds}
                    strategy={verticalListSortingStrategy}
                  >
                    {table.getRowModel().rows.map((row) => (
                      <DraggableRow key={row.id} row={row} />
                    ))}
                  </SortableContext>
                ) : (
                  <TableRow>
                    <TableCell colSpan={columns.length} className="h-24 text-center">
                      No results.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </DndContext>
        </div>
        <div className="flex items-center justify-between px-4">
          <div className="text-muted-foreground hidden flex-1 text-sm lg:flex">
            {table.getFilteredSelectedRowModel().rows.length} of{' '}
            {table.getFilteredRowModel().rows.length} row(s) selected.
          </div>
          <div className="flex w-full items-center gap-8 lg:w-fit">
            <div className="hidden items-center gap-2 lg:flex">
              <Label htmlFor="rows-per-page" className="text-sm font-medium">
                Rows per page
              </Label>
              <Select
                value={`${table.getState().pagination.pageSize}`}
                onValueChange={(value) => {
                  table.setPageSize(Number(value));
                }}
              >
                <SelectTrigger size="sm" className="w-20" id="rows-per-page">
                  <SelectValue placeholder={table.getState().pagination.pageSize} />
                </SelectTrigger>
                <SelectContent side="top">
                  {[10, 20, 30, 40, 50].map((pageSize) => (
                    <SelectItem key={pageSize} value={`${pageSize}`}>
                      {pageSize}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex w-fit items-center justify-center text-sm font-medium">
              Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount() || 1}
            </div>
            <div className="ml-auto flex items-center gap-2 lg:ml-0">
              <Button
                variant="outline"
                className="hidden h-8 w-8 p-0 lg:flex"
                onClick={() => table.setPageIndex(0)}
                disabled={!table.getCanPreviousPage()}
              >
                <span className="sr-only">Go to first page</span>
                <IconChevronsLeft />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
              >
                <span className="sr-only">Go to previous page</span>
                <IconChevronLeft />
              </Button>
              <Button
                variant="outline"
                className="size-8"
                size="icon"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
              >
                <span className="sr-only">Go to next page</span>
                <IconChevronRight />
              </Button>
              <Button
                variant="outline"
                className="hidden size-8 lg:flex"
                size="icon"
                onClick={() => table.setPageIndex(table.getPageCount() - 1)}
                disabled={!table.getCanNextPage()}
              >
                <span className="sr-only">Go to last page</span>
                <IconChevronsRight />
              </Button>
            </div>
          </div>
        </div>
      </TabsContent>
      <TabsContent value="past-performance" className="flex flex-col px-4 lg:px-6">
        <div className="aspect-video w-full flex-1 border border-dashed"></div>
      </TabsContent>
      <TabsContent value="key-personnel" className="flex flex-col px-4 lg:px-6">
        <div className="aspect-video w-full flex-1 border border-dashed"></div>
      </TabsContent>
      <TabsContent value="focus-documents" className="flex flex-col px-4 lg:px-6">
        <div className="aspect-video w-full flex-1 border border-dashed"></div>
      </TabsContent>
    </Tabs>
  );
}

// --- 4. UPDATED DETAIL VIEWER ---
function TableCellViewer({ item }: { item: z.infer<typeof schema> }) {
  const isMobile = useIsMobile();
  const { date } = useFormat();
  const [open, setOpen] = useState(false);

  return (
    <>
      <HoverCard>
        <HoverCardTrigger asChild>
          <Button
            variant="link"
            className="text-foreground w-fit px-0 text-left hover:underline"
            onClick={() => {
              setOpen(false);
              window.location.href = `/knowledge/entity/view/${item.id}`;
            }}
          >
            {item.title}
          </Button>
        </HoverCardTrigger>

        <HoverCardContent className="p-4 w-[500px] max-w-2xl space-y-3 bg-background">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              @{item.contributor}
            </p>
            <Link
              href={`/users/${item.contributor}`}
              className="flex items-center gap-2"
            >
              <Button variant="default" size="sm">
                View Profile
              </Button>
            </Link>
          </div>

          <Link href={`/knowledge/entity/view/${item.id}`}>
            <Button variant="secondary" className="w-full" size="sm">
              View Submission
            </Button>
          </Link>

          <div className="prose prose-sm dark:prose-invert max-h-60 overflow-y-auto leading-relaxed">
             <p className="text-base font-semibold">{item.name}</p>
             <p className="text-sm italic">{item.occupation}</p>
             <p className="text-sm mt-2">{item.biography || item.description}</p>
          </div>
        </HoverCardContent>
      </HoverCard>

      <Drawer
        open={open}
        onOpenChange={setOpen}
        direction={isMobile ? 'bottom' : 'right'}
      >
        <DrawerContent className="field-scope">
          <DrawerHeader className="gap-1">
            <DrawerTitle>{item.title}</DrawerTitle>
            <DrawerDescription>ID: {item.id}</DrawerDescription>
          </DrawerHeader>
          <div className="flex flex-col gap-4 overflow-y-auto px-4 text-sm">
            {!isMobile && (
              <>
                <div className="border p-4">
                  <h3 className="text-lg font-medium mb-4">Submission Details</h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="font-medium">Contributor</p>
                      <p className="text-muted-foreground">
                        {item.contributor}
                      </p>
                    </div>
                    <div>
                      <p className="font-medium">Status</p>
                      <p className="text-muted-foreground">
                        {item.status.charAt(0).toUpperCase() + item.status.slice(1)}
                      </p>
                    </div>
                    <div>
                      <p className="font-medium">Created At</p>
                      <p className="text-muted-foreground">
                        {date(item.created_at)}
                      </p>
                    </div>
                     <div>
                      <p className="font-medium">Aliases</p>
                      <p className="text-muted-foreground">
                        {item.aliases || 'N/A'}
                      </p>
                    </div>
                  </div>
                </div>
                <Separator />
                <div className="grid gap-2">
                  <div className="flex gap-2 leading-none font-medium">
                    {item.name} <IconTrendingUp className="size-4" />
                  </div>
                  <div className="text-muted-foreground italic">
                    {item.occupation}
                  </div>
                  <div className="text-muted-foreground">
                    {item.biography || item.description || 'No description provided'}
                  </div>
                </div>
                <Separator />
              </>
            )}
            <form className="flex flex-col gap-4">
              <div className="flex flex-col gap-3">
                <Label htmlFor="title">Title</Label>
                <Input id="title" defaultValue={item.title} />
              </div>
              <div className="flex flex-col gap-3">
                <Label htmlFor="biography">Biography</Label>
                <Input id="biography" defaultValue={item.biography || item.description} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-3">
                  <Label htmlFor="status">Status</Label>
                  <Select defaultValue={item.status}>
                    <SelectTrigger id="status" className="w-full">
                      <SelectValue placeholder="Select a status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="approved">Approved</SelectItem>
                      <SelectItem value="rejected">Rejected</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-3">
                  <Label htmlFor="contributor">Contributor</Label>
                  <Input
                    id="contributor"
                    defaultValue={item.contributor}
                    readOnly
                  />
                </div>
              </div>
            </form>
          </div>
          <DrawerFooter>
            <Button variant="outline">
              <a href={`/knowledge/entity/view/${item.id}`}>
                View Detail
              </a>
            </Button>
            <DrawerClose asChild>
              <Button variant="outline">Close</Button>
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  );
}