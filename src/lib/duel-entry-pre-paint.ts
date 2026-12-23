// D1, the way into the Duel (src/lib/duel-entry.ts): what both sides of the navigation share, and the script /play's head
// runs before its first frame. Plain strings, so the server layout can import them.

/** sessionStorage: Today asked for a transition into the Duel ({ level, at, tiles: the tiles' [width, height] or null }). */
export const DUEL_ENTRY_KEY = 'panna_duel_entry';
/** The <style> that opts a page into a cross-document View Transition: on each side, for this one navigation. */
export const DUEL_ENTRY_STYLE = 'panna-duel-entry';
export const DUEL_ENTRY_OPT_IN = '@view-transition { navigation: auto; }';
/** A request older than this was for a navigation that never happened: it is ignored. */
export const DUEL_ENTRY_FRESH_MS = 10000;

/**
 * On the Duel home only, and only when Today asked just now (and Motion isn't Off here): opts this page in, and when it is
 * revealed with a transition, holds Today's picture (data-vt-hold, motion.css) and leaves the transition on
 * window.__pannaDuelEntry for landDuelEntry. Everything comes off when the transition ends. Self-contained ES5; the
 * request is read once and removed on any page.
 */
export const DUEL_ENTRY_PRE_PAINT = `(function(){try{
var k=${JSON.stringify(DUEL_ENTRY_KEY)},f=JSON.parse(sessionStorage.getItem(k)||'null');
if(!f)return;
sessionStorage.removeItem(k);
var d=document.documentElement;
if(!/^\\/play\\/?$/.test(location.pathname)||!(Date.now()-f.at<${DUEL_ENTRY_FRESH_MS})||d.getAttribute('data-motion')==='off')return;
var s=document.createElement('style');s.id=${JSON.stringify(DUEL_ENTRY_STYLE)};s.textContent=${JSON.stringify(DUEL_ENTRY_OPT_IN)};
document.head.appendChild(s);
addEventListener('pagereveal',function(e){
var t=e.viewTransition;
if(!t){s.remove();return;}
var w=window.__pannaDuelEntry={vt:t,level:f.level,tiles:f.tiles,at:performance.now()};
d.setAttribute('data-vt','duel');d.setAttribute('data-vt-hold','');
var end=function(){if(window.__pannaDuelEntry===w)window.__pannaDuelEntry=null;d.removeAttribute('data-vt');d.removeAttribute('data-vt-hold');s.remove();};
t.finished.then(end,end);
},{once:true});
}catch(e){}})();`;
