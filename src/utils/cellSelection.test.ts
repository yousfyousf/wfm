import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allCells,
  applyCellClick,
  cellsToSelection,
  columnCells,
  fillStringGridCells,
  parseClipboardGrid,
  pasteAssignments,
  rectangleCells,
  rowCells,
  selectionToTsv,
} from './cellSelection';

test('applyCellClick: single, ctrl-toggle and shift-range', () => {
  let state = applyCellClick(new Set(), null, { row: 1, col: 1 }, 'single');
  assert.deepEqual([...state.selection], ['1:1']);

  state = applyCellClick(state.selection, state.anchor, { row: 1, col: 3 }, 'toggle');
  assert.deepEqual(new Set(state.selection), new Set(['1:1', '1:3']));

  state = applyCellClick(state.selection, state.anchor, { row: 1, col: 3 }, 'toggle');
  assert.deepEqual([...state.selection], ['1:1']);

  state = applyCellClick(state.selection, { row: 0, col: 0 }, { row: 1, col: 2 }, 'range');
  assert.equal(state.selection.size, 6);
  assert.ok(state.selection.has('0:2') && state.selection.has('1:0'));
});

test('row/column/all selection helpers', () => {
  assert.equal(rowCells(2, 4).length, 4);
  assert.deepEqual(columnCells(1, 3), [
    { row: 0, col: 1 },
    { row: 1, col: 1 },
    { row: 2, col: 1 },
  ]);
  assert.equal(allCells(3, 5).length, 15);
  assert.equal(rectangleCells({ row: 2, col: 3 }, { row: 0, col: 1 }).length, 9);
});

test('selectionToTsv preserves grid shape with blanks for unselected cells', () => {
  const grid = [
    ['أ', 'ب', 'ج'],
    ['د', 'هـ', 'و'],
  ];
  const tsv = selectionToTsv(cellsToSelection([{ row: 0, col: 0 }, { row: 1, col: 2 }]), (r, c) => grid[r][c]);
  assert.equal(tsv, 'أ\t\n\tو');
  assert.equal(selectionToTsv(new Set(), () => 'x'), '');
});

test('parseClipboardGrid + pasteAssignments: grid paste clipped, single value fills selection', () => {
  assert.deepEqual(parseClipboardGrid('أ\tب\r\nج\tد\n'), [['أ', 'ب'], ['ج', 'د']]);
  const rowKeys = ['r1', 'r2'];
  const colKeys = ['c1', 'c2'];
  const gridPaste = pasteAssignments({
    text: 'أ\tب\tزائد\nج\tد',
    anchor: { row: 0, col: 0 },
    rowKeys,
    colKeys,
  });
  assert.equal(gridPaste.length, 4); // العمود الزائد مقصوص
  assert.deepEqual(gridPaste[0], { rowKey: 'r1', colKey: 'c1', value: 'أ' });

  const fill = pasteAssignments({
    text: 'قيمة',
    anchor: { row: 0, col: 0 },
    rowKeys,
    colKeys,
    selection: cellsToSelection([{ row: 0, col: 1 }, { row: 1, col: 1 }]),
  });
  assert.deepEqual(fill, [
    { rowKey: 'r1', colKey: 'c2', value: 'قيمة' },
    { rowKey: 'r2', colKey: 'c2', value: 'قيمة' },
  ]);
});

test('fillStringGridCells fills and clears without mutating the original', () => {
  const values = { r1: { c1: 'أ', c2: 'ب' }, r2: { c1: 'ج' } };
  const filled = fillStringGridCells(values, [{ rowKey: 'r1', colKey: 'c1' }, { rowKey: 'r2', colKey: 'c1' }], 'س');
  assert.equal(filled.changed, 2);
  assert.equal(filled.values.r1.c1, 'س');
  assert.equal(values.r1.c1, 'أ');

  const cleared = fillStringGridCells(filled.values, [{ rowKey: 'r1', colKey: 'c1' }], '');
  assert.equal(cleared.changed, 1);
  assert.equal(cleared.values.r1.c1, '');
  assert.equal(cleared.values.r1.c2, 'ب');
});
