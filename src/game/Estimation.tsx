import { estimationDelta, rankEntries, type Entry } from "./leaderboard";
import { formatTime } from "./rules";

export function AccuracyBoard({ list }: { list: Entry[] }) {
  return <div className="mt-4 overflow-x-auto">
    <p className="font-mono text-lg text-muted-foreground">Estimation accuracy · lowest |Predicted − Actual| wins. Ties keep the earlier run first. Optional advancements add bonus points.</p>
    <table className="mt-2 w-full font-mono text-lg">
      <thead className="text-muted-foreground"><tr><th className="text-left">#</th><th className="text-left">Name</th><th>Predicted</th><th>Actual</th><th>Delta</th><th>Bonus points</th></tr></thead>
      <tbody>{rankEntries(list).map((e, i) => <tr key={`${e.at}-${i}`}><td>{i + 1}</td><td>{e.name}</td><td className="text-center">{formatTime(e.estimateMs)}</td><td className="text-center">{formatTime(e.timeMs)}</td><td className="text-center text-primary">{formatTime(estimationDelta(e))}</td><td className="text-center">{e.bonusPoints ?? 0}</td></tr>)}</tbody>
    </table>
  </div>;
}

export function PredictionInput({ value, onChange, onEnter }: { value: string; onChange: (value: string) => void; onEnter?: () => void }) {
  return <div className="mt-3 font-mono">
    <h2 className="mb-2 text-xl text-primary">Time estimation and leaderboard</h2>
    <label htmlFor="predicted-time" className="text-xl">Predicted completion time (minutes:seconds, seconds in steps of 5)</label>
    <input id="predicted-time" type="text" inputMode="text" placeholder="3:45" maxLength={6} value={value} onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && onEnter) { e.preventDefault(); onEnter(); } }} className="mt-1 w-full border-2 border-panel-edge bg-hud px-3 py-2 text-xl" />
    <p className="mt-1 text-lg text-muted-foreground">Review the objectives, then predict your time. Lower |Predicted − Actual| ranks higher.</p>
  </div>;
}