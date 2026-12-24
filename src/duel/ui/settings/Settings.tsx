import { useEffect, useState } from 'react';
import type { DuelNet, Platform } from '../../platform/types';
import { readSettings, SETTINGS_KEY, type DuelSettings } from '../../settings';
import type { Nav } from '../dates';
import { Sheet } from '../game/Sheet';
import { RenameSheet } from '../ranks/RenameSheet';
import { useNet } from '../ranks/WeekCard';
import { BackBar } from './BackBar';

/** Game settings (UI-DESIGN §3.6). No board style (the user dropped Ivory, 5 Nov). */
export function Settings({ platform, nav, back }: { platform: Platform; nav: Nav; back: () => void }) {
  const [settings, setSettings] = useState(() => readSettings(platform.storage.get(SETTINGS_KEY)));
  const change = (patch: Partial<DuelSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    platform.storage.set(SETTINGS_KEY, next);
    platform.sound.enabled = next.sound;
    platform.haptics.enabled = next.vibration;
  };
  const go = (path: string) => (e: React.MouseEvent) => { e.preventDefault(); nav(path); };
  useNet(platform.net);
  const [renaming, setRenaming] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  // After a delete the row that opened the sheet is gone, so focus goes to the name row instead.
  const [forgot, setForgot] = useState(false);
  useEffect(() => {
    if (forgot) document.getElementById('set-name')?.focus();
  }, [forgot]);
  const name = platform.net.player()?.name;
  return (
    <div className="duel-page duel-guide" id="duel-settings">
      <BackBar title="Settings" back={back} />
      <h2 className="set-label">Play</h2>
      <div className="page-card set-list">
        <label className="set-row">
          <span><b>Sound</b><small>Taps, chimes and the wax seal</small></span>
          <input type="checkbox" role="switch" id="set-sound" checked={settings.sound} onChange={(e) => change({ sound: e.target.checked })} />
        </label>
        <label className="set-row">
          <span><b>Vibration</b><small>A light buzz as tiles land</small></span>
          <input type="checkbox" role="switch" id="set-vibration" checked={settings.vibration} onChange={(e) => change({ vibration: e.target.checked })} />
        </label>
        <div className="set-row">
          <span><b>Motion</b><small>Follows your phone’s reduced-motion setting</small></span>
        </div>
      </div>
      <h2 className="set-label">You</h2>
      <div className="page-card set-list">
        {name
          ? <button type="button" className="set-row" id="set-name" onClick={() => setRenaming(true)}><span><b>Name on the leaderboard</b><small>{name}</small></span><i aria-hidden="true">›</i></button>
          : <div className="set-row" id="set-name" tabIndex={-1}><span><b>Name on the leaderboard</b><small>You’ll get one after your first finished game</small></span></div>}
        {name && <button type="button" className="set-row" id="set-forget" onClick={() => setForgetting(true)}><span><b>Delete my leaderboard record</b></span><i aria-hidden="true">›</i></button>}
      </div>
      <h2 className="set-label">Help</h2>
      <div className="page-card set-list">
        <a className="set-row" href="/play/how" onClick={go('/play/how')}>
          <span><b>How to play</b><small>Rules, scoring and the help tools</small></span><i aria-hidden="true">›</i>
        </a>
        <a className="set-row" href="/play/game/today?guide=1" onClick={go('/play/game/today?guide=1')}>
          <span><b>Replay the first-game guide</b><small>The tips from your first duel</small></span><i aria-hidden="true">›</i>
        </a>
        <div className="set-row">
          <span><b>Credits</b><small>Clue pictures: Twemoji, <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener noreferrer" target="_blank">CC BY 4.0</a>. Sounds: Kenney, CC0</small></span>
        </div>
      </div>
      <p className="set-note">Your games, streak and hints are kept on this device, and your name and scores go to Panna’s server for the leaderboard. Clearing the browser’s data starts you afresh, unless you have a backup (Back up in Panna’s ⋯ menu). Your leaderboard record stays on Panna’s server until you delete it above.</p>
      {renaming && name && <RenameSheet net={platform.net} current={name} onClose={() => setRenaming(false)} />}
      {forgetting && <ForgetSheet net={platform.net} onClose={() => setForgetting(false)} onDone={() => { setForgetting(false); setForgot(true); }} />}
    </div>
  );
}

/**
 * Play's account deletion: the server's record of this player goes; what's on the device stays. Keep has the focus.
 * Once Delete is on its way it can't be called back, so until the answer comes nothing here offers to: Keep, Escape and
 * a tap outside wait. The buttons are aria-disabled, not disabled, so the focus stays on Delete, inside the sheet.
 */
function ForgetSheet({ net, onClose, onDone }: { net: DuelNet; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const forget = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const result = await net.forget();
    setBusy(false);
    if (result.ok) onDone();
    else setFailed(true);
  };
  const keep = () => { if (!busy) onClose(); };
  return (
    <Sheet focus="#forget-keep" onClose={keep}>
      {(titleId) => (
        <div className="rename" id="duel-forget">
          <h3 id={titleId}>Delete your leaderboard record?</h3>
          <p>This removes your name, scores and games from Panna’s server. Your streak and hints on this device stay.</p>
          <p className="rename-err" id="forget-err" role="alert">{failed ? 'Couldn’t reach Panna. Try again when you’re online.' : ''}</p>
          <button type="button" className="bigbtn pri" id="forget-yes" aria-disabled={busy} onClick={() => void forget()}>{busy ? 'Deleting…' : 'Delete'}</button>
          <button type="button" className="bigbtn sec" id="forget-keep" aria-disabled={busy} onClick={keep}>Keep</button>
        </div>
      )}
    </Sheet>
  );
}
