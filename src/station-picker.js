import { searchStations } from './places.js';
import { bindSuggestionPicker } from './airport-picker.js';
import { escape as e } from './html.js';
import { searchKtxStations } from './ktx-rail.js';

export function bindStationPicker(input,onChoose,{ ktx = false } = {}) {
  return bindSuggestionPicker(input,onChoose,{
    search:ktx ? searchKtxStations : searchStations,label:'匹配火车站',
    empty:ktx ? '未找到京釜高速线车站' : '未找到匹配车站，可继续手动填写',
    renderOption:place=>`<span class="airport-option-name"><strong>${e(place.name)}</strong><small>${e(ktx ? place.korean + ' · ' + place.english : place.city)}</small></span>`
  });
}
