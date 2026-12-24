// The first visit's head script, run on every page before first paint. The rule is isFirstVisit's (first-visit.ts), and
// never for a crawler. For a newcomer it marks <html>:
//   data-first-look   on a word's own address: its card is open, so the search box is lit above it (first-look.css)
//   data-first-visit  on the front page: Today stays hidden until the app has swapped to the book
// and on the front page it asks for the day's word at once, so the word is usually there when the app wakes up.
// A module of its own, for the layout only: the app reads what it leaves (window.__pannaFirstWord), and must not import
// the word list with it.
import { CRAWLER, LAUNCH_PARAMS, READER_KEYS, VISITED_KEY } from './first-visit';
import { FIRST_WORD_DAY, WORDS_OF_THE_DAY } from './word-of-day';

// The day is the reader's own, counted as in wordOfDayIndex (word-of-day.ts); scripts/test-offers.ts compares the two.
export const FIRST_VISIT_PRE_PAINT = `(function(){try{
var home=location.pathname==='/';
if(!home&&location.pathname.slice(0,6)!=='/word/'||${CRAWLER}.test(navigator.userAgent))return;
var q=new URLSearchParams(location.search),p=${JSON.stringify(LAUNCH_PARAMS)};
for(var j=0;j<p.length;j++)if(q.has(p[j]))return;
var s=localStorage;if(s.getItem(${JSON.stringify(VISITED_KEY)})!==null)return;
var k=${JSON.stringify(READER_KEYS)};
for(var i=0;i<k.length;i++){var v=s.getItem(k[i]);if(v!==null&&!(k[i]==='panna_saved_words'&&v==='[]'))return;}
document.documentElement.setAttribute(home?'data-first-visit':'data-first-look','1');if(!home)return;
var d=new Date(),n=${WORDS_OF_THE_DAY.length},w=Math.round((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-${Date.parse(`${FIRST_WORD_DAY}T00:00:00Z`)})/864e5)%n;if(w<0)w+=n;
var f={};f.promise=fetch('/api/first-word/'+w).then(function(r){return r.ok?r.json():null}).then(function(a){return f.value=a},function(){return f.value=null});
window.__pannaFirstWord=f;
}catch(e){}})();`;
