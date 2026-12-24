import { LATER, type TipId } from './tips';

/** A later one-time tip: it asks for nothing and leaves the game playable. */
export function LaterTip({ id, onDismiss }: { id: TipId; onDismiss: () => void }) {
  return (
    <div className="coach-tip" data-tip={id} role="status">
      <div>
        <p className="coach-en">{LATER[id].en}</p>
        <p className="coach-hi" lang="hi">{LATER[id].hi}</p>
      </div>
      <button type="button" onClick={onDismiss}>Got it</button>
    </div>
  );
}
