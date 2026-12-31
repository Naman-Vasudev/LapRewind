import * as T from "three";
import paths from "./pitPaths.json";
import type { Race } from "./useRaceStream";

// Local replay coordinates in metres. Shanghai uses OSM ways 107371147
// and 107371138 (© OpenStreetMap contributors, ODbL 1.0). Other paths
// are median OpenF1 trajectories. Bay positions and grades are approximate.
type Path = (typeof paths)[keyof typeof paths];
export function pitPath(m: Race): Path | undefined {
  const path = paths[m.id as keyof typeof paths];
  if (!path || !m.source?.startsWith("OpenF1")) return;
  const [x,y] = path.points[0];
  if (m.track.some(p=>Math.hypot(p[0]-x,p[1]-y)<30)) return path;
}

export function nearLane(path: Path | undefined, x:number, y:number, margin=7) {
  return path?.points.some(p=>(p[0]-x)**2+(p[1]-y)**2 < margin*margin);
}

// Only adjust the rendered elevation. A projected crossing must follow
// the pit direction, so main-straight traffic stays above the Yas underpass.
export function laneHeight(path:Path, pos:T.Vector3, dir:T.Vector3, inPit:boolean) {
  let best = inPit ? 36 : 12;
  let height = pos.y;
  for(let i=1;i<path.points.length;i++){
    const [x,y,z]=path.points[i-1], b=path.points[i];
    const dx=b[0]-x,dy=b[1]-y,u=pos.x-x,v=-pos.z-y;
    if(Math.abs(u)>18 || Math.abs(v)>18) continue;
    const dot=dx*dir.x-dy*dir.z;
    if(!inPit && dot<0.82*Math.hypot(dx,dy)*Math.hypot(dir.x,dir.z))continue;
    const f=T.MathUtils.clamp((u*dx+v*dy)/(dx*dx+dy*dy||1),0,1);
    const distance=(u-f*dx)**2+(v-f*dy)**2;
    if(distance>=best)continue;
    best=distance;
    const weight=inPit?1:1-T.MathUtils.smoothstep(distance,3,12);
    height=T.MathUtils.lerp(pos.y,z+f*(b[2]-z)+.22,weight);
  }
  pos.y=height;
}

export function pitGeometry(m:Race) {
  const path=pitPath(m);
  if(!path)return [];
  const {points,side,bays:[start,end]}=path;
  const last=points.length-1;
  const vertices:number[]=[], colors:number[]=[], indices:number[]=[];
  const normals=points.map((_,i)=>{
    const a=points[Math.max(0,i-1)], b=points[Math.min(last,i+1)];
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)||1;
    return [-side*dy/len,side*dx/len];
  });
  // Batch road, lane paint, wall and garage faces into one static mesh.
  function strip(from:number,to:number,w1:number,w2:number,h1:number,h2:number,color:string){
    const rgb=new T.Color(color);
    for(let i=from;i<=to;i++){
      const [x,y,z]=points[i], [nx,ny]=normals[i];
      const j=vertices.length/3;
      vertices.push(x+w1*nx,z+h1,-y-w1*ny,x+w2*nx,z+h2,-y-w2*ny);
      colors.push(rgb.r,rgb.g,rgb.b,rgb.r,rgb.g,rgb.b);
      if(i<to)indices.push(j,j+1,j+2,j+1,j+3,j+2);
    }
  }
  strip(0,last,-4.6,4.6,.065,.065,"#505868");
  strip(start,end,4.55,13,.065,.065,"#666e7a");
  for(const w of [-4.2,4.05])strip(3,last-3,w,w+.15,.095,.095,"#ffffff");
  strip(start,end,-4.6,-4.6,.07,1.2,"#939ca7");
  strip(start,end,-4.6,-4.1,1.2,1.2,"#f7fafc");
  strip(start,end,-4.1,-4.1,1.2,.07,"#595e6b");
  const teams=[...new Map(m.drivers.map(d=>[d.team,d.color])).values()];
  function cross(i:number,from:number,to:number,bottom:number,top:number,color:string) {
    const [x,y,z]=points[i], [nx,ny]=normals[i];
    const j=vertices.length/3, rgb=new T.Color(color);
    for(const h of [bottom,top])for(const w of [from,to]){
      vertices.push(x+nx*w,z+h,-y-ny*w);
      colors.push(rgb.r,rgb.g,rgb.b);
    }
    indices.push(j,j+1,j+2,j+2,j+1,j+3);
  }
  for(const i of [start,end]){
    cross(i,10,18,.06,4.2,"#495164");
    strip(i,i+1,-4,4,.09,.09,"#e7ebef");
  }
  strip(start,end,10,10,.06,4.2,"#202834");
  strip(start,end,10,18,4.2,4.2,"#697789");
  strip(start,end,18,18,.06,4.2,"#394353");
  for(let j=0;j<teams.length;j++){
    const left=start+Math.round(j*(end-start)/teams.length);
    const right=start+Math.round((j+1)*(end-start)/teams.length);
    strip(left,right,9.95,9.95,3.2,4.15,teams[j]);
    strip(left,right,4.7,4.9,.1,.1,teams[j]);
    cross(left,9.7,10,.07,4.2,"#bac6d1");
    strip(left,left+1,9.86,9.86,.07,3.2,"#465365");
  }
  const g=new T.BufferGeometry();
  g.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
  g.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);
  return [new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))];
}
