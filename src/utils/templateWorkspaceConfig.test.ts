import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAIN_WORKSPACE_TEMPLATE_ID,
  createSchemaFromTemplate,
  getCycleTemplateTargetId,
  mergeTemplateWorkspaceSchemaMaps,
  mutateSchemaAddCustomColumn,
  mutateSchemaChangeCustomColumnType,
  mutateSchemaDeleteAnyColumn,
  mutateSchemaRenameColumn,
  mutateSchemaRestoreAllColumns,
  mutateSchemaRestoreHiddenColumn,
  resolveTargetSchema,
  type TemplateWorkspaceSchema,
} from './templateWorkspaceConfig';
import { BASE_EXCEL_SPEC_COLUMNS, resolveAllColumns } from './reportLogic';
import { DEFAULT_EXCEL_STYLE_CONFIG } from './excelStyleConfig';
import { DOMAIN_PRESETS } from './programProfile';

function makeMainSchema(): TemplateWorkspaceSchema {
  return {
    templateId: MAIN_WORKSPACE_TEMPLATE_ID,
    customColumns: [],
    columnOrder: [...BASE_EXCEL_SPEC_COLUMNS],
    columnTitles: {},
    hiddenColumns: [],
    excelStyle: { ...DEFAULT_EXCEL_STYLE_CONFIG },
  };
}

test('schema recovery keeps the newest local or IndexedDB template revision', () => {
  const localSchema = {
    ...makeMainSchema(),
    revision: 2,
    updatedAt: '2026-12-20T10:00:00.000Z',
    columnTitles: { الموقع: 'تعديل أحدث' },
  };
  const idbSchema = {
    ...makeMainSchema(),
    revision: 1,
    updatedAt: '2026-12-19T10:00:00.000Z',
    columnTitles: { الموقع: 'تعديل أقدم' },
  };
  const recovered = mergeTemplateWorkspaceSchemaMaps(
    { [MAIN_WORKSPACE_TEMPLATE_ID]: idbSchema },
    { [MAIN_WORKSPACE_TEMPLATE_ID]: localSchema },
  );
  assert.deepEqual(recovered[MAIN_WORKSPACE_TEMPLATE_ID].columnTitles, { الموقع: 'تعديل أحدث' });

  const newerIdbSchema = { ...idbSchema, revision: 3, updatedAt: '2026-12-21T10:00:00.000Z' };
  const recoveredFromIdb = mergeTemplateWorkspaceSchemaMaps(
    { [MAIN_WORKSPACE_TEMPLATE_ID]: idbSchema },
    { [MAIN_WORKSPACE_TEMPLATE_ID]: newerIdbSchema },
  );
  assert.deepEqual(recoveredFromIdb[MAIN_WORKSPACE_TEMPLATE_ID].columnTitles, { الموقع: 'تعديل أقدم' });
});

test('createSchemaFromTemplate initializes isolated template schema matching Reports Board columns with template labels only', () => {
  const pumpingPreset = DOMAIN_PRESETS.find((p) => p.id === 'pumping')!;
  const schema = createSchemaFromTemplate('tpl_pumping', {
    id: 'tpl_pumping',
    name: pumpingPreset.programNameAr,
    programName: pumpingPreset.programNameAr,
    columnTitles: pumpingPreset.columnTitlesAr,
    customColumns: [
      { id: 'c_pump_hours', name: 'ساعات التشغيل', type: 'number' },
    ],
  });

  const cols = resolveAllColumns(
    schema.columnOrder,
    schema.columnTitles,
    schema.customColumns,
    schema.hiddenColumns
  );

  // Keeps all standard Reports Board columns + template custom column
  assert.equal(cols.length, BASE_EXCEL_SPEC_COLUMNS.length + 1);
  assert.equal(cols.find((c) => c.key === 'المقاول')?.title, 'المحطة / فريق التشغيل');
  assert.equal(cols.find((c) => c.key === 'نوع البلاغ')?.title, 'نوع الضخ / المصدر');
  assert.equal(cols.find((c) => c.key === 'مشكلة البلاغ')?.title, 'كمية الضخ الإجمالية (م³)');
  assert.equal(cols.find((c) => c.key === 'c_pump_hours')?.customType, 'number');
});

test('Mutating columns on an added template inside Excel Spec never alters main workspace or sibling templates', () => {
  const mainSchema = makeMainSchema();
  const pumpingPreset = DOMAIN_PRESETS.find((p) => p.id === 'pumping')!;
  const levelsPreset = DOMAIN_PRESETS.find((p) => p.id === 'levels')!;

  const schemasMap: Record<string, TemplateWorkspaceSchema> = {
    tpl_pumping: createSchemaFromTemplate('tpl_pumping', {
      id: 'tpl_pumping',
      name: pumpingPreset.programNameAr,
      columnTitles: pumpingPreset.columnTitlesAr,
    }),
    tpl_levels: createSchemaFromTemplate('tpl_levels', {
      id: 'tpl_levels',
      name: levelsPreset.programNameAr,
      columnTitles: levelsPreset.columnTitlesAr,
    }),
  };

  // Flip to pumping template and customize it freely
  let pumping = resolveTargetSchema('tpl_pumping', mainSchema, schemasMap);
  const renameRes = mutateSchemaRenameColumn(pumping, 'الموقع', 'موقع البئر رقم 1');
  assert.equal(renameRes.error, undefined);
  pumping = renameRes.schema;

  const addRes = mutateSchemaAddCustomColumn(pumping, 'تصرف المضخة', 'number');
  assert.equal(addRes.error, undefined);
  assert.ok(addRes.addedColumn);
  pumping = mutateSchemaChangeCustomColumnType(addRes.schema, addRes.addedColumn.id, 'text');
  pumping = mutateSchemaDeleteAnyColumn(pumping, 'وقت الاستلام بالواتساب', false);

  schemasMap.tpl_pumping = pumping;

  // Verify pumping schema updated
  assert.equal(schemasMap.tpl_pumping.columnTitles['الموقع'], 'موقع البئر رقم 1');
  assert.equal(schemasMap.tpl_pumping.customColumns.length, 1);
  assert.equal(schemasMap.tpl_pumping.customColumns[0].type, 'text');
  assert.deepEqual(schemasMap.tpl_pumping.hiddenColumns, ['وقت الاستلام بالواتساب']);

  // Restore hidden column on pumping template
  schemasMap.tpl_pumping = mutateSchemaRestoreHiddenColumn(
    schemasMap.tpl_pumping,
    'وقت الاستلام بالواتساب'
  );
  assert.equal(schemasMap.tpl_pumping.hiddenColumns.length, 0);

  schemasMap.tpl_pumping = mutateSchemaDeleteAnyColumn(pumping, 'صورة بعد', false);
  schemasMap.tpl_pumping = mutateSchemaRestoreAllColumns(schemasMap.tpl_pumping);
  assert.equal(schemasMap.tpl_pumping.hiddenColumns.length, 0);

  // Verify main workspace («لوحة البلاغات») and sibling levels template are completely untouched
  assert.deepEqual(mainSchema.columnTitles, {});
  assert.equal(mainSchema.customColumns.length, 0);
  assert.equal(mainSchema.hiddenColumns.length, 0);
  assert.equal(schemasMap.tpl_levels.columnTitles['الموقع'], levelsPreset.columnTitlesAr['الموقع']);
  assert.equal(schemasMap.tpl_levels.customColumns.length, 0);
});

test('getCycleTemplateTargetId flips cleanly forward and backward across main workspace and added templates', () => {
  const targets = [
    { id: 'workspace' },
    { id: 'tpl_pumping' },
    { id: 'tpl_levels' },
  ];

  assert.equal(getCycleTemplateTargetId(targets, 'workspace', 'next'), 'tpl_pumping');
  assert.equal(getCycleTemplateTargetId(targets, 'tpl_pumping', 'next'), 'tpl_levels');
  assert.equal(getCycleTemplateTargetId(targets, 'tpl_levels', 'next'), 'workspace');
  assert.equal(getCycleTemplateTargetId(targets, 'workspace', 'prev'), 'tpl_levels');
  assert.equal(getCycleTemplateTargetId(targets, 'tpl_levels', 'prev'), 'tpl_pumping');
});
