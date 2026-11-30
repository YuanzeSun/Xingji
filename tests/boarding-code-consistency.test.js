import {calendarDate} from '../src/journey-date.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createRecord, archive, readArchive} from '../src/model.js';
import {createBoardingCode,readBoardingCode} from '../src/bcbp.js';
import {normalizeCodeData} from '../src/barcode-data.js';
import {ticketCodeEditor,bindTicketCodeEditor} from '../src/code-editor.js';
import {boardingGeneratorMarkup} from '../src/boarding-code-generator.js';
import {BOARDING_SHARED_FIELDS} from '../src/boarding-code-state.js';
import {flightEntryDraft} from '../src/flight-entry.js';
import {boardingPresentation} from '../src/boarding-language.js';
import {taggedBoardingPayload} from './helpers/tagged-boarding-code.js';
import {multilegCode} from './helpers/multileg-boarding-code.js';

const values={passenger:'DOE/JANE',pnr:'ABC123',origin:'PEK',destination:'SHA',carrier:'CA',flightNumber:'1234',date:'2026-11-17',cabin:'Y',seat:'12A',sequence:'25',status:'3'};
const flight=extra=>createRecord({type:'flight',template:'air-boarding-pass',passenger:'DOE/JANE',pnr:'ABC123',origin:'PEK',destination:'SHA',service:'CA1234',departureDate:'2026-11-17',seat:'12A',seatClass:'S',boardingLegIndex:'0',...extra});
function editor(draft,options={}){
  const dom=new JSDOM('<form>'+BOARDING_SHARED_FIELDS.map(key=>`<input name="${key}" value="${key.endsWith('Date')?calendarDate(draft[key]):draft[key]}">`).join('')+`<input name="operatingFlightInput" value="${draft.operatingFlightInput || ''}">`+'<p id="editor-error" hidden></p>'+ticketCodeEditor(draft,options)+boardingGeneratorMarkup(draft)+'<button type="submit">保存</button></form>'),form=dom.window.document.querySelector('form');
  let saves=0;
  const cleanup=bindTicketCodeEditor(form,draft,()=>{},options);
  form.addEventListener('submit',event=>{event.preventDefault();saves++;});
  return {dom,form,draft,get saves(){return saves;},set(key,value){const input=form.elements[key];input.value=value;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));},submit(){form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));},dispose(){cleanup();dom.window.close();}};
}

function savedEditor(draft, options = {}) {
  let data;
  const page = editor(draft, { editingSaved: true, ...options, loadRebuilder: async () => async () => ({ codes: [{ data, format: data.format }], issues: [] }) });
  const upload = page.form.querySelector('#code-photo');
  Object.defineProperty(upload, 'files', { value: [new Blob(['synthetic boarding pass'])] });
  return Object.assign(page, { async scan(code) {
    data = code;
    upload.dispatchEvent(new page.dom.window.Event('change', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
  } });
}

test('scanned resident IDs use a unique profile match and protect existing identity data', async () => {
  const identity = '200000200001010018';
  const document = { type: 'national-id', number: identity };
  const code = createBoardingCode({ ...values, identity }, 'QRCode');
  const original = createBoardingCode(values, 'QRCode');
  const open = (documents, starting = {}) => savedEditor(flight({
    boardingCode: original, boardingCodeSource: 'original', seatClass: 'Y', ...starting
  }), { profile: { documents } });

  for (const documents of [[], [{ ...document, type: 'passport' }], [document, { ...document, number: '210000200001010018' }]]) {
    const page = open(documents, { identity: 'P12345678' });
    try {
      await page.scan(code);
      assert.equal(page.draft.identity, 'P12345678');
      assert.deepEqual(page.draft.boardingCode, original);
      assert.equal(page.form.elements.identity.readOnly, false);
    } finally { page.dispose(); }
  }

  const page = open([document], { identity: 'P12345678' });
  try {
    await page.scan(code);
    const conflict = page.form.querySelector('[data-scan-conflict="identity"]');
    assert.ok(conflict);
    assert.doesNotMatch(conflict.textContent, new RegExp(identity));
    conflict.querySelector('[value="scanned"]').click();
    page.form.querySelector('[data-scan-confirm]').click();
    const [saved] = readArchive(archive([page.draft]));
    assert.equal(saved.identity, identity);
    assert.equal(saved.fieldSources.identity, 'profile-match');
    assert.ok(saved.lockedFields.includes('identity'));
    assert.equal(page.form.elements.identity.readOnly, true);
    assert.deepEqual(saved.boardingCode, code);
    await page.scan(original);
    assert.equal(page.draft.identity, identity);
    assert.equal(page.form.elements.identity.readOnly, true);
  } finally { page.dispose(); }

  const draft = open([document], { identity });
  try {
    await draft.scan(code);
    assert.equal(draft.form.elements.identity.readOnly, true);
    assert.deepEqual(draft.draft.boardingCode, code);
  } finally { draft.dispose(); }
});

test('scans without Chinese tags use a verified profile name and keep the original English barcode', async () => {
  const identity = '200000200001010018';
  const profile = { chineseName: '张三', documents: [{ type: 'national-id', number: identity }] };
  const facts = { ...values, identity };
  const original = createBoardingCode(facts);
  const plain = createBoardingCode(values);
  const payload = Buffer.from(original.rawBytes, 'base64').toString('ascii');
  const clearId = { ...original, rawBytes: Buffer.from(payload.replace(/NI\d\*{16}\d/, 'NI' + identity)).toString('base64') };
  const tagged = createBoardingCode({ ...facts, passengerChinese: '条码姓名', gate: 'A5', boardingTime: '08:00' });
  const draft = flight({ passenger: 'DOEJANE', seatClass: 'Y', boardingCode: original, boardingCodeSource: 'original',
    identity, fieldSources: { passenger: 'barcode', identity: 'profile-match' }, lockedFields: ['identity'] });
  for (const [code, person, source, editingSaved] of [
    [original, '张三', 'profile-match', true],
    [clearId, '张三', 'profile-match', false],
    [tagged, '条码姓名', 'barcode', false],
    [plain, 'DOEJANE', 'barcode', false]
  ]) {
    const page = savedEditor(editingSaved ? draft : flight({ passenger: '', seatClass: '' }), { editingSaved, profile });
    try {
      await page.scan(code);
      const [saved] = readArchive(archive([page.draft]));
      assert.equal(saved.passenger, person);
      assert.equal(saved.fieldSources.passenger, source);
      assert.equal(page.form.elements.passenger.readOnly, true);
      assert.equal(saved.boardingCode.rawBytes, code.rawBytes);
      assert.equal(boardingPresentation(saved).passengerEnglish, 'DOEJANE');
      if (editingSaved) {
        await page.scan(plain);
        assert.equal(page.form.querySelector('[data-scan-conflict="passenger"]'), null);
        assert.equal(page.draft.passenger, '张三');
        assert.equal(page.draft.fieldSources.passenger, 'profile-match');
      }
    } finally { page.dispose(); }
  }
});

test('rescanning an electronic pass with a paper pass fills missing fields and replaces the original only when values change', async () => {
  const facts = {...values, passenger:'ZHANG/SAN', date:'2026-05-18', cabin:'Z'};
  const electronic = createBoardingCode(facts, 'QRCode');
  const paper = normalizeCodeData({
    ...createBoardingCode(facts), rawBytes: Buffer.from(taggedBoardingPayload(facts)).toString('base64')
  });
  const draft = flight({passenger:'ZHANG/SAN', departureDate:facts.date, seatClass:'Z', airline:'中国国际航空', departureTerminal:'T3',
    boardingCode:electronic, boardingCodeSource:'original', fieldSources:{departureDate:'barcode', seat:'barcode'}});
  const page = savedEditor(draft);
  try {
    assert.equal(page.form.querySelector('#code-remove'), null);
    await page.scan(createBoardingCode({...facts, sequence:'48'}));
    assert.deepEqual(draft.boardingCode, electronic, 'format and check-in sequence alone do not replace the original');
    await page.scan(paper);
    assert.match(page.form.querySelector('#code-status').textContent, /已补充 3 项/);
    assert.equal(draft.boardingTime, '18:21');
    assert.equal(draft.ticketNumber, '1230000000001');
    assert.equal(draft.gate, 'A101');
    assert.equal(draft.departureTerminal, 'T3');
    assert.deepEqual(draft.boardingCode, paper);
    await page.scan(electronic);
    assert.deepEqual(draft.boardingCode, paper, 'a sparser code leaves the collected code untouched');
    assert.equal(draft.boardingTime, '18:21');
  } finally { page.dispose(); }
});

test('rescan rejects another flight, allows cancellation, and persists individually reviewed changes', async () => {
  const original = createBoardingCode(values, 'QRCode');
  const draft = flight({ seatClass:'Y', airline:'中国国际航空', boardingCode:original, boardingCodeSource:'original',
    fieldSources:{departureDate:'barcode', seat:'barcode'} });
  const page = savedEditor(draft), before = structuredClone(draft);
  try {
    await page.scan(createBoardingCode({...values, flightNumber:'5678', date:'2026-11-18'}));
    assert.match(page.form.querySelector('#code-error').textContent, /已拒绝录入.*航班号.*出发日期/);
    assert.deepEqual(draft, before);
    await page.scan(createBoardingCode({...values, flightNumber:'5678'}));
    assert.match(page.form.querySelector('#code-error').textContent, /已拒绝录入.*航班号/);
    assert.equal(page.form.querySelector('[data-scan-conflict="service"]'), null);
    assert.deepEqual(draft, before);
    const newer = createBoardingCode({...values, date:'2026-11-18', seat:'20C'});
    await page.scan(newer);
    for (const field of ['departureDate', 'seat']) assert.ok(page.form.querySelector(`[data-scan-conflict="${field}"]`));
    page.submit();
    assert.equal(page.saves, 0);
    page.form.querySelector('#code-cancel').click();
    assert.deepEqual(draft, before);

    const choose = (key, who) => page.form.querySelector(`[name="scan-${key}"][value="${who}"]`).click();
    await page.scan(newer);
    choose('departureDate', 'existing'); choose('seat', 'existing');
    page.form.querySelector('[data-scan-confirm]').click();
    assert.deepEqual(draft, before);

    await page.scan(newer);
    choose('departureDate', 'existing'); choose('seat', 'scanned');
    page.form.querySelector('[data-scan-confirm]').click();
    const [stored] = readArchive(archive([draft]));
    assert.equal(stored.seat, '20C');
    assert.equal(calendarDate(stored.departureDate), '2026-11-17');
    assert.deepEqual(stored.boardingCode, newer);
    assert.equal(page.form.elements.seat.readOnly, true);
    assert.match(page.form.querySelector('#code-consistency').textContent, /出发日期/);
  } finally { page.dispose(); }
});

test('reading an original barcode fills the generator, carrier and supplied cabin code without guessing a date',async()=>{
  const code=createBoardingCode(values),draft=flight({passenger:'',pnr:'',origin:'',destination:'',originCode:'',destinationCode:'',service:'',departureDate:'',seat:'',seatClass:''});
  const page=editor(draft,{loadRebuilder:async()=>async()=>({codes:[{data:code,format:code.format}],issues:[]})});
  try{
    const photo=page.form.querySelector('#code-photo');Object.defineProperty(photo,'files',{value:[new Blob(['fixture'])]});photo.dispatchEvent(new page.dom.window.Event('change',{bubbles:true}));
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.equal(page.form.querySelector('[data-bcbp="sequence"]').value,'0025');assert.equal(page.form.querySelector('[data-bcbp="status"]').value,'3');assert.equal(page.form.querySelector('[data-bcbp="cabin"]'),null);
    assert.equal(page.form.querySelector('[data-bcbp-fields]').disabled,true);assert.ok([...page.form.querySelectorAll('[data-bcbp]')].every(input=>input.disabled));
    assert.equal(draft.boardingCodeSource,'original');assert.equal(draft.passenger,'DOEJANE');assert.equal(draft.pnr,'ABC123');assert.equal(draft.originCode,'PEK');assert.equal(draft.destinationCode,'SHA');assert.equal(draft.seat,'12A');
    assert.equal(calendarDate(draft.departureDate),'');assert.equal(draft.seatClass,'Y');assert.equal(draft.service,'CA1234');assert.equal(page.form.elements.departureDate.value,'');
    page.set('seat','20C');page.submit();assert.equal(page.saves,1);assert.deepEqual(draft.boardingCode,code);
    assert.equal(page.form.elements.seat.value,'12A');assert.equal(page.form.elements.seat.readOnly,true);assert.equal(page.form.querySelector('#code-consistency').hidden,true);
  }finally{page.dispose();}
});

test('an uploaded barcode without readable boarding fields is retained without changing hand-entered fields', async () => {
  const code = normalizeCodeData({ ...createBoardingCode(values), rawBytes: btoa('XINGJI DEMO CODE') });
  const draft = flight({ fieldSources: { service: 'manual', seat: 'manual' } });
  const page = savedEditor(draft, { editingSaved: false });
  try {
    await page.scan(code);
    assert.equal(page.form.querySelector('#code-error').textContent, '');
    assert.match(page.form.querySelector('[data-editor-barcode-payload]').textContent, /XINGJI DEMO CODE/);
    const [stored] = readArchive(archive([draft]));
    assert.deepEqual(stored.boardingCode, code);
    assert.equal(stored.service, 'CA1234');
    assert.equal(stored.fieldSources.service, 'manual');
    assert.equal(stored.fieldSources.seat, 'manual');
  } finally { page.dispose(); }
});

test('a day-366 scan clears a previously entered common year and keeps the scanned ordinal', async () => {
  const code = createBoardingCode({ ...values, date: '2024-12-31' }, 'QRCode');
  const draft = flight({ departureDate: '2025', fieldSources: { departureDateYear: 'manual' } });
  const page = editor(draft, { loadRebuilder: async () => async () => ({ codes: [{ data: code, format: code.format }], issues: [] }) });
  try {
    const photo = page.form.querySelector('#code-photo');
    Object.defineProperty(photo, 'files', { value: [new Blob(['fixture'])] });
    photo.dispatchEvent(new page.dom.window.Event('change', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(draft.departureDate, { year: null, dayOfYear: 366 });
    assert.equal(draft.fieldSources.departureDate, 'barcode');
  } finally { page.dispose(); }
});

test('a first scan in an existing ticket locks fields confirmed by the code', async () => {
  const draft = flight({ seatClass: 'Y', fieldSources: { departureDate: 'manual', seat: 'manual', pnr: 'manual' } });
  const page = savedEditor(draft);
  try {
    await page.scan(createBoardingCode(values, 'QRCode'));
    assert.equal(draft.boardingCodeSource, 'original');
    assert.equal(draft.fieldSources.departureDate, 'barcode');
    assert.equal(calendarDate(draft.departureDate), '2026-11-17');
    for (const key of ['pnr', 'seat', 'seatClass', 'origin', 'destination']) {
      assert.equal(draft.fieldSources[key], 'barcode', key);
      assert.equal(page.form.elements[key].readOnly, true, key);
    }
  } finally { page.dispose(); }
});

test('a saved hand-entered booking can adopt the carrier shown by a matching codeshare scan', async () => {
  const code = multilegCode({ count: 1 });
  const booking = { service: 'LH4321', origin: 'PEK', destination: 'PVG', departureDate: '2024-12-31',
    passenger: 'ZHANG/SAN', seatClass: 'Y', fieldSources: { service: 'manual' } };
  const draft = flight(booking), page = savedEditor(draft);
  try {
    const generated = structuredClone(draft.boardingCode);
    await page.scan(code);
    const choice = value => page.form.querySelector('[name="scan-service"][value="' + value + '"]').click();
    const confirm = () => page.form.querySelector('[data-scan-confirm]').click();
    assert.match(page.form.querySelector('[data-scan-conflict="service"]').textContent, /购票 LH4321.*CA1234/);
    choice('existing'); confirm();
    assert.equal(draft.service, 'LH4321');
    assert.equal(draft.boardingCodeSource, 'generated');
    assert.deepEqual(draft.boardingCode, generated);
    await page.scan(code);
    choice('scanned'); confirm();
    const [saved] = readArchive(archive([draft]));
    assert.equal(saved.service, 'CA1234');
    assert.equal(saved.marketingFlightNumber, 'LH4321');
    assert.equal(saved.marketingCarrier, 'LH');
    assert.equal(saved.fieldSources.service, 'barcode');
    assert.equal(saved.fieldSources.marketingFlightNumber, 'manual');
    assert.deepEqual(saved.boardingCode, code);
  } finally { page.dispose(); }
  const wrongDate = savedEditor(flight({ ...booking, departureDate: '2024-12-30' }));
  try {
    await wrongDate.scan(code);
    assert.match(wrongDate.form.querySelector('#code-error').textContent, /已拒绝录入/);
    assert.equal(wrongDate.draft.service, 'LH4321');
  } finally { wrongDate.dispose(); }
});

test('a scan changes a loyalty plan and its membership number together', async () => {
  const code = multilegCode({ count: 1 });
  const withoutNumber = atob(code.rawBytes).replace('LH CA 00000123456789  ', 'LH LH ' + ' '.repeat(16));
  const next = normalizeCodeData({ ...code, rawBytes: btoa(withoutNumber) });
  assert.equal(readBoardingCode(next).frequentFlyerCarrier, 'LH');
  assert.equal(readBoardingCode(next).frequentFlyerNumber, undefined);
  for (const profile of [{}, { memberships: [{ program: 'LH', number: '0000025000' }] }]) {
    const draft = flight({ origin: 'PEK', destination: 'PVG', departureDate: '2024-12-31',
      passenger: 'ZHANG/SAN', seatClass: 'Y', frequentFlyerCarrier: 'CA', frequentFlyerNumber: '111111111',
      boardingCode: code, boardingCodeSource: 'original', fieldSources: { frequentFlyerCarrier: 'barcode', frequentFlyerNumber: 'barcode' } });
    const page = savedEditor(draft, { profile });
    try {
      await page.scan(next);
      const confirm = () => page.form.querySelector('[data-scan-confirm]').click();
      assert.equal(page.form.querySelector('[data-scan-conflict="frequentFlyerNumber"]'), null);
      page.form.querySelector('[name="scan-frequentFlyerCarrier"][value="existing"]').click();
      confirm();
      assert.equal(draft.frequentFlyerCarrier, 'CA');
      assert.equal(draft.frequentFlyerNumber, '111111111');
      await page.scan(next);
      page.form.querySelector('[name="scan-frequentFlyerCarrier"][value="scanned"]').click();
      confirm();
      assert.equal(draft.frequentFlyerCarrier, 'LH');
      assert.equal(draft.frequentFlyerNumber, profile.memberships?.[0].number || '');
      assert.equal(draft.fieldSources.frequentFlyerNumber, profile.memberships ? 'profile' : undefined);
    } finally { page.dispose(); }
  }
});

test('generated codes update after edits, preserve adopted settings, and synchronously flush before saving',async()=>{
  const draft=flight({boardingCode:createBoardingCode(values),boardingCodeSource:'generated'}),page=editor(draft);
  try{
    page.set('seat','20C');
    await new Promise(resolve=>setTimeout(resolve,180));assert.equal(readBoardingCode(draft.boardingCode).seat,'20C');assert.equal(page.form.querySelector('#code-consistency').hidden,true);
    page.set('service','CA5678');page.set('departureDate','2024-12-31');page.set('pnr','XYZ789');page.submit();assert.equal(page.saves,1);
    const read=readBoardingCode(draft.boardingCode);assert.equal(read.service,'CA5678');assert.equal(read.dayOfYear,366);assert.equal(read.pnr,'XYZ789');assert.equal(read.status,'3');assert.equal(read.cabin,'S');assert.equal(read.sequence,'0025');
    page.set('seatClass','Z');page.set('seat','30A');page.submit();assert.equal(readBoardingCode(draft.boardingCode).cabin,'Z','the generated code follows the main booking code');
    const identity='200000200001010018';
    page.set('identity',identity);page.submit();
    assert.equal(readBoardingCode(draft.boardingCode).identityHint,'2'+'*'.repeat(16)+'8');
    assert.equal(atob(draft.boardingCode.rawBytes).includes(identity),false);
    page.set('identity','');page.submit();assert.equal(readBoardingCode(draft.boardingCode).identityHint,undefined);
  }finally{page.dispose();}
});

test('missing or invalid barcode data allow saving without a stale code, and correcting them regenerates it',()=>{
  const draft=flight({boardingCode:createBoardingCode(values),boardingCodeSource:'generated'}),page=editor(draft);
  try{
    page.set('pnr','');page.submit();assert.equal(page.saves,1);assert.equal(draft.boardingCode,'');assert.equal(draft.boardingCodeSource,'');
    assert.equal(page.form.querySelector('#editor-error').hidden,true);assert.equal(page.form.querySelector('[data-bcbp="sequence"]').value,'0025');
    page.set('pnr','TOOLONGPNR');page.submit();assert.equal(page.saves,2);assert.equal(draft.boardingCode,'');
    page.set('pnr','XYZ789');page.submit();assert.equal(page.saves,3);assert.equal(readBoardingCode(draft.boardingCode).pnr,'XYZ789');
  }finally{page.dispose();}
});

test('automatic regeneration retains explicit operating flights and a disposed editor cannot change a ticket',async()=>{
  const draft=flightEntryDraft(flight({service:'AA45A',marketingFlightNumber:'BA123',boardingCode:createBoardingCode(values),boardingCodeSource:'generated'})),page=editor(draft);
  page.set('service','BA123');page.set('seat','20C');page.submit();assert.equal(readBoardingCode(draft.boardingCode).service,'AA45A');
  const before=structuredClone(draft.boardingCode);page.set('seat','30A');page.dispose();await new Promise(resolve=>setTimeout(resolve,180));assert.deepEqual(draft.boardingCode,before);
});

test('scanning fills and locks decoded facts and enables manual editing and generation after removing the original',async()=>{
  const code = createBoardingCode(values), draft = flight({ passenger: '默认姓名', pnr: 'MYPNR', seat: '20C',
    seatClass: 'M', lockedFields: ['pnr', 'seatClass'] });
  const page = editor(draft, { loadRebuilder: async () => async (_file, type) => {
    assert.equal(type, 'flight');
    return { codes: [{ data: code, format: code.format }], issues: [] };
  } });
  try{
    const photo=page.form.querySelector('#code-photo');Object.defineProperty(photo,'files',{value:[new Blob(['fixture'])]});photo.dispatchEvent(new page.dom.window.Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,0));
    assert.equal(draft.passenger,'DOEJANE');assert.equal(draft.pnr,'ABC123');assert.equal(page.form.querySelector('[data-bcbp-fields]').disabled,true);
    assert.equal(draft.seatClass,'Y');assert.equal(draft.service,'CA1234');assert.equal(page.form.elements.passenger.readOnly,true);assert.equal(page.form.elements.pnr.readOnly,true);
    assert.equal(draft.seat, '12A');
    assert.equal(page.form.elements.seat.value, '12A');
    assert.equal(page.form.elements.seat.readOnly, true);
    assert.deepEqual(draft.boardingCode, code);
    assert.equal(page.form.querySelector('canvas,[type="range"]:not([data-code-zoom-slider])'), null);
    assert.match(page.form.querySelector('#code-status').textContent, /PDF417/);
    const before=structuredClone(draft.boardingCode);page.submit();assert.deepEqual(draft.boardingCode,before);
    page.form.querySelector('#code-remove').click();assert.equal(page.form.querySelector('[data-bcbp-fields]').disabled,false);
    assert.equal(page.form.elements.passenger.readOnly,false);assert.equal(page.form.elements.pnr.readOnly,false);
    assert.equal(page.form.querySelector('[data-bcbp="sequence"]').value,'');
    page.submit();
    assert.equal(draft.boardingCodeSource, 'generated');
    assert.equal(readBoardingCode(draft.boardingCode).sequence, '');
  }finally{page.dispose();}
});
