import {calendarDate} from '../src/journey-date.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {archive,createRecord,readArchive} from '../src/model.js';
import {normalizeCodeData} from '../src/barcode-data.js';
import {refreshTicketFieldLocks} from '../src/barcode-fields.js';
import {applyLookupValues, markManualFields} from '../src/lookup-values.js';
import {BOARDING_SHARED_FIELDS} from '../src/boarding-code-state.js';
import {ticketCodeEditor,bindTicketCodeEditor} from '../src/code-editor.js';
import {boardingGeneratorMarkup} from '../src/boarding-code-generator.js';
import {flightLookupMarkup,bindFlightLookup} from '../src/flight-lookup.js';
import {taggedBoardingPayload} from './helpers/tagged-boarding-code.js';
import {prepareCloud} from './helpers/cloud.js';
import {browser, until} from './helpers/d1-app.js';

const settle=()=>new Promise(resolve=>setTimeout(resolve,0));
function code(flightNumber='1234') {
  const text=taggedBoardingPayload({flightNumber}),bytes=new TextEncoder().encode(text);bytes[22]=32;
  return normalizeCodeData({version:1,format:'PDF417',rawBytes:Buffer.from(bytes).toString('base64'),symbologyIdentifier:']L2',gs1:false,eci:[],parameters:{symbolVersion:'',errorCorrectionLevel:'',mask:null}});
}
function editor(lookup, reviewBoarding) {
  const draft=createRecord({type:'flight',template:'air-boarding-pass'}),fields=[...BOARDING_SHARED_FIELDS,'departureTime','arrivalDayOffset','arrivalTime','boardingDayOffset','aircraft','departureTerminal'];
  const dom=new JSDOM('<form>'+fields.map(key=>`<input name="${key}" value="${draft[key]}">`).join('')+ticketCodeEditor(draft)+boardingGeneratorMarkup(draft)+flightLookupMarkup()+'</form>'),form=dom.window.document.querySelector('form');
  let scanned=code(),applies=0;
  const stopCode=bindTicketCodeEditor(form,draft,()=>{},{loadRebuilder:async()=>async()=>({codes:[{data:scanned,format:'PDF417'}],issues:[]})});
  const stopLookup=bindFlightLookup(form,{getRecord:()=>draft,getKey:()=> 'fictional-key',canQuery:()=>true,desktop:()=>true,lookup,reviewBoarding,
    apply(changes,source) {
      applies++;
      for (const [key, value] of Object.entries(applyLookupValues(draft,changes,true,source))) {
        if (form.elements[key]) form.elements[key].value=value;
      }
      refreshTicketFieldLocks(form,draft);
    }});
  const photo=form.querySelector('#code-photo');Object.defineProperty(photo,'files',{value:[new Blob(['synthetic QR'])]});
  return {dom,form,draft,get applies(){return applies;},async scan(number='1234'){scanned=code(number);photo.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await settle();},date(value){draft.departureDate=value;form.elements.departureDate.value=value;form.elements.departureDate.dispatchEvent(new dom.window.Event('input',{bubbles:true}));},query(){form.querySelector('[data-flight-lookup]').click();},dispose(){stopLookup();stopCode();dom.window.close();}};
}
const schedule=()=>createRecord({type:'flight',template:'air-boarding-pass',service:'CA1234',origin:'PEK',destination:'SHA',departureDate:'2026-05-18',departureTime:'18:00',arrivalDayOffset:0,arrivalTime:'20:00',aircraft:'A320',aircraftRegistration:'B-306R',departureTerminal:'T3',gate:'B2',passenger:'UNRELATED/NAME',seat:'99Z',pnr:'OTHER',ticketNumber:'9999999999999',boardingTime:'16:00',boardingDayOffset:-1,boardingCode:code('4321'),boardingCodeSource:'original',boardingLegIndex:'0'});

test('scanning then querying fills only missing schedule data and preserves the Chinese name, gate and rebuilt barcode',async()=>{
  const page=editor(async(query,key)=>{assert.equal(key,'fictional-key');assert.deepEqual(query,{fnum:'CA1234',date:'2026-05-18',dep:'PEK',arr:'SHA'});return [schedule()];});
  try{
    await page.scan();assert.equal(calendarDate(page.draft.departureDate),'');page.date('2026-05-18');
    const before=structuredClone(page.draft);page.query();await settle();
    assert.equal(page.applies,1);assert.equal(page.draft.departureTime,'18:00');assert.equal(page.draft.arrivalTime,'20:00');assert.equal(page.draft.departureTerminal,'T3');
    for(const key of ['passenger','seat','seatClass','service','pnr','ticketNumber','gate','boardingCode','boardingCodeSource','boardingTime'])assert.deepEqual(page.draft[key],before[key],key);
    assert.equal(page.draft.seatClass,'Z');assert.equal(page.draft.service,'CA1234');
    assert.equal(page.draft.passenger,'张三');assert.equal(page.draft.gate,'A101');assert.equal(before.boardingTime,'18:21');assert.equal(page.draft.boardingTime,'18:21');assert.equal(page.form.querySelector('[data-bcbp-fields]').disabled,true);
  }finally{page.dispose();}
});

test('a new scan during a pending flight lookup discards the response for the old flight',async()=>{
  let resolve;
  const page=editor(()=>new Promise(done=>{resolve=done;}));
  try{
    await page.scan();page.date('2026-05-18');page.query();
    await page.scan('4321');
    page.form.querySelector('[name=scan-service][value=scanned]').click();
    page.form.querySelector('[data-scan-confirm]').click();
    const before=structuredClone(page.draft);resolve([schedule()]);await settle();
    assert.equal(page.applies,0);assert.deepEqual(page.draft,before);assert.equal(page.draft.service,'CA4321');assert.match(page.form.querySelector('[data-flight-status]').textContent,/已改变/);
  }finally{page.dispose();}
});

test('an explicit query reviews both scanned boarding fields and applies only the confirmed update', async () => {
  let finish, choices, calls = 0;
  const page = editor(async () => { calls++; return [schedule()]; }, changes => {
    choices = changes;
    return new Promise(resolve => { finish = resolve; });
  });
  const { draft, form } = page;
  try {
    await page.scan();
    page.date('2026-05-18');
    Object.assign(draft, {
      departureTime: '18:45', arrivalDayOffset: 0, arrivalTime: '20:00', flightDistance: '1100',
      actualDepartureDayOffset: 0, actualDepartureTime: '19:00',
      actualArrivalDayOffset: 0, actualArrivalTime: '20:15',
      aircraft: 'A320', aircraftRegistration: 'B-306R', departureTerminal: 'T3', arrivalTerminal: 'T2',
      flightStop: { airport: 'NKG', fnum: 'CA1234', date: '2026-05-18', dep: 'PEK', arr: 'SHA' }
    });
    const originalCode = structuredClone(draft.boardingCode);

    page.query();
    await settle();
    assert.equal(calls, 1);
    assert.deepEqual(choices, [
      { key: 'gate', previous: 'A101', value: 'B2' },
      { key: 'boardingTime', previous: '18:21', value: '16:00', boardingDate: '2026-05-17' }
    ]);
    assert.equal(page.applies, 0);
    finish(null);
    await settle();
    assert.equal(form.elements.gate.value, 'A101');
    assert.equal(form.elements.boardingTime.value, '18:21');
    assert.equal(form.elements.gate.readOnly, false);
    assert.equal(draft.fieldSources.gate, 'barcode');

    page.query();
    await settle();
    assert.equal(calls, 1);
    finish(['gate']);
    await settle();
    assert.equal(form.elements.gate.value, 'B2');
    assert.equal(form.elements.gate.readOnly, false);
    assert.equal(form.elements.boardingTime.readOnly, false);
    assert.equal(form.elements.seat.readOnly, true);

    const [saved] = readArchive(archive([createRecord(draft)]));
    assert.deepEqual(saved.boardingCode, originalCode);
    assert.equal(saved.fieldSources.gate, 'variflight');
    assert.equal(saved.lookupValues.gate, 'B2');
    assert.equal(saved.lockedFields.includes('gate'), false);
    assert.equal(saved.fieldSources.boardingTime, 'barcode');
    assert.equal(saved.boardingTime, '18:21');
    assert.equal(saved.departureTime, '18:45');
    assert.match(form.querySelector('[data-flight-status]').textContent, /已更新 登机口/);
    assert.equal(form.elements.boardingDayOffset.value, '');
    page.query();
    await settle();
    finish(['boardingTime']);
    await settle();
    assert.equal(form.elements.boardingTime.value, '16:00');
    assert.equal(form.elements.boardingDayOffset.value, '-1');
    assert.equal(draft.lookupValues.boardingDayOffset, -1);
  } finally { page.dispose(); }
});

test('a boarding clock change keeps only a date that still belongs to it', async () => {
  const source = { kind: 'flight-lookup' };
  for (const scenario of ['scan', 'clock-only lookup', 'dated lookup with manual date']) {
    const page = editor(async () => [{ ...schedule(), boardingDayOffset: scenario === 'clock-only lookup' ? '' : -1 }],
      changes => changes.map(({ key }) => key));
    const { draft, form } = page;
    try {
      if (scenario === 'scan') {
        page.date('2026-05-18');
        applyLookupValues(draft, { boardingTime: '16:00', boardingDayOffset: -1 }, true, source);
        form.elements.boardingTime.value = '16:00';
        form.elements.boardingDayOffset.value = '-1';
        await page.scan();
        assert.equal(draft.boardingTime, '18:21');
      } else {
        await page.scan();
        page.date('2026-05-18');
        if (scenario === 'clock-only lookup') {
          applyLookupValues(draft, { boardingDayOffset: -1 }, true, source);
        } else {
          draft.boardingDayOffset = 0;
          markManualFields(draft, ['boardingDayOffset']);
        }
        form.elements.boardingDayOffset.value = String(draft.boardingDayOffset);
        page.query();
        await settle();
        assert.equal(draft.gate, 'B2');
        assert.equal(draft.boardingTime, scenario === 'clock-only lookup' ? '16:00' : '18:21');
      }
      const manualDate = scenario === 'dated lookup with manual date';
      assert.equal(draft.boardingDayOffset, manualDate ? 0 : '', scenario);
      assert.equal(form.elements.boardingDayOffset.value, manualDate ? '0' : '', scenario);
      assert.equal(draft.fieldSources.boardingDayOffset, manualDate ? 'manual' : undefined, scenario);
      assert.equal(draft.lookupValues.boardingDayOffset, undefined, scenario);
    } finally { page.dispose(); }
  }
});

test('editing a scanned flight saves typed gate and boarding time alongside the unchanged barcode', async () => {
  const window = browser();
  window.history.replaceState(null, '', '#archive');
  const original = createRecord({
    ...schedule(), boardingCode: code(), passenger: '张三', seat: '12A', seatClass: 'Z',
    gate: 'A101', boardingTime: '18:21', fieldSources: { gate: 'barcode', boardingTime: 'barcode', seat: 'barcode' }
  });
  const server = await prepareCloud([original]);
  try {
    await import('../src/app.js');
    await until(() => document.querySelector('[data-action="view"]'));
    document.querySelector('[data-action="view"]').click();
    await until(() => document.querySelector('[data-action="edit"]:not(:disabled)'));
    document.querySelector('[data-action="edit"]').click();
    await until(() => document.querySelector('#editor-form'));
    const form = document.querySelector('#editor-form');
    assert.equal(form.elements.seat.readOnly, true);
    for (const [key, value] of [['gate', 'B2'], ['boardingTime', '18:35']]) {
      assert.equal(form.elements[key].readOnly, false);
      form.elements[key].value = value;
      form.elements[key].dispatchEvent(new window.Event('input', { bubbles: true }));
      assert.equal(form.querySelector('[data-field-source="' + key + '"]').textContent, '手动输入');
    }
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await until(() => !document.querySelector('dialog'));
    const [saved] = server.records();
    assert.deepEqual([saved.gate, saved.boardingTime], ['B2', '18:35']);
    assert.deepEqual([saved.fieldSources.gate, saved.fieldSources.boardingTime], ['manual', 'manual']);
    assert.deepEqual(saved.boardingCode, original.boardingCode);
  } finally { window.dispatchEvent(new window.Event('offline')); window.close(); }
});
