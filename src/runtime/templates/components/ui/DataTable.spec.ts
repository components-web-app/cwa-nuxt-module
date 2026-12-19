// @vitest-environment happy-dom
import { afterEach, describe, expect, test } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { axe } from '../../../../../test/utils/axe'
import { drawsFocusRing, fadesFocusRingFromText } from '../../../../../test/utils/focus-ring'
import DataTable from './DataTable.vue'
import type { DataTableColumn } from './DataTable.vue'
import Badge from './Badge.vue'

const columns: DataTableColumn[] = [
  { key: 'product', label: 'Product' },
  { key: 'quantity', label: 'Qty', align: 'end' },
  { key: 'total', label: 'Total', align: 'end' },
]

const rows = [
  { product: 'Tea', quantity: 2, total: 1200 },
  { product: 'Cup', quantity: 1, total: null },
]

type CellProps = { row: Record<string, unknown>, column: DataTableColumn, value: unknown }

const cellText = (cell: { get: (selector: string) => { text: () => string } }) => cell.get(':scope > div').text()

describe('CwaUiDataTable', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  test('is a real table named by its caption, with a column header per column', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, label: 'Order lines' } })

    const table = wrapper.get('table')
    expect(table.get('caption').text()).toBe('Order lines')
    const headers = table.findAll('thead th')
    expect(headers.map(th => th.text())).toEqual(['Product', 'Qty', 'Total'])
    expect(headers.every(th => th.attributes('scope') === 'col')).toBe(true)
  })

  test('renders each row\'s values as text in column order', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, label: 'Order lines' } })

    const cells = wrapper.findAll('[data-testid="data-table-row"]').map(row => row.findAll('td').map(td => cellText(td)))
    expect(cells[0]).toEqual(['Tea', '2', '1200'])
    expect(cells[1]![0]).toBe('Cup')
  })

  test('an empty cell shows an em dash read out as "Not set", as CwaUiDetailList does', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, label: 'Order lines' } })

    const cell = wrapper.findAll('[data-testid="data-table-row"]')[1]!.findAll('td')[2]!
    expect(cell.get(':scope > div [aria-hidden="true"]').text()).toBe('—')
    expect(cell.get('.cwa\\:sr-only').text()).toBe('Not set')
  })

  test('an end-aligned column is right-aligned with even figures, header and cells alike; others start-aligned', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, label: 'Order lines' } })

    const [product, quantity] = wrapper.findAll('thead th')
    expect(quantity!.classes()).toEqual(expect.arrayContaining(['cwa:text-end', 'cwa:tabular-nums']))
    expect(product!.classes()).toContain('cwa:text-start')
    expect(product!.classes()).not.toContain('cwa:text-end')
    const [productCell, , totalCell] = wrapper.findAll('[data-testid="data-table-row"]')[0]!.findAll('td')
    expect(totalCell!.classes()).toEqual(expect.arrayContaining(['cwa:text-end', 'cwa:tabular-nums']))
    expect(productCell!.classes()).not.toContain('cwa:text-end')
  })

  test('the cell slot formats a cell from its row, column and value, and returning the value keeps the rest as text', () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, label: 'Order lines' },
      slots: {
        cell: ({ row, column, value }: CellProps) =>
          column.key === 'total' ? `£${((value as number | null) ?? 0) / 100} (${row.product})` : String(value),
      },
    })

    const first = wrapper.findAll('[data-testid="data-table-row"]')[0]!.findAll('td').map(td => cellText(td))
    expect(first).toEqual(['Tea', '2', '£12 (Tea)'])
  })

  test('with no rows it keeps its headers and shows the empty text across every column', () => {
    const wrapper = mount(DataTable, { props: { columns, rows: [], label: 'Payments', empty: 'No payments yet' } })

    expect(wrapper.findAll('thead th')).toHaveLength(3)
    expect(wrapper.findAll('[data-testid="data-table-row"]')).toHaveLength(0)
    const cell = wrapper.get('[data-testid="data-table-empty"] td')
    expect(cell.text()).toBe('No payments yet')
    expect(cell.attributes('colspan')).toBe('3')
  })

  test('the empty text defaults to "None"', () => {
    const wrapper = mount(DataTable, { props: { columns, rows: [], label: 'Payments' } })

    expect(wrapper.get('[data-testid="data-table-empty"]').text()).toBe('None')
  })

  test('scrolls sideways inside its own box, so a wide table never makes the page scroll at 390px, and that box can be scrolled from the keyboard with a visible focus ring', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, label: 'Order lines' } })

    const box = wrapper.get('[data-testid="data-table"]')
    expect(box.classes()).toEqual(expect.arrayContaining(['cwa:overflow-x-auto', 'cwa:min-w-0', 'cwa:max-w-full']))
    expect(box.attributes('tabindex')).toBe('0')
    expect(box.attributes('role')).toBe('group')
    expect(box.attributes('aria-labelledby')).toBe(wrapper.get('caption').attributes('id'))
    expect(drawsFocusRing(box.classes())).toBe(true)
    expect(fadesFocusRingFromText(box.classes())).toBe(false)
  })

  test('a row can hold another table through the cell slot, such as a bundle line\'s allocations, each with its own name and headers', () => {
    const lines = [{ product: 'Bundle', quantity: 1, total: 3000, allocations: [{ item: 'Tea', share: 2000 }, { item: 'Cup', share: 1000 }] }]
    const wrapper = mount(DataTable, {
      props: { columns: [...columns, { key: 'allocations', label: 'Allocations' }], rows: lines, label: 'Order lines' },
      slots: {
        cell: ({ column, value }: CellProps) => column.key === 'allocations'
          ? h(DataTable, { columns: [{ key: 'item', label: 'Item' }, { key: 'share', label: 'Share', align: 'end' }], rows: value as Record<string, unknown>[], label: 'Allocations' })
          : String(value),
      },
    })

    const tables = wrapper.findAll('table')
    expect(tables).toHaveLength(2)
    const inner = tables[1]!
    expect(inner.get('caption').text()).toBe('Allocations')
    expect(inner.findAll('th').map(th => th.text())).toEqual(['Item', 'Share'])
    expect(inner.findAll('[data-testid="data-table-row"]').map(row => row.findAll('td').map(td => cellText(td)))).toEqual([['Tea', '2000'], ['Cup', '1000']])
    expect(tables[0]!.findAll(':scope > tbody > [data-testid="data-table-row"]')).toHaveLength(1)
    const captionIds = wrapper.findAll('caption').map(caption => caption.attributes('id'))
    expect(new Set(captionIds).size).toBe(2)
  })

  test('a nowrap column, such as a code or a date, stays on one line; others wrap', () => {
    const wrapper = mount(DataTable, { props: { columns: [{ key: 'sku', label: 'SKU', nowrap: true }, { key: 'name', label: 'Name' }], rows: [{ sku: 'abc1-epub', name: 'Ebook' }], label: 'Formats' } })

    const [sku, name] = wrapper.findAll('[data-testid="data-table-row"] td')
    expect(sku!.classes()).toContain('cwa:whitespace-nowrap')
    expect(name!.classes()).not.toContain('cwa:whitespace-nowrap')
  })

  test('in a narrow box each row stacks its cells beside their column\'s label, and stays a table to a screen reader', () => {
    const wrapper = mount(DataTable, { props: { columns, rows, label: 'Order lines' } })

    expect(wrapper.get('[data-testid="data-table"]').classes()).toContain('cwa:@container')
    const cell = wrapper.get('[data-testid="data-table-row"] td')
    expect(cell.classes()).toContain('cwa:@max-[30rem]:flex')
    expect(cell.get('[data-testid="data-table-label"]').text()).toBe('Product')
    expect(cell.get('[data-testid="data-table-label"]').attributes('aria-hidden')).toBe('true')
    expect(wrapper.get('thead').classes()).toContain('cwa:@max-[30rem]:sr-only')
    expect(['table', 'thead', 'tbody', 'tbody tr', 'th', 'td'].map(tag => wrapper.get(tag).attributes('role'))).toEqual(['table', 'rowgroup', 'rowgroup', 'row', 'columnheader', 'cell'])
  })

  describe('where a row\'s cells sit', () => {
    const withRowHeader = [{ ...columns[0]!, rowHeader: true }, ...columns.slice(1)]
    const cells = (alignTop?: boolean) => mount(DataTable, { props: { columns: withRowHeader, rows, summary: [{ product: 'Total', total: 1200 }], label: 'Order lines', alignTop } })
      .findAll('tbody th, tbody td, tfoot th, tfoot td').map(cell => cell.classes())

    test('every cell is centred in its row, so text lines up with a button beside it, and beside its label once stacked', () => {
      expect(cells()).toHaveLength(9)
      for (const classes of cells()) {
        expect(classes).toEqual(expect.arrayContaining(['cwa:align-middle', 'cwa:@max-[30rem]:items-center']))
        expect(classes).not.toContain('cwa:align-top')
      }
    })

    test('with align-top every cell starts at the top of its row instead, for a table whose text wraps', () => {
      expect(cells(true)).toHaveLength(9)
      for (const classes of cells(true)) {
        expect(classes).toEqual(expect.arrayContaining(['cwa:align-top', 'cwa:@max-[30rem]:items-start']))
        expect(classes).not.toContain('cwa:align-middle')
      }
    })
  })

  test('a table in another\'s cell stacks with the outer one, never by the width of its cell', () => {
    const wrapper = mount(DataTable, {
      props: { columns: [{ key: 'allocations', label: 'Allocations' }], rows: [{ allocations: [{ item: 'Tea' }] }], label: 'Order lines' },
      slots: { cell: ({ value }: CellProps) => h(DataTable, { columns: [{ key: 'item', label: 'Item' }], rows: value as Record<string, unknown>[], label: 'Allocations' }) },
    })

    expect(wrapper.findAll('[data-testid="data-table"]').map(box => box.classes('cwa:@container'))).toEqual([true, false])
  })

  test('the note slot adds a line across the whole row, only under a row it returns something for', () => {
    const wrapper = mount(DataTable, {
      props: { columns, rows, label: 'Order lines' },
      slots: { note: ({ row }: { row: Record<string, unknown> }) => row.product === 'Cup' ? 'Sent back on 3 May' : undefined },
    })

    const shown = wrapper.findAll('tbody tr').map(row => row.attributes('data-testid'))
    expect(shown).toEqual(['data-table-row', 'data-table-row', 'data-table-note'])
    const note = wrapper.get('[data-testid="data-table-note"] td')
    expect(note.text()).toBe('Sent back on 3 May')
    expect(note.attributes('colspan')).toBe('3')
  })

  describe('a sales table: months as rows, two figures per format, and a total', () => {
    const salesColumns: DataTableColumn[] = [
      { key: 'month', label: 'Month', rowHeader: true },
      { key: 'pdfSales', label: 'Number of sales', group: 'PDF', align: 'end' },
      { key: 'pdfTurnover', label: 'Turnover', group: 'PDF', align: 'end' },
      { key: 'epubSales', label: 'Number of sales', group: 'EPUB', align: 'end' },
      { key: 'epubTurnover', label: 'Turnover', group: 'EPUB', align: 'end' },
      { key: 'notes', label: 'Notes' },
    ]
    const months = [
      { month: 'January', pdfSales: 12, pdfTurnover: 120, epubSales: 3, epubTurnover: 21, notes: 'Launch' },
      { month: 'February', pdfSales: 8, pdfTurnover: 80, epubSales: 5, epubTurnover: 35, notes: null },
    ]
    const total = [{ month: 'Total', pdfSales: 20, pdfTurnover: 200, epubSales: 8, epubTurnover: 56, notes: null }]
    const mountSales = (props: Record<string, unknown> = {}, options: Record<string, unknown> = {}) =>
      mount(DataTable, { props: { columns: salesColumns, rows: months, label: 'Sales by format', summary: total, ...props }, ...options })

    test('grouped columns share one header above them, in an extra header row, and every other column spans both rows', () => {
      const wrapper = mountSales()

      const headerRows = wrapper.findAll('thead tr')
      expect(headerRows).toHaveLength(2)
      expect(headerRows.every(row => row.attributes('role') === 'row')).toBe(true)
      const top = headerRows[0]!.findAll('th').map(th => ({ text: th.text(), scope: th.attributes('scope'), colspan: th.attributes('colspan'), rowspan: th.attributes('rowspan'), role: th.attributes('role') }))
      expect(top).toEqual([
        { text: 'Month', scope: 'col', colspan: undefined, rowspan: '2', role: 'columnheader' },
        { text: 'PDF', scope: 'colgroup', colspan: '2', rowspan: undefined, role: 'columnheader' },
        { text: 'EPUB', scope: 'colgroup', colspan: '2', rowspan: undefined, role: 'columnheader' },
        { text: 'Notes', scope: 'col', colspan: undefined, rowspan: '2', role: 'columnheader' },
      ])
      const bottom = headerRows[1]!.findAll('th').map(th => [th.text(), th.attributes('scope'), th.attributes('role')])
      expect(bottom).toEqual([
        ['Number of sales', 'col', 'columnheader'],
        ['Turnover', 'col', 'columnheader'],
        ['Number of sales', 'col', 'columnheader'],
        ['Turnover', 'col', 'columnheader'],
      ])
    })

    test('each group\'s header is underlined inside its padding, so two groups side by side have separate rules', () => {
      const wrapper = mountSales()

      const group = wrapper.findAll('thead tr')[0]!.findAll('th')[1]!
      expect(group.classes()).toContain('cwa:px-4')
      expect(group.classes()).not.toContain('cwa:border-b')
      expect(group.get('[data-testid="data-table-group-rule"]').classes()).toEqual(expect.arrayContaining(['cwa:block', 'cwa:border-b', 'cwa:border-fg-muted']))
    })

    test('each group is a column group, so its header applies to the columns under it', () => {
      const wrapper = mountSales()

      const groups = wrapper.findAll('table > colgroup').map(colgroup => colgroup.attributes('span') ?? '1')
      expect(groups).toEqual(['1', '2', '2', '1'])
      expect(wrapper.get('table').element.children[0]!.tagName).toBe('CAPTION')
      expect(wrapper.find('table > colgroup ~ caption').exists()).toBe(false)
    })

    test('columns with the same group that are not side by side get a header each', () => {
      const wrapper = mount(DataTable, {
        props: {
          columns: [{ key: 'a', label: 'Sales', group: 'PDF' }, { key: 'b', label: 'Sales', group: 'EPUB' }, { key: 'c', label: 'Turnover', group: 'PDF' }],
          rows: [{ a: 1, b: 2, c: 3 }],
          label: 'Formats',
        },
      })

      expect(wrapper.findAll('thead tr')[0]!.findAll('th').map(th => [th.text(), th.attributes('colspan')])).toEqual([['PDF', '1'], ['EPUB', '1'], ['PDF', '1']])
    })

    test('stacked, each value is labelled with its group and its column, joined by a middle dot', () => {
      const wrapper = mountSales()

      const labels = wrapper.get('[data-testid="data-table-row"]').findAll('[data-testid="data-table-label"]').map(label => label.text())
      expect(labels).toEqual(['Month', 'PDF · Number of sales', 'PDF · Turnover', 'EPUB · Number of sales', 'EPUB · Turnover', 'Notes'])
    })

    test('a row header column names each row: its cells are row headers, in body and summary rows, and the rest stay cells', () => {
      const wrapper = mountSales()

      for (const row of [...wrapper.findAll('[data-testid="data-table-row"]'), wrapper.get('[data-testid="data-table-summary"]')]) {
        const first = row.element.children[0]!
        expect(first.tagName).toBe('TH')
        expect(first.getAttribute('scope')).toBe('row')
        expect(first.getAttribute('role')).toBe('rowheader')
        expect([...row.element.children].slice(1).map(cell => [cell.tagName, cell.getAttribute('role')])).toEqual(Array(5).fill(['TD', 'cell']))
      }
      expect(cellText(wrapper.get('[data-testid="data-table-row"] th'))).toBe('January')
    })

    test('a row header reads like the other cells, never in the browser\'s bold, and stacks beside its label as they do', () => {
      const wrapper = mountSales()

      const header = wrapper.get('[data-testid="data-table-row"] th')
      const cell = wrapper.get('[data-testid="data-table-row"] td')
      expect(header.classes()).toContain('cwa:font-normal')
      expect(header.classes()).toEqual(expect.arrayContaining(cell.classes().filter(name => name.includes('@max-[30rem]'))))
      expect(header.get('[data-testid="data-table-label"]').text()).toBe('Month')
    })

    test('the summary rows come last, in a footer set apart by a heavier rule and weight, through the same columns and cell slot', () => {
      const wrapper = mountSales({}, {
        slots: { cell: ({ column, value }: CellProps) => column.key.endsWith('Turnover') ? `£${value as number}` : String(value ?? '') },
      })

      const table = wrapper.get('table')
      expect(table.element.lastElementChild!.tagName).toBe('TFOOT')
      const foot = wrapper.get('tfoot')
      expect(foot.attributes('role')).toBe('rowgroup')
      expect(foot.classes()).toEqual(expect.arrayContaining(['cwa:border-t-2', 'cwa:border-line-strong', 'cwa:font-semibold']))
      const summary = foot.findAll('tr')
      expect(summary).toHaveLength(1)
      expect(summary[0]!.attributes('role')).toBe('row')
      expect(summary[0]!.attributes('data-testid')).toBe('data-table-summary')
      expect([...summary[0]!.element.children].map(cell => cell.querySelector(':scope > div')!.textContent!.trim())).toEqual(['Total', '20', '£200', '8', '£56', ''])
      expect(wrapper.findAll('tbody [data-testid="data-table-row"]')).toHaveLength(2)
    })

    test('the summary row header has the footer\'s weight, never the browser\'s bold', () => {
      const wrapper = mountSales()

      expect(wrapper.get('tfoot th').classes()).toContain('cwa:font-semibold')
      expect(wrapper.get('tfoot th').classes()).not.toContain('cwa:font-normal')
      expect(wrapper.get('tbody th').classes()).toContain('cwa:font-normal')
    })

    test('more than one summary row, such as a subtotal and a total, each a footer row in order', () => {
      const wrapper = mountSales({ summary: [{ month: 'Subtotal', pdfSales: 20 }, { month: 'Total', pdfSales: 28 }] })

      expect(wrapper.findAll('tfoot [data-testid="data-table-summary"]').map(row => cellText(row.get('th')))).toEqual(['Subtotal', 'Total'])
    })

    test('stacked, the footer stays last and set apart, each summary value beside its label, and keeps its roles', () => {
      const wrapper = mountSales()

      const foot = wrapper.get('tfoot')
      expect(foot.classes()).toEqual(expect.arrayContaining(['cwa:@max-[30rem]:block', 'cwa:border-t-2']))
      const row = foot.get('tr')
      expect(row.classes()).toContain('cwa:@max-[30rem]:block')
      const cell = row.get('td')
      expect(cell.classes()).toContain('cwa:@max-[30rem]:flex')
      expect(cell.get('[data-testid="data-table-label"]').text()).toBe('PDF · Number of sales')
      expect(['tfoot', 'tfoot tr', 'tfoot th', 'tfoot td'].map(tag => wrapper.get(tag).attributes('role'))).toEqual(['rowgroup', 'row', 'rowheader', 'cell'])
    })

    test('with no rows the empty text still spans every column under grouped headers', () => {
      const wrapper = mountSales({ rows: [], summary: undefined })

      expect(wrapper.get('[data-testid="data-table-empty"] td').attributes('colspan')).toBe('6')
    })

    test('a table without groups, row headers or a summary keeps one header row, no column groups and no footer', () => {
      const wrapper = mount(DataTable, { props: { columns, rows, label: 'Order lines' } })

      expect(wrapper.findAll('thead tr')).toHaveLength(1)
      expect(wrapper.findAll('thead th').every(th => th.attributes('rowspan') === undefined && th.attributes('colspan') === undefined)).toBe(true)
      expect(wrapper.find('colgroup').exists()).toBe(false)
      expect(wrapper.find('tfoot').exists()).toBe(false)
      expect(wrapper.findAll('tbody th')).toHaveLength(0)
    })

    test('nested in another table\'s cell, it still stacks with the outer one', () => {
      const wrapper = mount(DataTable, {
        props: { columns: [{ key: 'book', label: 'Book', rowHeader: true }, { key: 'salesByMonth', label: 'Sales' }], rows: [{ book: 'A Book', salesByMonth: months }], label: 'Books', summary: [{ book: 'All books', salesByMonth: [] }] },
        slots: {
          cell: ({ column, value }: CellProps) => column.key === 'salesByMonth'
            ? h(DataTable, { columns: salesColumns, rows: value as Record<string, unknown>[], label: 'Sales', summary: total })
            : String(value),
        },
      })

      expect(wrapper.findAll('[data-testid="data-table"]').map(box => box.classes('cwa:@container'))).toEqual([true, false, false])
    })

    describe('has no axe violations', () => {
      test('with groups, row headers and a summary', async () => {
        const wrapper = mountSales({}, { attachTo: document.body })
        expect(await axe(wrapper.element)).toHaveNoViolations()
      })

      test('with no rows under grouped headers', async () => {
        const wrapper = mountSales({ rows: [], summary: undefined }, { attachTo: document.body })
        expect(await axe(wrapper.element)).toHaveNoViolations()
      })
    })
  })

  describe('has no axe violations', () => {
    test.each([
      ['with rows', rows],
      ['with no rows', []],
    ])('%s', async (_, tableRows) => {
      const wrapper = mount(DataTable, { props: { columns, rows: tableRows, label: 'Order lines' }, attachTo: document.body })
      expect(await axe(wrapper.element)).toHaveNoViolations()
    })

    test('with a badge and a nested table in its cells', async () => {
      const wrapper = mount(DataTable, {
        props: { columns: [{ key: 'status', label: 'Status' }, { key: 'allocations', label: 'Allocations' }], rows: [{ status: 'paid', allocations: [{ item: 'Tea' }] }], label: 'Order lines' },
        slots: {
          cell: ({ column, value }: CellProps) => column.key === 'status'
            ? h(Badge, { tone: 'success' }, () => String(value))
            : h(DataTable, { columns: [{ key: 'item', label: 'Item' }], rows: value as Record<string, unknown>[], label: 'Allocations' }),
        },
        attachTo: document.body,
      })
      expect(await axe(wrapper.element)).toHaveNoViolations()
    })
  })
})
