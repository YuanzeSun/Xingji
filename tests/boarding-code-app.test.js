import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {indexedDB} from 'fake-indexeddb';
import {createRecord} from '../src/model.js';
import {createBoardingCode,readBoardingCode} from '../src/bcbp.js';
import { searchTickets } from '../src/search.js';
import {prepareCloud} from './helpers/cloud.js';
import { prepareCodeReader } from '../src/code-reader.js';
import { symbolFromCodeData } from '../src/barcode-data.js';
import { symbolImage } from '../src/barcode-symbols.js';
import { multilegCode } from './helpers/multileg-boarding-code.js';

test('the app saves generated code edits immediately, persists provenance, and keeps an original code when its seat changes',async()=>{
  const dom=new JSDOM('<div id="app"></div><div id="modal-root"></div><div id="toast-root"></div>',{url:'http://localhost/#archive'}),{window}=dom;
  for(const key of ['window','document','location','history','sessionStorage','FormData','Image'])Object.defineProperty(globalThis,key,{value:key==='window'?window:window[key],configurable:true});
  Object.defineProperty(globalThis,'navigator',{value:window.navigator,configurable:true});Object.defineProperty(globalThis,'indexedDB',{value:indexedDB,configurable:true});
  window.scrollTo=()=>{};window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const values={passenger:'DOE/JANE',pnr:'ABC123',origin:'PEK',destination:'SHA',carrier:'CA',flightNumber:'1234',date:'2026-11-17',cabin:'Y',seat:'12A',sequence:'25',status:'1'};
  const base={type:'flight',template:'air-boarding-pass',origin:'PEK',destination:'SHA',service:'CA1234',departureDate:'2026-11-17',departureTime:'08:00',passenger:'DOE/JANE',identity:'P000001',pnr:'ABC123',seat:'12A',seatClass:'S',boardingCode:createBoardingCode(values),boardingLegIndex:'0'};
  const generated=createRecord({...base,id:'generated',boardingCodeSource:'generated',lockedFields:['type','template','provenance','seat'],fieldSources:{type:'manual',template:'default',seat:'manual',boardingCode:'generated'}});
  const original = createRecord({
    ...base, id: 'original', service: 'CA5678', seatClass: 'Y', marketingCarrier: 'MU', aircraftRegistration: 'B-0001',
    fieldSources: { ...Object.fromEntries(['origin','destination','service','passenger','seat','seatClass','pnr','marketingCarrier'].map(key => [key, 'barcode'])),
      departureTime: 'variflight', aircraftRegistration: 'manual' },
    lookupValues: { departureTime: base.departureTime },
    boardingCode: createBoardingCode({ ...values, flightNumber: '5678' }), boardingCodeSource: 'original'
  });
  const server=await prepareCloud([generated,original]);
  const wait=async predicate=>{for(let i=0;i<300;i++){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,10));}assert.fail('Boarding editor did not settle');};
  const open=async (id, inspect)=>{document.querySelector(`[data-action="view"][data-id="${id}"]`).click();await wait(()=>document.querySelector('[data-action="edit"]:not(:disabled)'));inspect?.();document.querySelector('[data-action="edit"]').click();await wait(()=>document.querySelector('#editor-form'));};
  const fill=(key,value)=>{const input=document.querySelector(`[name="${key}"]`);input.value=value;input.dispatchEvent(new window.Event('input',{bubbles:true}));};
  const fillExtra=(key,value)=>{const input=document.querySelector(`[data-bcbp="${key}"]`);input.value=value;input.dispatchEvent(new window.Event('input',{bubbles:true}));};
  const serviceField = () => document.querySelector('[name="service"]').closest('.field');
  const submit=()=>document.querySelector('#editor-form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  try{
    await import('../src/app.js');await wait(()=>document.querySelector('[data-action="view"][data-id="generated"]'));
    await open('generated');
    assert.equal(document.querySelector('[name="type"]').closest('.field').querySelector('[data-field-source]'),null);
    assert.equal(document.querySelector('[data-field-source="seat"]').textContent,'手动输入');assert.doesNotMatch(document.querySelector('#editor-form').textContent,/已手动校正/);
    assert.match(document.querySelector('[data-code-editor] h3').textContent,/登机牌条码或电子登机牌二维码/);
    assert.equal(document.querySelector('[data-code-examples]').hidden, true);
    assert.equal(document.querySelector('[name="template"]').type,'hidden');
    assert.ok(document.querySelector('[data-code-editor]').compareDocumentPosition(document.querySelector('[name="origin"]')) & window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.ok(document.querySelector('[name="pnr"]').compareDocumentPosition(document.querySelector('[data-bcbp-generator]')) & window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.equal(document.querySelector('[name="marketingCarrier"], [name="marketingFlightNumber"]'), null);
    const operating = document.querySelector('[name="operatingFlightInput"]');
    assert.ok(serviceField().nextElementSibling.contains(operating));
    assert.match(operating.closest('.field').textContent, /实际承运航班号/);
    assert.equal(operating.closest('[data-bcbp-generator]'), null);
    assert.equal(operating.disabled, false);
    fill('seat','20C');fill('seatClass','J');submit();await wait(()=>!document.querySelector('dialog'));
    let saved=server.records().find(record=>record.id==='generated');assert.equal(saved.seat,'20C');assert.equal(saved.boardingCodeSource,'generated');assert.equal(readBoardingCode(saved.boardingCode).seat,'20C');
    assert.equal(saved.seatClass,'J');assert.equal(readBoardingCode(saved.boardingCode).cabin,'J');
    assert.equal(Object.hasOwn(saved,'marketingFlightNumber'),false);
    assert.equal(saved.fieldSources.seat,'manual');assert.equal(saved.fieldSources.boardingCode,'generated');
    await open('generated');assert.equal(document.querySelector('[data-bcbp="sequence"]').value,'0025');assert.equal(document.querySelector('[data-bcbp="status"]').value,'1');
    assert.equal(document.querySelector('[data-bcbp-generate]'),null);
    assert.ok(document.querySelector('[name="pnr"]').closest('.field').querySelector('.barcode-required-mark'));
    fill('pnr','');submit();await wait(()=>!document.querySelector('dialog'));
    saved=server.records().find(record=>record.id==='generated');assert.equal(saved.boardingCode,'');
    await open('generated');
    fill('pnr','XYZ789');fillExtra('sequence',' ');
    assert.equal(document.querySelector('[data-bcbp="sequence"]').value,' ');
    fillExtra('status','1');await wait(()=>/自动生成/.test(document.querySelector('#code-status').textContent));
    submit();await wait(()=>!document.querySelector('dialog'));saved=server.records().find(record=>record.id==='generated');assert.equal(readBoardingCode(saved.boardingCode).pnr,'XYZ789');
    assert.equal(atob(saved.boardingCode.rawBytes).slice(52, 57), '     ');
    await open('generated');
    assert.equal(document.querySelector('[data-bcbp="sequence"]').value, ' ');
    fill('seat', '21C'); submit(); await wait(() => !document.querySelector('dialog'));
    saved = server.records().find(record => record.id === 'generated');
    assert.equal(readBoardingCode(saved.boardingCode).seat, '21C');
    assert.equal(readBoardingCode(saved.boardingCode).sequence, ' ');
    await open('original');
    assert.equal(document.querySelector('[data-bcbp-fields]').disabled,true);
    const purchase = document.querySelector('[name="marketingFlightNumber"]');
    assert.ok(serviceField().nextElementSibling.contains(purchase));
    assert.match(purchase.closest('.field').textContent, /营销航班号/);
    assert.equal(purchase.readOnly, false);
    assert.equal(purchase.value, '');
    assert.equal(document.querySelector('[name="operatingFlightInput"]'), null);
    assert.equal(document.querySelector('[name="marketingCarrier"]').readOnly, true);
    assert.match(document.getElementById(purchase.getAttribute('aria-describedby')).textContent, /购票航班号与扫码识别的航班号不同时填写/);
    fill('marketingFlightNumber','7941');submit();await wait(()=>/完整号码/.test(document.querySelector('#editor-error').textContent));
    fill('marketingFlightNumber','mu 7941');
    fill('marketingCarrier','AA');
    assert.equal(document.querySelector('[name="marketingCarrier"]').value, 'MU');
    fill('seat','30C');submit();await wait(()=>!document.querySelector('dialog'));
    saved=server.records().find(record=>record.id==='original');assert.equal(saved.seat,'12A');assert.deepEqual(saved.boardingCode,original.boardingCode);assert.equal(saved.boardingCodeSource,'original');
    assert.equal(saved.marketingFlightNumber,'MU7941');
    assert.equal(saved.fieldSources.marketingFlightNumber,'manual');
    assert.equal(saved.service,'CA5678');
    assert.equal(saved.marketingCarrier, 'MU');
    const card = document.querySelector('[data-action="view"][data-id="original"]');
    assert.match(card.textContent, /MU7941/);
    assert.ok(card.querySelector('[data-airline-logo="MU"]'));
    assert.equal(searchTickets(server.records(),{query:'MU7941'}).records[0]?.id,'original');
    await open('original', () => {
      const field = document.querySelector('[data-ticket-detail="aircraft"] [data-detail-field="marketingFlightNumber"]');
      assert.match(field.textContent,/营销航班.*MU7941/);
      assert.equal(document.querySelector('[data-detail-field="marketingCarrier"]'), null);
    });
    assert.equal(document.querySelector('[name="marketingFlightNumber"]').value,'MU7941');
    assert.equal(document.querySelector('[name="type"]').disabled,true);assert.equal(document.querySelector('[name="service"]').readOnly,true);assert.equal(document.querySelector('[name="seatClass"]').readOnly,true);assert.equal(document.querySelector('[name="departureDate"]').readOnly,false);
    assert.equal(document.querySelector('#code-remove'),null);
    assert.ok(document.querySelector('[data-code-start]:not(:disabled)'));
    assert.ok(document.querySelector('[data-code-upload]:not(:disabled)'));
    assert.equal(document.querySelector('[data-code-examples]').hidden, true);
    fill('seat','30C');fill('seatClass','J');submit();await wait(()=>!document.querySelector('dialog'));saved=server.records().find(record=>record.id==='original');assert.equal(saved.seat,'12A');assert.equal(saved.seatClass,'Y');assert.deepEqual(saved.boardingCode,original.boardingCode);

    await prepareCodeReader({ wasmBinary: await readFile('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm') });
    const scan = code => {
      const image = symbolImage(symbolFromCodeData(code), 'flight');
      const file = {
        width: image.width,
        height: image.height,
        getContext: () => ({ getContextAttributes: () => ({ alpha: false }), getImageData: () => image })
      };
      const upload = document.querySelector('#code-photo');
      Object.defineProperty(upload, 'files', { value: [file] });
      upload.dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    await open('original');
    assert.equal(document.querySelector('[name="departureTime"]').value, '08:00');
    scan(createBoardingCode({ ...values, flightNumber: '5678', date: '2026-11-18' }));
    await wait(() => document.querySelector('[name="scan-departureDate"][value="scanned"]'));
    document.querySelector('[name="scan-departureDate"][value="scanned"]').click();
    document.querySelector('[data-scan-confirm]').click();
    assert.equal(document.querySelector('[name="departureTime"]').value, '');
    assert.equal(document.querySelector('[name="aircraftRegistration"]').value, 'B-0001');
    submit(); await wait(() => !document.querySelector('dialog'));
    saved = server.records().find(record => record.id === 'original');
    assert.equal(saved.departureTime, '');
    assert.equal(saved.fieldSources.departureTime, undefined);
    assert.equal(saved.aircraftRegistration, 'B-0001');

    document.querySelector('[data-action="new"][data-type="flight"]').click();
    await wait(() => document.querySelector('#editor-form'));
    fill('service', 'DL1111');
    fill('operatingFlightInput', 'UA2222');
    fill('departureDate', '2024-01-01');
    fill('price', '678.90');
    scan(multilegCode({ count: 1 }));
    await wait(() => document.querySelector('[name="marketingFlightNumber"]'));
    assert.equal(document.querySelector('[name="service"]').value, 'CA1234');
    assert.equal(document.querySelector('[name="service"]').readOnly, true);
    assert.equal(document.querySelector('[name="operatingFlightInput"]'), null);
    assert.equal(document.querySelector('[name="marketingFlightNumber"]').value, '');
    assert.equal(document.querySelector('[name="marketingCarrier"]').value, 'LH');
    assert.equal(document.querySelector('[name="price"]').value, '678.90');
    submit(); await wait(() => !document.querySelector('dialog'));
    const fromScan = server.records().find(row => row.id !== 'generated' && row.id !== 'original');
    assert.equal(fromScan.service, 'CA1234');
    assert.equal(fromScan.marketingCarrier, 'LH');
    assert.equal(Object.hasOwn(fromScan, 'marketingFlightNumber'), false);
    assert.equal(fromScan.fieldSources.service, 'barcode');
    assert.equal(fromScan.price, '678.90');
  }finally{window.dispatchEvent(new window.Event('offline'));dom.window.close();}
});
