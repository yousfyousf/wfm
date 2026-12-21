import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNominatimPlace, placeProposalFor, applyPlaceProposals, needsMapPlaceNames, reverseGeocodePlace } from './reverseGeocode';
import type { CustomerRecord } from './customerInfoTemplate';

const rec = (patch: Partial<CustomerRecord> = {}): CustomerRecord => ({
  key: '1', accountId: '1', customerName: 'عميل', street: '', branch: 'الغزالة', district: 'الغزالة',
  customerClass: '', premiseType: '', meterId: '12345678', meterStatus: 'ON', lastMeterRead: '',
  lastMeterReadDate: '', dailyAverage: null, noOfWaterSa: null, waterSaStatus: '', waterSaClass: '',
  noOfSewerSa: null, sewerSaStatus: '', sewerSaClass: '', smartMeter: '', currentBalance: null,
  dueAmount: null, lastMeterChangeDate: '', activeHighBillComplaint: '', paymentArrangement: '',
  raw: {}, photos: {}, coords: { lat: 26.72, lng: 41.39, source: 'file' }, ...patch,
});

test('parseNominatimPlace: district/street/area in Arabic naming', () => {
  const place = parseNominatimPlace({
    display_name: 'شارع الملك فهد، المخطط، الغزالة',
    address: { road: 'شارع الملك فهد', suburb: 'المخطط', town: 'الغزالة', state: 'منطقة حائل' },
  });
  assert.deepEqual(place, { district: 'المخطط', street: 'شارع الملك فهد', area: 'الغزالة', display: 'شارع الملك فهد، المخطط، الغزالة' });
  // No named district -> town name fills district (الغزالة).
  assert.equal(parseNominatimPlace({ address: { village: 'الغزالة' } })?.district, 'الغزالة');
  assert.equal(parseNominatimPlace({ address: {} }), null);
  assert.equal(parseNominatimPlace(null), null);
});

test('proposal never overwrites manual district/street; apply only approved + protected', () => {
  const place = { district: 'المخطط', street: 'شارع الملك فهد', area: 'الغزالة', display: '' };
  const manual = rec({ district: 'حيي اليدوي', districtManual: true, street: 'شارعي', streetManual: true });
  assert.equal(placeProposalFor(manual, place), null);
  const normal = rec();
  const proposal = placeProposalFor(normal, place)!;
  assert.equal(proposal.proposedDistrict, 'المخطط');
  assert.equal(proposal.proposedStreet, 'شارع الملك فهد');
  const notApproved = applyPlaceProposals([normal], [proposal], new Set());
  assert.equal(notApproved.changed, 0);
  const applied = applyPlaceProposals([normal], [proposal], new Set(['1']));
  assert.equal(applied.changed, 1);
  assert.equal(applied.records[0].district, 'المخطط');
  assert.equal(applied.records[0].street, 'شارع الملك فهد');
  assert.equal(applied.records[0].districtManual, true);
  assert.equal(applied.records[0].streetManual, true);
});

test('map fill only needs geocoding for records with an empty district or street', () => {
  assert.equal(needsMapPlaceNames(rec()), true);
  assert.equal(needsMapPlaceNames(rec({ district: 'حي النخيل', street: 'شارع الملك فهد' })), false);
  assert.equal(needsMapPlaceNames(rec({ district: 'حي النخيل', street: '   ' })), true);
});

test('fill-only proposals preserve existing fields and later manual edits', () => {
  const place = { district: 'حي آخر', street: 'شارع الخريطة', area: 'الغزالة', display: '' };
  const original = rec({ district: 'حي موجود', street: '' });
  const proposal = placeProposalFor(original, place, true)!;
  assert.equal(proposal.proposedDistrict, 'حي موجود');
  assert.equal(proposal.proposedStreet, 'شارع الخريطة');
  const filled = applyPlaceProposals([original], [proposal], new Set(['1']));
  assert.equal(filled.records[0].district, 'حي موجود');
  assert.equal(filled.records[0].street, 'شارع الخريطة');
  const changed = rec({ district: 'حي موجود', street: 'تعديل جديد', streetManual: true });
  const preserved = applyPlaceProposals([changed], [proposal], new Set(['1']));
  assert.equal(preserved.changed, 0);
  assert.equal(preserved.records[0].street, 'تعديل جديد');
  const noMapStreet = placeProposalFor(rec({ district: '', street: 'شارع موجود' }), { ...place, street: '' });
  assert.equal(noMapStreet?.proposedStreet, 'شارع موجود');
});

test('reverseGeocodePlace caches by rounded coords and asks Arabic', async () => {
  let calls = 0;
  const fetcher = async (url: string) => {
    calls += 1;
    assert.match(url, /accept-language=ar/);
    assert.match(url, /nominatim\.openstreetmap\.org\/reverse/);
    return { address: { suburb: 'المخطط', town: 'الغزالة' } };
  };
  const a = await reverseGeocodePlace(26.72001, 41.39001, fetcher, async () => {});
  const b = await reverseGeocodePlace(26.72004, 41.39004, fetcher, async () => {});
  assert.equal(a?.district, 'المخطط');
  assert.equal(b?.district, 'المخطط');
  assert.equal(calls, 1);
});
