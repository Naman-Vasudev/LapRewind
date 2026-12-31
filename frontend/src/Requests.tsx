import { useState, useEffect, useRef } from "react";
import type { Race } from "./useRaceStream";

type Option = { id: string; title: string; circuit: string; session:number };
type Counts = Record<string, number>;
const key = "laprewind.ballot";
const choice = "laprewind.request";
async function counts(options?: RequestInit): Promise<Counts> {
  const r = await fetch("/community/votes", options);
  if (!r.ok || !r.headers.get("Content-Type")?.includes("application/json"))
    throw Error();
  return r.json();
}
export function Requests({year="",open}:{year?:string;open?:(race:Race)=>void}) {
  const voting = !open;
  const [deadline,estimate]=useState(0);
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    if(!deadline)return;
    const timer=setInterval(()=>tick(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[deadline]);
  const seconds=Math.max(0,Math.ceil((deadline-now)/1000));
  const [season,changeSeason]=useState(year);
  const [progress,report]=useState("");
  const worker=useRef<Worker|null>(null);
  function cancel(){
    worker.current?.terminate();
    worker.current=null;
    estimate(0);
    report("");
  }
  useEffect(()=>()=>worker.current?.terminate(),[]);
  function prepare(){
    const race=races.find(r=>r.id===selected);
    if(!open || !race || worker.current)return;
    say("");
    report("Loading race data · Estimating time remaining…");
    const job=new Worker(new URL("./prepare.js",import.meta.url),{type:"module"});
    worker.current=job;
    job.onerror=()=>{cancel();say("Could not start the importer. Please retry.")};
    job.onmessage=({data})=>{
      if(job!==worker.current)return;
      if(data.progress){
        const time=Date.now();
        tick(time);
        estimate(data.remaining?time+data.remaining*1000:0);
        return report(data.progress);
      }
      cancel();
      if(data.error)return say(data.error);
      history.replaceState(null,"","?race="+race.id);
      open(data.race);
    };
    job.postMessage(race);
  }
  const [races, list] = useState<Option[]>([]),
    [totals, set] = useState<Counts>({});
  const [selected, select] = useState(""),
    [current, choose] = useState("");
  const [busy, wait] = useState(true),
    [message, say] = useState(""),
    [attempt, retry] = useState(0),
    [ready, enable] = useState(false);
  useEffect(() => {
    let active = true;
    wait(true);
    say("");
    Promise.all([
      fetch("/requests.json").then((r) => r.json() as Promise<Option[]>),
      voting ? counts() : Promise.resolve({}),
    ])
      .then(([options, result]) => {
        if (!active) return;
        let last="";
        try { if(voting)last=localStorage.getItem(choice)||"" } catch {}
        const saved = options.some((r) => r.id === last) ? last : "";
        list(options);
        set(result);
        choose(saved);
        if(!year && saved)changeSeason(saved.slice(0,4));
        select(saved.startsWith(year)?saved:"");
        enable(true);
      })
      .catch(() => {
        if (active)
          say(
            voting?"Voting is temporarily unavailable. Please retry.":"Could not load the race list. Please retry.",
          );
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const matches = races.filter((r) =>
    r.id.startsWith(season),
  );
  const ranked = races
    .filter((r) => totals[r.id] > 0)
    .sort((a, b) => totals[b.id] - totals[a.id]);
  async function submit() {
    wait(true);
    say("");
    try {
      const voter = localStorage.getItem(key) || crypto.randomUUID();
      localStorage.setItem(key, voter);
      const updated = await counts({
        method: "POST",
        headers: {
          "X-LapRewind": "library",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ voter, race: selected }),
      });
      localStorage.setItem(choice, selected);
      choose(selected);
      set(updated);
      say("Thanks! Your vote has been counted.");
    } catch {
      say("Could not confirm your vote. Please try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="requestPanel">
      <h1>{voting?"Vote for the next instant replay":"On-demand replays"}</h1>
      <p>
        {voting?"Help choose which race gets instant playback next. Voting only records your pick.":"First-time setup takes several minutes. Keep this page open while your device downloads the race. The replay opens automatically when ready."}
      </p>
      <div className="pollGrid">
        <article>
          <h2>{voting?"Your vote":"Choose a race"}</h2>
          {ready ? (
            <>
              {<select aria-label="Choose season" value={season} disabled={busy||!!progress} onChange={e=>{changeSeason(e.target.value);select("");say("")}}>
                <option value="">Choose a year</option>
                {[...new Set(races.map(r=>r.id.slice(0,4)))].map(y=><option key={y}>{y}</option>)}
              </select>}
              <select
                aria-label="Choose a Grand Prix"
                value={matches.some(r=>r.id===selected)?selected:""}
                disabled={busy||!!progress||!season}
                onChange={(e) => {
                  select(e.target.value);
                  say("");
                }}
              >
                <option value="" disabled>
                  {matches.length ? "Choose a race" : "No matching races"}
                </option>
                {season && matches.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
              {!voting && (progress ? <><p role="status">{progress}</p>
              {deadline>0 && <p>{seconds ? "Estimated time left · "+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0") : "Taking longer than estimated… Still downloading."}</p>}
              <button onClick={cancel}>Cancel</button></> :
              <button className="voteAction" disabled={busy||!season||!matches.some(r=>r.id===selected)} onClick={prepare}>Prepare replay</button>)}
              {voting && <button
                className="voteAction"
                disabled={busy || !season || !matches.some(r=>r.id===selected) || current === selected}
                onClick={submit}
              >
                {busy ? "Saving…" : current ? "Change vote" : "Cast vote"}
              </button>}
              {current && (
                <p>
                  Your pick{" "}
                  <strong>{races.find((r) => r.id === current)?.title}</strong>
                </p>
              )}
            </>
          ) : busy ? (
            <p>Loading races…</p>
          ) : (
            <button onClick={() => retry(attempt + 1)}>Retry</button>
          )}
          <p role="status">{message}</p>
          {voting && <p>One vote per browser. You can change it anytime.</p>}
        </article>
        {voting && <article>
          <h2>Most requested</h2>
          {ready && !ranked.length && <p>No votes yet. Make the first pick.</p>}
          {ranked.map((r) => (
            <div className="voteRow" key={r.id}>
              <span>{r.title}</span>
              <b>
                {totals[r.id]} {totals[r.id] === 1 ? "vote" : "votes"}
              </b>
              <i
                style={{
                  width: (100 * totals[r.id]) / totals[ranked[0].id] + "%",
                }}
              />
            </div>
          ))}
        </article>}
      </div>
    </div>
  );
}
