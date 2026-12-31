"""LapRewind 03. Run from web with Blender or its Python module."""
from pathlib import Path
from math import pi, cos, sin, copysign
import bpy, bmesh
from mathutils import Vector

root = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
palette = dict(paint=(.94,.021,.014), carbon=(.014,.018,.026), alloy=(.71,.76,.85),
               rubber=(.023,.025,.032), stripe=(1,.74,.04), disc=(.075,.09,.11),
               flap=(.94,.021,.014), visor=(.025,.13,.22))
mats={}
for name,rgb in palette.items():
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*rgb,1)
    m.roughness=.86 if name=='rubber' else .34
    m.metallic=.5 if name in ('alloy','visor') else .08
    mats[name]=m

# Author with X lateral, Y vertical, Z forward; rotate to Blender Z-up on write.
def surface(key,rings,smooth=True,cap=True):
    v,f,flat=parts.setdefault(key,([],[],[]))
    start=len(v)
    n=len(rings[0])
    for row in rings:
        v.extend((x,-z,y) for x,y,z in row)
    if cap:
        flat.extend([len(f),len(f)+1])
        f.extend([list(range(start,start+n)),list(range(len(v)-n,len(v)))])
    for i in range(start,len(v)-n,n):
        for j in range(n):
            a,b=i+j,i+(j+1)%n
            if not smooth: flat.append(len(f))
            f.append((a,b,b+n,a+n))

def power(x,p): return copysign(abs(x)**p,x)
def loft(key,stations,side=1,n=None,axis=False):
    rings=[]
    n=n or seg
    for z,w,y,h,x in stations:
        ring=[]
        for i in range(n):
            a=i*2*pi/n
            u=x+w*power(cos(a),.64)
            v=y+h*power(sin(a),.64)
            ring.append((side*z,v,u) if axis else (side*u,v,z))
        rings.append(ring)
    surface(key,rings)

def box(key,x,y,z,w,h,d):
    surface(key,[[(x+i*w/2,y+j*h/2,t) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
                 for t in (z-d/2,z+d/2)],False)
def rod(key,a,b,r,n=6):
    u=(Vector(b)-Vector(a)).normalized()
    v=u.orthogonal().normalized()*r
    w=u.cross(v)
    surface(key,[[Vector(p)+v*cos(i*2*pi/n)+w*sin(i*2*pi/n) for i in range(n)] for p in (a,b)])
def wheel(key,x,z,profile):
    surface(key,[[(x+t,.39+r*cos(2*pi*i/ws),z+r*sin(2*pi*i/ws)) for i in range(ws)] for t,r in profile])

for lod,(seg,ws) in enumerate([(24,40),(12,20),(6,10),(5,6)]):
    parts={}
    close=lod<2
    club=bpy.data.collections.new(['Hero','Battle','Field','Map'][lod])
    bpy.context.scene.collection.children.link(club)
    loft('paint',[(-2,.14,.38,.16,0),(-1.33,.23,.44,.27,0),(-.65,.4,.46,.34,0),
                  (-.16,.435,.44,.325,0),(.51,.37,.45,.284,0),(1.14,.253,.453,.192,0),
                  (1.81,.177,.365,.13,0),(2.42,.124,.224,.087,0),(2.58,.076,.171,.048,0)])
    loft('paint',[(-1.86,.05,.53,.085,0),(-1.32,.135,.697,.196,0),(-.75,.176,.855,.332,0),
                  (-.515,.205,.971,.348,0),(-.36,.18,1,.284,0),(-.29,.127,1.09,.159,0)])
    box('carbon',0,.117,-.17,1.76,.068,2.54)
    box('carbon',0,.149,2.32,2.05,.058,.415)
    box('paint',0,.839,-2.098,1.82,.075,.357)
    if close:
        box('flap',0,1.219,-2.198,1.76,.048,.36)
        box('carbon',0,.65,-2.075,1.68,.044,.21)
        loft('carbon',[(-2.38,.745,.245,.041,0),(-1.63,.775,.127,.052,0),(-1.3,.79,.12,.042,0)])
        for k in range(-3,4): box('carbon',k*.206,.18,-2.101,.021,.179,.543)
        rod('alloy',(0,.52,-1.75),(0,.52,-2.298),.113,seg)
        rod('carbon',(0,.52,-2.29),(0,.52,-2.305),.094,seg)
        rod('carbon',(0,1.125,-.35),(0,1.125,-.276),.108,seg)
        loft('carbon',[(-.312,.2,.728,.06,0),(.093,.347,.704,.094,0),(.648,.157,.72,.04,0)])
        for name,y,h,z,r in [('alloy',.83,.173,.049,.18),('visor',.876,.075,.113,.17)]:
            loft(name,[(z+r*sin(a),r*cos(a),y,h*cos(a),0) for a in [-1.46,-1.05,-.6,0,.6,1.05,1.46]],n=seg)
        rod('paint',(0,.702,.665),(0,.99,.602),.031)
    else: box('paint',0,1.05,-2.223,1.76,.23,.1)
    for k in (-1,1):
        if lod<3:
            loft('paint',[(-1.494,.065,.315,.083,.334),(-1.09,.196,.328,.14,.446),
                 (-.738,.286,.352,.18,.53),(-.347,.343,.431,.225,.571),(.047,.365,.512,.212,.583),
                 (.261,.326,.537,.175,.574),(.379,.241,.55,.129,.565)],k)
            box('paint',k*.923,1.008,-2.09,.062,.545,.591)
            box('paint',k*1.026,.24,2.31,.044,.282,.54)
        if close:
            loft('carbon',[(.365,.216,.542,.098,.571),(.392,.202,.56,.076,.564)],k,n=12)
            loft('alloy',[(-1.315,.013,.339,.031,.51),(-.736,.021,.39,.047,.812),(-.346,.02,.45,.048,.91),(.047,.016,.54,.037,.947),(.26,.012,.55,.015,.898)],k,n=6)
            for j in range(3):
                loft('carbon' if j!=2 else 'alloy',[(.14,.124,.153+j*.049,.022,2.35-j*.123),
                    (.52,.13,.165+j*.064,.024,2.32-j*.129),(.865,.133,.206+j*.072,.021,2.29-j*.13),
                    (1.012,.106,.189+j*.066,.017,2.31-j*.134)],k,n=8,axis=True)
            rod('carbon',(k*.26,.506,-1.775),(k*.274,.825,-2.1),.048)
            rod('carbon',(k*.286,.623,.59),(k*.563,.78,.575),.016)
            box('paint',k*.57,.789,.575,.213,.08,.116)
            box('visor',k*.57,.788,.514,.185,.061,.013)
            box('alloy',k*.926,1.126,-2.09,.066,.059,.58)
            halo=[(k*.368,.727,-.292),(k*.378,.943,-.145),(k*.359,.994,.136),(k*.235,1,.46),(0,.99,.602)]
            for a,b in zip(halo,halo[1:]):rod('paint',a,b,.043,10)
            if not lod:
                for j in range(6):
                    rod('carbon',(k*.57,.695-.029*j,.032-.082*j),(k*.713,.682-.029*j,.066-.082*j),.016)
                for j in range(3):box('carbon',k*(.818+.031*j),.146+j*.023,-.255,.022,.064,1.567)
        for z,w in [(-1.65,.215),(1.62,.177)]:
            profile=[(-w,.324),(-w+.02,.371),(-w+.062,.388),(w-.062,.388),(w-.02,.371),(w,.324)] if close else [(-w,.39),(w,.39)]
            wheel('rubber',k,z,profile)
            if lod==2:
                rod('carbon',(k*.18,.366,z),(k*.914,.366,z),.038,4)
            if close:
                for height in (.253,.516):
                    for offset in (-.388,.388):
                        rod('carbon',(k*.196,height,z+offset),(k*.924,height,z),.027)
                rod('alloy',(k*.245,.614,z+.13),(k*.856,.272,z),.014)
                out=k*(1+w)
                wheel('disc',out,z,[(0,.223),(k*.012,.234)])
                wheel('alloy',out,z,[(k*.012,.069),(k*.037,.059)])
                for name,r in [('stripe',.302),('paint',.186)]:
                    surface(name,[[(out+k*.016,.39+rr*cos(i*2*pi/ws),z+rr*sin(i*2*pi/ws)) for i in range(ws)] for rr in (r-.011,r+.011)],cap=False)
                rotor='spinFront' if z>0 else 'spinRear'
                mats[rotor]=mats['alloy']
                for j in range(3):
                    a=j*.135
                    rod(rotor,(out+k*.002,.39+.332*cos(a),z+.332*sin(a)),(out+k*.002,.39+.332*cos(a+.085),z+.332*sin(a+.085)),.013)
                if not lod:
                    for j in range(8):
                        a=j*pi/4
                        rod(rotor,(out+k*.018,.39+.079*cos(a),z+.079*sin(a)),(out+k*.018,.39+.169*cos(a+.16),z+.169*sin(a+.16)),.014)
    count=0
    for name,(verts,faces,flat) in parts.items():
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(verts,[],faces)
        bm=bmesh.new();bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        bm.to_mesh(mesh);bm.free()
        flat=set(flat)
        for face in mesh.polygons:
            face.use_smooth=face.index not in flat
            count+=len(face.vertices)-2
        ob=bpy.data.objects.new(f'L{lod}_{name}',mesh)
        club.objects.link(ob)
        mesh.materials.append(mats[name])
    print(club.name,count)
bpy.ops.export_scene.gltf(filepath=str(root.parent/'frontend/public/laprewind03.glb'),export_format='GLB',export_animations=False,export_cameras=False,export_yup=True)
for coll in bpy.data.collections:
    if coll.name!='Hero':coll.hide_viewport=coll.hide_render=True
bpy.ops.wm.save_as_mainfile(filepath=str(root/'LapRewind-03.blend'),compress=True)

