// Run archive downloads and resampling off the render thread.
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
let nextRequest=0
async function download(session,endpoint,driver){
  const url=new URL("https://api.openf1.org/v1/"+endpoint)
  url.searchParams.set("session_key",session)
  if(driver)url.searchParams.set("driver_number",driver)
  for(let attempt=0;attempt<4;attempt++){
    await pause(Math.max(0,nextRequest-Date.now()))
    nextRequest=Date.now()+2100
    const response=await fetch(url,{signal:AbortSignal.timeout(90000)})
    if(response.ok)return response.json()
    if(response.status===404)return []
    if(response.status!==429 && response.status<500)break
    await pause(Math.max(5*(attempt+1),Number(response.headers.get("Retry-After"))||0)*1000)
  }
  throw Error("OpenF1 could not provide "+endpoint+". Try again later.")
}
function cursor(rows){
  let index=0
  return time=>{
    while(index+1<rows.length && rows[index+1].t<=time)index++
    return [rows[index],rows[index+1]]
  }
}
function interpolate([a,b],time,key){
  if(!b||time<=a.t)return a[key]||0
  return (a[key]||0)+((b[key]||0)-(a[key]||0))*(time-a.t)/(b.t-a.t)
}
const xyz=(pair,t)=>["x","y","z"].map(k=>Math.round(interpolate(pair,t,k))/10)
async function prepare({session,title,id}){
  const cache=await caches.open("laprewind-v1")
  const root="/local-replay/race/"+id+"/"
  const saved=await cache.match(root+"manifest")
  if(saved)return saved.json()
  const begin=Date.now()
  const read=(name,n)=>download(session,name,n)
  const laps=(await read("laps")).filter(l=>l.date_start).sort((a,b)=>Date.parse(a.date_start)-Date.parse(b.date_start))
  const start=Date.parse(laps.find(l=>l.lap_number===1)?.date_start)
  const seconds=date=>(Date.parse(date)-start)/1000
  for(const l of laps)l.t=seconds(l.date_start)
  const complete=laps.filter(l=>l.lap_duration>0)
  const duration=Math.max(...complete.map(l=>l.t+l.lap_duration))
  if(!Number.isFinite(duration)||duration<=0)throw Error("Lap timing is incomplete for this race.")
  const total=Math.max(...complete.map(l=>l.lap_number))
  const ticks=Math.ceil(duration*4)
  const roster=await read("drivers")
  const stints=await read("stints")
  const positions=await read("position")
  const intervals=await read("intervals").catch(()=>[])
  const pits=await read("pit").catch(()=>[])
  const results=await read("session_result").catch(()=>[])
  const controls=await read("race_control").catch(()=>[])
  const weather=(await read("weather").catch(()=>[])).map(w=>[seconds(w.date),w.air_temperature,w.track_temperature,+w.rainfall])
  const events=[[0,"flag","GREEN"]]
  for(const c of controls){
    const t=seconds(c.date)
    if(t<0||t>duration)continue
    events.push([t,"control",c.message||""])
    if(c.flag && c.scope==="Track")events.push([t,"flag",c.flag])
  }
  const drivers=[],inactive=[],channels=[]
  let track=[],best=Infinity
  const timed=rows=>rows.map(r=>({...r,t:seconds(r.date)})).sort((a,b)=>a.t-b.t)
  for(const [index,d] of roster.entries()){
    const n=d.driver_number
    const remaining=Math.ceil((Date.now()-begin)/(7+index*2)*(roster.length-index)*2/1000)
    postMessage({progress:"Downloading car "+(index+1)+" of "+roster.length,remaining})
    const own=r=>r.driver_number===n
    const result=results.find(own)
    const driver={code:d.name_acronym||String(n),name:d.full_name,team:d.team_name||"Unknown",color:"#"+(d.team_colour||"999999"),place:result?.position,points:result?.points,status:result?.dnf?"Retired":result?.dsq?"DSQ":result?.dns?"DNS":"Finished"}
    const runs=laps.filter(l=>own(l)&&l.lap_number<=total)
    if(!runs.length){inactive.push({...driver,status:result?.dns?"DNS":"No data"});continue}
    const loc=timed(await read("location",n)).filter(p=>p.x||p.y)
    const car=timed(await read("car_data",n))
    if(!loc.length||!car.length){inactive.push({...driver,status:"No data"});continue}
    const last=runs.at(-1)
    driver.lastTime=Math.min(duration,last.lap_duration?last.t+last.lap_duration:Math.min(loc.at(-1).t,car.findLast(c=>c.speed>3&&c.t<=duration)?.t??duration))
    driver.completed=result?.number_of_laps??last.lap_number-(last.lap_duration?0:1)
    if(!last.lap_duration&&!result)driver.status="Retired"
    for(const lap of runs){
      if(!(lap.lap_duration>30&&lap.lap_duration<best)||lap.is_pit_out_lap)continue
      const sample=cursor(loc)
      const path=Array.from({length:1000},(_,i)=>{
        const t=lap.t+lap.lap_duration*i/1000
        return xyz(sample(t),t)
      })
      if(path.some(([x,y],i)=>Math.hypot(x-path[(i+1)%1000][0],y-path[(i+1)%1000][1])>100))continue
      best=lap.lap_duration
      track=path
    }
    const locationAt=cursor(loc),carAt=cursor(car),lapAt=cursor(runs),positionAt=cursor(timed(positions.filter(own)))
    const tyres=stints.filter(own).sort((a,b)=>a.lap_start-b.lap_start)
    const gapsAt=cursor(timed(intervals.filter(own)))
    const stops=timed(pits.filter(own)).map(s=>({...s,start:s.t-(s.lane_duration||s.pit_duration||0)}))
      .filter(s=>s.start>=0 && s.start<s.t)
    for(const s of stops)events.push([s.start,"pit",driver.code+" PIT IN"],[s.t,"pit",driver.code+" PIT OUT"])
    const data=new Float32Array(ticks*19)
    for(let k=0;k<ticks;k++){
      const t=k/4,[lap,next]=lapAt(t),pair=carAt(t),c=pair[0],num=lap.lap_number
      const stint=tyres.findLast(s=>s.lap_start<=num)
      const fraction=Math.max(0,Math.min(.999,(t-lap.t)/Math.max(1,lap.lap_duration||((next?.t??duration)-lap.t))))
      const gap=gapsAt(t)[0]
      const inPit=stops.some(s=>s.start<=t && t<s.t)
      data.set([...xyz(locationAt(t),t),num-1+fraction,...["speed","rpm","throttle"].map(key=>Math.round(interpolate(pair,t,key))),Number(c.brake>0),c.n_gear||0,c.drs||0,Math.max(0,["","SOFT","MEDIUM","HARD","INTERMEDIATE","WET"].indexOf(stint?.compound)),stint?num-stint.lap_start+1+(stint.tyre_age_at_start||0):0,stint?.stint_number||0,Number(inPit),stops.filter(s=>s.t<=t).length,Number(t<=driver.lastTime),positionAt(t)[0]?.position||driver.place||index+1,gap?.interval??NaN,gap?.gap_to_leader??NaN],k*19)
    }
    channels.push(data)
    drivers.push(driver)
  }
  if(!track.length||!drivers.length)throw Error("OpenF1 has no usable racing line for this race.")
  const normals=track.map((_,i)=>{
    const a=track[(i+999)%1000],b=track[(i+1)%1000]
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy)||1
    return [-dy/length,dx/length,0]
  })
  const chunkCount=Math.ceil(ticks/160)
  postMessage({progress:"Saving replay on this device…"})
  for(let i=0;i<chunkCount;i++){
    const frames=[]
    for(let k=i*160;k<Math.min(ticks,(i+1)*160);k++)
      frames.push(channels.map(data=>Array.from(data.subarray(k*19,k*19+19))))
    await cache.put(root+"chunk/"+i,Response.json(frames))
  }
  events.sort((a,b)=>a[0]-b[0])
  const race={id,title,drivers,inactive,weather,events,track,normals,drsZones:[],duration,ticks,tickRate:4,chunkSize:40,chunkCount,laps:total}
  await cache.put(root+"manifest",Response.json(race))
  return race
}
self.onmessage=async({data})=>{
  try{postMessage({race:await prepare(data)})}
  catch(e){postMessage({error:e.name==="QuotaExceededError"?"Free some device storage and retry.":e.message+" Please retry."})}
}
