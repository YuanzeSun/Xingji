import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {indexedDB} from 'fake-indexeddb';
import {prepareCloud} from './helpers/cloud.js';
import {calendarDate} from '../src/journey-date.js';
import {journeyCalendarDate} from '../src/journey-days.js';

test('archive entries preselect each transport and share a switchable editor',async()=>{
  const dom=new JSDOM('<div id="app"></div><div id="modal-root"></div><div id="toast-root"></div>',{url:'http://localhost/#archive'}),{window}=dom;
  for(const key of ['window','document','location','history','sessionStorage','FormData','Image'])Object.defineProperty(globalThis,key,{value:key==='window'?window:window[key],configurable:true});
  Object.defineProperty(globalThis,'navigator',{value:window.navigator,configurable:true});Object.defineProperty(globalThis,'indexedDB',{value:indexedDB,configurable:true});
  window.scrollTo=()=>{};globalThis.confirm=()=>true;
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const profile={chineseName:'示例旅客',firstName:'JANE',lastName:'DOE',documents:[{id:'id',type:'national-id',number:'000000200001011234'},{id:'passport',type:'passport',number:'P000001'}]};
  const server=await prepareCloud([],{profile});
  const wait=async predicate=>{for(let i=0;i<300;i++){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,10));}assert.fail('Transport editor did not settle: '+(document.querySelector('#editor-error')?.textContent || ''));};
  const form=()=>document.querySelector('#editor-form');
  const entry=type=>document.querySelector(`.page-header [data-action="new"][data-type="${type}"]`);
  const fill=(key,value,event='input')=>{const input=form().elements[key];assert.ok(input,key);input.value=value;input.dispatchEvent(new window.Event(event,{bubbles:true}));};
  const fillAll=values=>{for(const [key,value] of Object.entries(values))fill(key,value);};
  const controls=()=>[...form().querySelectorAll('input[name],select[name]')].map(input=>[input.name,input.value,input.checked]);
  const submit=async()=>{form().dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await wait(()=>!form() && !document.querySelector('[data-action="new"]').disabled);};
  try{
    await import('../src/app.js');await wait(()=>entry('rail')?.disabled===false && entry('flight')?.disabled===false);
    assert.equal(document.querySelectorAll('[data-action="new"]').length,2);
    assert.equal(entry('rail').textContent,'录入火车');
    assert.equal(entry('flight').textContent,'录入机票');
    entry('rail').click();await wait(form);
    assert.equal(form().elements.type.value,'rail');
    assert.equal(form().elements.departureDateYear.value,'');
    assert.equal(form().elements.departureTime.required,true);
    assert.equal(form().elements.departureDateMonth.inputMode, 'numeric');
    assert.equal(form().elements.departureDateDay.tagName, 'INPUT');
    assert.equal(form().elements.arrivalDayOffset.value, '');
    assert.ok(form().elements.arrivalDayOffset.closest('.journey-time-pair').contains(form().elements.arrivalTime));
    assert.ok(form().querySelector('[data-rail-photo]'));
    assert.equal(form().elements.offsetX, undefined);
    assert.equal(form().elements.offsetY, undefined);
    const blankRail=controls();
    fillAll({origin:'北京南',destination:'南京南',service:'G21',departureDate:'2026-11-16',departureTime:'08:00',arrivalDayOffset:'0',arrivalTime:'12:00',passenger:'旧姓名',identity:'OLD123',carriage:'03',seat:'08A',seatClass:'二等座',railTrainsets:'CR400BF-B-5099',railBureau:'北京局',railModel:'CR400BF-B',railMileage:'1020',orderNumber:'OLDORDER',gate:'A10',price:'400'});
    document.querySelector('[data-mark-add]').click();fill('markText-0','孩');fill('markX-0','4');fill('markY-0','-3');
    fill('type','flight','change');
    assert.equal(form().querySelector('[data-rail-photo]'),null);
    assert.ok(form().querySelector('#code-photo'));
    assert.equal(form().elements.template.value,'air-boarding-pass');
    assert.equal(form().elements.passenger.value,'DOE/JANE');assert.equal(form().elements.identity.value,'');
    for(const key of ['origin','destination','originCode','destinationCode','service','departureTime','arrivalDayOffset','arrivalTime','seat','gate','price'])assert.equal(form().elements[key].value,'',key);
    assert.equal(form().elements.orderNumber, undefined);
    assert.equal(form().elements.departureDateYear.value,'');
    assert.equal(form().elements.offsetX, undefined);assert.equal(form().elements.offsetY, undefined);assert.equal(document.querySelector('[data-field-source="passenger"]').textContent,'个人资料');
    fillAll({origin:'PEK',destination:'LHR',service:'CA937',departureDate:'2026-11-17',departureTime:'09:00',arrivalDayOffset:'0',arrivalTime:'13:00',actualDepartureDayOffset:'0',actualDepartureTime:'09:10',actualArrivalDayOffset:'0',actualArrivalTime:'13:15',passenger:'OLD/NAME',identity:'OLDPASSPORT',seat:'20C',seatClass:'S',aircraft:'777-300ER',aircraftRegistration:'B-0001',flightDistance:'8000',pnr:'ABC123',ticketNumber:'1230000000001',departureTerminal:'T3',boardingTime:'08:30',gate:'B20',price:'5000'});
    fill('type','rail');
    assert.deepEqual(controls(),blankRail,'switching back restores a fresh form, including hidden values, marks, dates and layout');
    fillAll({origin:'清河',destination:'天津',service:'G103',departureDate:'2026-11-15',departureTime:'08:00',carriage:'05',seat:'08F',seatClass:'二等座',railTrainsets:'cr400af-0001'});
    form().querySelector('[data-rail-standing]').click();
    assert.equal(form().elements.seat,undefined);
    assert.equal(form().querySelector('[data-departure-reference]').textContent, '相对乘车日期（2026-11-15）');
    fill('arrivalTime', '00:05');
    form().dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(form().querySelector('#editor-error').textContent, '完整填写或清空全部');
    fill('arrivalDayOffset', '0', 'change');
    form().dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.match(form().querySelector('#editor-error').textContent, /到达时间不能早于出发时间/);
    fill('arrivalDayOffset', '1', 'change');
    await submit();
    const rail=server.records()[0];assert.equal(rail.type,'rail');assert.equal(rail.railTrainsets,'CR400AF-0001');
    assert.equal(rail.arrivalDayOffset, 1);
    assert.equal(journeyCalendarDate(rail, 'arrivalDayOffset'), '2026-11-16');
    assert.equal(Object.hasOwn(rail, 'arrivalDate'), false);
    assert.equal(rail.seatClass,'二等座');assert.equal(rail.railStanding,true);assert.equal(rail.seat,'');
    for(const key of ['actualDepartureTime','actualArrivalTime','flightDistance','aircraft','aircraftRegistration','pnr','departureTerminal','boardingTime','orderNumber','gate','price','boardingCode'])assert.equal(rail[key],'',key);
    assert.deepEqual(rail.ticketMarks,[]);assert.equal(Object.hasOwn(rail, 'airline'), false);
    entry('flight').click();await wait(form);
    assert.equal(form().elements.type.value,'flight');
    assert.equal(form().elements.type.disabled,false);
    assert.equal(form().elements.departureDateYear.value,'');
    assert.equal(form().elements.departureDateMonth.value,'');
    assert.equal(form().elements.departureDateDay.value,'');
    assert.equal(form().elements.departureDate.required,true);
    assert.equal(form().elements.departureDateMonth.inputMode,'numeric');
    assert.equal(form().elements.departureDateDay.tagName,'INPUT');
    assert.equal(form().elements.departureTime.required,false);
    assert.equal(form().querySelector('[data-field-source="departureDateYear"]').textContent,'未填写');
    assert.equal(form().querySelector('[data-field-source="departureDate"]').textContent,'未填写');
    fill('flightStopAirport','法兰克福机场');
    fillAll({origin:'PEK',destination:'LHR',service:'CA937',departureDateYear:'2026',departureDateMonth:'x０６a',departureDateDay:'30',seat:'20C',seatClass:'Y'});
    assert.equal(form().elements.departureDateMonth.value,'06');
    const departureHints = () => [...form().querySelectorAll('[data-departure-reference]')].map(hint => hint.textContent);
    for (const [day, time] of [
      ['arrivalDayOffset', 'arrivalTime'],
      ['actualDepartureDayOffset', 'actualDepartureTime'],
      ['actualArrivalDayOffset', 'actualArrivalTime'],
      ['boardingDayOffset', 'boardingTime']
    ]) {
      const control = form().elements[day];
      assert.equal(control.value, '');
      assert.ok(control.closest('.journey-time-pair').contains(form().elements[time]));
      assert.equal(control.getAttribute('aria-describedby'), day + '-hint');
      assert.deepEqual([...control.options].map(option => [option.value, option.textContent]), [
        ['', '未选择'], ['-1', '-1 天'], ['0', '+0 天'], ['1', '+1 天'],
        ...(day === 'boardingDayOffset' ? [] : [['2', '+2 天']])
      ]);
    }
    assert.deepEqual(departureHints(), Array(4).fill('相对计划起飞时间所在日期（2026-06-30）'));
    const expectIncomplete = key => {
      form().dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
      assert.equal(form().querySelector('#editor-error').textContent, '完整填写或清空全部');
      assert.ok(form().elements[key].closest('.field').classList.contains('field-invalid'));
    };
    fill('actualDepartureTime','09:00');
    expectIncomplete('actualDepartureDayOffset');
    fill('actualDepartureTime','');
    fill('arrivalDayOffset','1','change');
    fill('departureDateMonth','05');
    assert.deepEqual(departureHints(), Array(4).fill('相对计划起飞时间所在日期（2026-05-30）'));
    assert.equal(form().elements.arrivalDayOffset.value,'1');
    assert.equal(form().elements.actualArrivalDayOffset.value,'');
    fill('departureDateMonth','06');
    expectIncomplete('arrivalTime');
    fillAll({ arrivalTime: '13:00', boardingDayOffset: '-1', boardingTime: '23:45' });
    await submit();
    const flight=server.records().find(row=>row.type==='flight');
    assert.equal(calendarDate(flight.departureDate),'2026-06-30');
    assert.equal(flight.departureTime,'');
    assert.equal(flight.arrivalDayOffset,1);
    assert.equal(journeyCalendarDate(flight,'arrivalDayOffset'),'2026-07-01');
    assert.equal(Object.hasOwn(flight,'arrivalDate'),false);
    assert.equal(flight.arrivalTime,'13:00');
    assert.equal(flight.boardingDayOffset, -1);
    assert.equal(journeyCalendarDate(flight, 'boardingDayOffset'), '2026-06-29');
    for (const key of ['actualDepartureDayOffset','actualDepartureTime','actualArrivalDayOffset','actualArrivalTime']) assert.equal(flight[key],'');
    assert.equal(flight.flightStop.airport,'FRA');
    assert.equal(flight.fieldSources.flightStop,'manual');
    document.querySelector('[data-action="navigate"][data-page="archive"]').click();
    for(const ticket of server.records()){
      await wait(()=>document.querySelector(`[data-action="view"][data-id="${ticket.id}"]`));
      document.querySelector(`[data-action="view"][data-id="${ticket.id}"]`).click();await wait(()=>document.querySelector('[data-action="edit"]:not(:disabled)'));
      document.querySelector('[data-action="edit"]').click();await wait(form);
      assert.equal(form().elements.type.disabled,true);
      fill('type',ticket.type==='rail'?'flight':'rail','change');assert.equal(form().elements.type.value,ticket.type);
      assert.equal(form().elements.template.value,ticket.template);
      if (ticket.type === 'flight') {
        assert.equal(form().elements.arrivalDayOffset.value,'1');
        assert.equal(form().elements.boardingDayOffset.value,'-1');
        assert.equal(form().elements.actualArrivalDayOffset.value,'');
        assert.deepEqual(departureHints(), Array(4).fill('相对计划起飞时间所在日期（2026-06-30）'));
        const expectSaveError = (field, message) => {
          form().dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
          assert.match(form().querySelector('#editor-error').textContent, message);
          assert.equal(form().elements[field].getAttribute('aria-invalid'), 'true');
          assert.equal(server.records().find(row=>row.id===ticket.id)[field], ticket[field]);
        };
        fillAll({departureTime:'09:00',arrivalDayOffset:'0',arrivalTime:'01:59'});
        expectSaveError('arrivalTime',/计划到达时间不能早于计划起飞时间/);
        fillAll({arrivalDayOffset:'1',arrivalTime:'13:00'});
        fillAll({departureTime:'09:00',actualDepartureDayOffset:'1',actualDepartureTime:'09:01'});
        expectSaveError('actualDepartureTime',/起飞.*超过 24 小时/);
        fill('actualDepartureTime','09:00');
        fillAll({actualArrivalDayOffset:'0',actualArrivalTime:'12:59'});
        expectSaveError('actualArrivalTime',/实际到达时间不能早于实际起飞时间/);
        fillAll({actualArrivalDayOffset:'2',actualArrivalTime:'13:01'});
        expectSaveError('actualArrivalTime',/到达.*超过 24 小时/);
        fillAll({arrivalDayOffset:'',arrivalTime:'',actualArrivalDayOffset:'',actualArrivalTime:''});
      }
      fill('price','123');
      const saved = submit();
      if (ticket.type === 'flight') {
        const review = document.querySelector('dialog[aria-labelledby="flight-time-review-title"]');
        assert.match(review.textContent, /起飞时间相同/);
        review.querySelector('[data-confirm-flight-times]').click();
      }
      await saved;
      assert.equal(server.records().find(row=>row.id===ticket.id).type,ticket.type);
      if (ticket.type === 'flight') {
        const updated = server.records().find(row=>row.id===ticket.id);
        assert.equal(updated.arrivalDayOffset,'');
        assert.equal(updated.arrivalTime,'');
        assert.equal(updated.actualDepartureTime,'09:00');
      }
    }
  }finally{window.dispatchEvent(new window.Event('offline'));dom.window.close();}
});
