import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
// The page for one baked room (made by ../walkthrough.py). Rebuild viewer.js with ../README.md's command.
const META=window.META,{w:W,d:D,h:H,scale:SCALE}=META;
T.ShaderChunk.tonemapping_pars_fragment=T.ShaderChunk.tonemapping_pars_fragment.replace('color = agxDefaultContrastApprox( color );','color = agxDefaultContrastApprox( color ); color = pow( max( color, vec3( 0.0 ) ), vec3( 1.22 ) ); { float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ); color = l + 1.12 * ( color - l ); }');
const SPAN=Math.hypot(W,D,H)/7.1;
const bin=(b)=>Uint8Array.from(atob(b),c=>c.charCodeAt(0));
const el=document.getElementById('view');
const ren=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:!!window.TEST});
ren.toneMapping=T.AgXToneMapping;ren.toneMappingExposure=META.exposure;ren.setPixelRatio(Math.min(devicePixelRatio||1,2));el.appendChild(ren.domElement);
const scene=new T.Scene();scene.background=new T.Color(0xd9d6cf);
const cam=new T.PerspectiveCamera(40,1,.05,60),mirror=new T.PerspectiveCamera();
const orbit=new OrbitControls(cam,ren.domElement);Object.assign(orbit,{enableDamping:true,dampingFactor:.07,minDistance:2,maxDistance:22*SPAN,maxPolarAngle:Math.PI*.495,enablePan:false,autoRotate:!matchMedia('(prefers-reduced-motion: reduce)').matches,autoRotateSpeed:.7});
let mode='house',yaw=0,pitch=0,anim=null;const walls=[],floors=[],ceilings=[];
const poolSize=(w,h)=>{if(poolTarget)poolTarget.setSize(Math.max(16,w>>1),Math.max(16,h>>1))};
const size=()=>{const w=el.clientWidth,h=el.clientHeight,r=Math.min(ren.getPixelRatio(),1.5);ren.setSize(w,h);poolSize(Math.round(w*r),Math.round(h*r));cam.aspect=w/h;cam.updateProjectionMatrix()};
const houseDist=()=>(cam.aspect<1?9.4/Math.max(cam.aspect,.45)*.98:9.8)*SPAN;
// The floor's reflection: the room seen from below the floor, blurred by how matt the floor is.
const pool={tex:{value:null},matrix:{value:new T.Matrix4()},blur:{value:0},on:{value:0}};
let poolTarget=null;
const HARD=META.floor!==undefined&&META.floor<META.soft;
const FROM=new T.Vector3(...(META.from||[0,1,0]));
// Reflections are looked up where they meet the room's walls, floor and ceiling, not at an endless distance.
const BOX='vec3 boxed(vec3 at,vec3 r){vec3 s=max(abs(r),vec3(1e-4))*sign(r+vec3(1e-7));vec3 a=(uHigh-at)/s,b=(uLow-at)/s,m=max(a,b);float t=max(min(min(m.x,m.y),m.z),0.0);return at+r*t-uProbe;}';
const low=new T.Vector3(-W/2,0,-D/2),high=new T.Vector3(W/2,H,D/2);
function patch(m,kind,probe){
  m.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{uLow:{value:low},uHigh:{value:high},uProbe:{value:probe},uFrom:{value:FROM},uPool:pool.tex,uPoolMatrix:pool.matrix,uPoolBlur:pool.blur,uPoolOn:pool.on});
    let f=s.fragmentShader;
    f=f.replace('#include <common>','#include <common>\nuniform vec3 uLow,uHigh,uProbe,uFrom;\n'+(kind==='floor'?'uniform sampler2D uPool;uniform mat4 uPoolMatrix;uniform float uPoolBlur,uPoolOn;\n':'')+BOX);
    f=f.replace('#include <envmap_physical_pars_fragment>',T.ShaderChunk.envmap_physical_pars_fragment.replace(/(vec3 getIBLRadiance[\s\S]*?reflectVec = inverseTransformDirection\( reflectVec, viewMatrix \);)/,'$1\nreflectVec = normalize( boxed( cameraPosition - inverseTransformDirection( vViewPosition, viewMatrix ) * length( vViewPosition ), reflectVec ) );'));
    let maps=T.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );','');
    // The baked light knows the shape of a surface but not its stitching or grain: shade those by where the light comes from.
    maps=maps.replace('irradiance += lightMapIrradiance;','#ifdef USE_NORMALMAP_TANGENTSPACE\n{ vec3 l=normalize((viewMatrix*vec4(uFrom,0.0)).xyz); float a=0.35+0.65*(dot(normal,l)*0.5+0.5), b=0.35+0.65*(dot(nonPerturbedNormal,l)*0.5+0.5); lightMapIrradiance*=clamp(a/b,0.55,1.5); }\n#endif\nirradiance += lightMapIrradiance;');
    maps+='\n#if defined( USE_LIGHTMAP ) && defined( RE_IndirectSpecular )\n radiance *= clamp( sqrt( dot( lightMapTexel.rgb, vec3( 0.333 ) ) * '+(SCALE*1.2).toFixed(2)+' ), 0.0, 1.0 );\n#endif\n';
    if(kind==='floor')maps+='if(uPoolOn>0.5){ vec3 wn=inverseTransformDirection(normal,viewMatrix); vec3 at=cameraPosition - inverseTransformDirection( vViewPosition, viewMatrix ) * length( vViewPosition ); vec4 q=uPoolMatrix*vec4(at,1.0); vec2 u=q.xy/q.w+wn.xz*0.045; float e=uPoolBlur*material.roughness; vec2 r=vec2(0.0045,0.0045)*e; vec3 c=textureLod(uPool,u,e).rgb*0.28; c+=(textureLod(uPool,u+r*vec2(1.0,0.4),e).rgb+textureLod(uPool,u+r*vec2(-1.0,-0.4),e).rgb+textureLod(uPool,u+r*vec2(0.4,-1.0),e).rgb+textureLod(uPool,u+r*vec2(-0.4,1.0),e).rgb)*0.12; c+=(textureLod(uPool,u+r*vec2(2.2,2.2),e).rgb+textureLod(uPool,u+r*vec2(-2.2,2.2),e).rgb+textureLod(uPool,u+r*vec2(2.2,-2.2),e).rgb+textureLod(uPool,u+r*vec2(-2.2,-2.2),e).rgb)*0.06; radiance=c; }\n';
    s.fragmentShader=f.replace('#include <lights_fragment_maps>',maps);
  };
  m.customProgramCacheKey=()=>'room-'+kind;
}
const half=new T.Matrix4().set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1);
/** Draw the room as the floor mirrors it. Costs a second, smaller drawing, so only while the floor can be seen from above. */
function reflectFloor(){
  if(!poolTarget||cam.position.y<=0.02)return;
  const at=cam.position,up=new T.Vector3(0,1,0).applyQuaternion(cam.quaternion),ahead=new T.Vector3(0,0,-1).applyQuaternion(cam.quaternion);
  mirror.position.set(at.x,-at.y,at.z);mirror.up.set(up.x,-up.y,up.z);mirror.lookAt(at.x+ahead.x,-(at.y+ahead.y),at.z+ahead.z);
  mirror.near=cam.near;mirror.far=cam.far;mirror.updateMatrixWorld();mirror.projectionMatrix.copy(cam.projectionMatrix);mirror.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
  pool.matrix.value.copy(half).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
  const shown=floors.map(f=>f.visible);floors.forEach(f=>{f.visible=false});ceilings.forEach(c=>{c.userData.was=c.visible;c.visible=mode==='inside'||c.visible});
  pool.on.value=0;ren.setRenderTarget(poolTarget);ren.clear();ren.render(scene,mirror);ren.setRenderTarget(null);pool.on.value=1;
  floors.forEach((f,i)=>{f.visible=shown[i]});ceilings.forEach(c=>{c.visible=c.userData.was});
}
const draw=()=>{reflectFloor();ren.render(scene,cam)};
/** A soft view outside: pale sky down to hazy greenery, bright like a real window in a photograph. */
function outside(){
  const c=document.createElement('canvas');c.width=8;c.height=256;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,0,256);
  g.addColorStop(0,'#dfeaf5');g.addColorStop(.5,'#f4f7f8');g.addColorStop(.68,'#eef1ea');g.addColorStop(.8,'#cdd6c0');g.addColorStop(1,'#b3c0a2');x.fillStyle=g;x.fillRect(0,0,8,256);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;
}
async function start(){
  const cib=self.createImageBitmap;self.createImageBitmap=undefined;/* load textures through <img> so the page's security policy allows it */const gp=new GLTFLoader().parseAsync(bin(window.ROOM).buffer,'');self.createImageBitmap=cib;const gltf=await gp;const texs={};
  await Promise.all(Object.entries(window.LM).map(async([k,b])=>{const bmp=await createImageBitmap(new Blob([bin(b)],{type:'image/webp'}));const t=new T.Texture(bmp);t.flipY=false;t.colorSpace=T.SRGBColorSpace;t.channel=1;t.needsUpdate=true;texs[k]=t}));
  const meshes=[],plain=new Set(META.plain),sky=new Set(META.sky),glass=new Set(META.glass),named={};gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o=>{if(o.isMesh)meshes.push(o);if(o.name)named[o.userData.name||o.name]=o});
  const rimPaint=new T.MeshBasicMaterial({color:0xf3f1ec,toneMapped:false}),view=outside(),skyPaint=new T.ShaderMaterial({uniforms:{t:{value:view},low:{value:0},high:{value:H},glow:{value:1}},side:T.DoubleSide,vertexShader:'varying float y;void main(){vec4 p=modelMatrix*vec4(position,1.0);y=p.y;gl_Position=projectionMatrix*viewMatrix*p;}',fragmentShader:'uniform sampler2D t;uniform float low,high,glow;varying float y;void main(){gl_FragColor=vec4(texture2D(t,vec2(.5,clamp((y-low)/(high-low),0.,1.))).rgb*glow,1.0);\n#include <colorspace_fragment>\n}'});
  const lit=[],middle=new T.Vector3(META.stand[0]*.3,H*.52,META.stand[1]*.3);
  for(const o of meshes){
    let k=o.name;const known=n=>texs[n]||plain.has(n)||sky.has(n)||glass.has(n);
    if(!known(k)&&o.parent&&known(o.parent.name))k=o.parent.name;
    if(plain.has(k)){o.material=rimPaint;continue}
    if(sky.has(k)){const b=new T.Box3().setFromObject(o),u=skyPaint.uniforms;o.material=skyPaint.clone();/* a window in a slope looks up: sky only */const up=(META.up||[]).includes(k)?b.max.y-b.min.y:0;Object.assign(o.material.uniforms,{t:u.t,glow:u.glow,low:{value:b.min.y-.15-up*1.6},high:{value:b.max.y+.3}});continue}
    if(glass.has(k)){o.material=new T.MeshPhysicalMaterial({color:0xe8f1f2,roughness:.05,transparent:true,opacity:.22,side:T.DoubleSide});lit.push(o);continue}
    const shell=/^(wall|floor|ceiling|slope)/.test(k);
    o.material=o.material.clone();const m=o.material;m.lightMap=texs[k]||null;m.lightMapIntensity=Math.PI*SCALE;m.side=shell?T.FrontSide:T.DoubleSide;m.emissiveIntensity=0;
    for(const t of[m.map,m.normalMap,m.roughnessMap])if(t)t.anisotropy=ren.capabilities.getMaxAnisotropy();
    if(k==='floor'){if(HARD)m.roughness*=Math.min(1,.44/Math.max(META.floor,.05));floors.push(o)}if(k==='ceiling')ceilings.push(o);
    o.userData.shell=shell&&k!=='floor';o.userData.piece=/^item/.test(k)?k:null;
    const probe=o.userData.piece?new T.Box3().setFromObject(o).getCenter(new T.Vector3()):middle;o.userData.probe=probe;
    patch(m,k==='floor'&&HARD?'floor':'plain',probe);lit.push(o);
  }
  scene.add(gltf.scene);
  for(const w of META.walls)walls.push({n:[w.n[0],0,w.n[1]],p:w.p,o:w.o.map(n=>named[n]).filter(Boolean)});
  for(const w of META.roof||[])walls.push({n:w.n,p:w.p,o:w.o.map(n=>named[n]).filter(Boolean)});
  // reflections come from the room itself
  // A window is far brighter than the room, and has to be in the reflections too.
  const rt=new T.WebGLCubeRenderTarget(256,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter}),cc=new T.CubeCamera(.05,30,rt),pm=new T.PMREMGenerator(ren);
  const tm=ren.toneMapping;ren.toneMapping=T.NoToneMapping;skyPaint.uniforms.glow.value=5/META.exposure;
  const seen=(at,hidden)=>{cc.position.copy(at);hidden.forEach(o=>{o.visible=false});cc.update(ren,scene);hidden.forEach(o=>{o.visible=true});return pm.fromCubemap(rt.texture).texture};
  const env=seen(middle,[]),pieces=new Map();
  for(const o of lit)if(o.userData.piece){const p=pieces.get(o.userData.piece)||[];p.push(o);pieces.set(o.userData.piece,p)}
  // The biggest pieces each get the reflections of their own spot in the room; the rest share the room's.
  const bulk=p=>new T.Box3().setFromObject(p[0]).getSize(new T.Vector3()).length();
  const own=new Map([...pieces].sort((a,b)=>bulk(b[1])-bulk(a[1])).slice(0,8).map(([k,p])=>[k,seen(p[0].userData.probe,p)]));
  ren.toneMapping=tm;skyPaint.uniforms.glow.value=1;
  for(const o of lit){const mine=own.get(o.userData.piece);if(!mine&&o.userData.probe)o.userData.probe.copy(middle);o.material.envMap=mine||env;o.material.envMapIntensity=o.userData.shell?.6:1;o.material.needsUpdate=true}
  if(HARD&&floors.length){poolTarget=new T.WebGLRenderTarget(16,16,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter,samples:0});pool.tex.value=poolTarget.texture;pool.blur.value=5.5}
  size();go('house',true);document.body.classList.add('ready');later(5000);if(framed)parent.postMessage({ready:true},'*');ren.setAnimationLoop(window.TEST?null:frame);
}
const cull=()=>{for(const w of walls){const v=mode==='inside'||cam.position.x*w.n[0]+cam.position.y*w.n[1]+cam.position.z*w.n[2]>w.p;w.o.forEach(o=>{o.visible=v})}for(const c of ceilings)c.visible=cam.position.y<H};
const look=()=>{cam.rotation.set(pitch,yaw,0,'YXZ')};
const corner=i=>{const sx=[1,-1,-1,1][i],sz=[1,1,-1,-1][i],L=Math.hypot(W,D),b=cam.aspect<1?3.4:1.95;return{p:new T.Vector3(sx*(W/2+b*W/L),Math.min(1.28,H*.55),sz*(D/2+b*D/L)),t:new T.Vector3(0,1.22,0)}};
function go(m,now){
  const from={p:cam.position.clone(),q:cam.quaternion.clone(),f:cam.fov};let p,t,f=40;
  if(m==='house'){const a=.62,d=houseDist();p=new T.Vector3(Math.sin(a)*d*.72,d*.68,Math.cos(a)*d*.72);t=new T.Vector3(0,.7,0)}
  else if(m==='inside'){p=new T.Vector3(META.stand[0],1.5,META.stand[1]);t=new T.Vector3(META.look[0],1.1,META.look[1]);f=cam.aspect<1?72:58}
  else{const c=corner(+m.slice(1));p=c.p;t=c.t;f=cam.aspect<1?56:50}
  const probe=new T.PerspectiveCamera();probe.position.copy(p);probe.lookAt(t);const to={p,q:probe.quaternion.clone(),f};
  mode=m;orbit.enabled=false;document.querySelectorAll('button[data-m]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.m===m));
  document.getElementById('hint').textContent=m==='inside'?'Drag to look round. Tap the floor to walk there.':m==='house'?'Drag to spin. Pinch or scroll to zoom.':'Drag to look round. Scroll or pinch to zoom.';
  const end=()=>{cam.position.copy(p);cam.quaternion.copy(to.q);cam.fov=f;cam.updateProjectionMatrix();if(m==='house'){orbit.target.copy(t);orbit.enabled=true;orbit.update()}else{orbit.autoRotate=false;const e=new T.Euler().setFromQuaternion(to.q,'YXZ');yaw=e.y;pitch=e.x;look()}anim=null};
  if(now||matchMedia('(prefers-reduced-motion: reduce)').matches){end();return}
  const t0=performance.now();anim=n=>{let k=Math.min(1,(n-t0)/1100);const s=k*k*(3-2*k);cam.position.lerpVectors(from.p,p,s);cam.quaternion.slerpQuaternions(from.q,to.q,s);cam.fov=from.f+(f-from.f)*s;cam.updateProjectionMatrix();if(k>=1)end()};
}
/** The nearest place to a spot on the floor where somebody can stand clear of the walls. */
function standing(at){
  const boxes=META.clear||[[-W/2,-D/2,W/2,D/2]],free=(x,z)=>[-.3,.3].every(i=>[-.3,.3].every(j=>boxes.some(b=>x+i>=b[0]&&x+i<=b[2]&&z+j>=b[1]&&z+j<=b[3])));
  for(let r=0;r<2;r+=.1)for(let k=0;k<16;k++){const x=at.x+r*Math.cos(k*Math.PI/8),z=at.z+r*Math.sin(k*Math.PI/8);if(free(x,z))return new T.Vector3(x,1.5,z)}
  return new T.Vector3(META.stand[0],1.5,META.stand[1]);
}
function walk(e){
  const r=ren.domElement.getBoundingClientRect(),v=new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),rc=new T.Raycaster();rc.setFromCamera(v,cam);const h=rc.intersectObjects(scene.children,true).filter(x=>x.object.visible)[0];
  if(!h||!floors.includes(h.object))return;const a=cam.position.clone(),b=standing(h.point),t0=performance.now();
  anim=n=>{const k=Math.min(1,(n-t0)/800),s=k*k*(3-2*k);cam.position.lerpVectors(a,b,s);if(k>=1)anim=null};
}
const pts=new Map();let moved=0,pinch=0;const c=ren.domElement;c.style.touchAction='none';
c.addEventListener('pointerdown',e=>{orbit.autoRotate=false;if(mode==='house')return;c.setPointerCapture(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);moved=0});
c.addEventListener('pointermove',e=>{if(!pts.has(e.pointerId)||mode==='house'||anim)return;const o=pts.get(e.pointerId),dx=e.clientX-o[0],dy=e.clientY-o[1];pts.set(e.pointerId,[e.clientX,e.clientY]);
  if(pts.size===2){const[a,b]=[...pts.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(pinch)zoom(pinch/d);pinch=d;moved=99;return}
  moved+=Math.abs(dx)+Math.abs(dy);const s=cam.fov/50*.0032;yaw+=dx*s;pitch=T.MathUtils.clamp(pitch+dy*s,-1.35,1.35);look()});
const up=e=>{if(!pts.delete(e.pointerId))return;pinch=0;if(mode==='inside'&&moved<6&&e.type==='pointerup')walk(e)};c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);
const zoom=k=>{cam.fov=T.MathUtils.clamp(cam.fov*k,14,78);cam.updateProjectionMatrix()};
c.addEventListener('wheel',e=>{if(mode==='house')return;e.preventDefault();zoom(Math.exp(e.deltaY*.001))},{passive:false});
document.querySelectorAll('button[data-m]').forEach(b=>b.onclick=()=>go(b.dataset.m));addEventListener('resize',()=>{size()});
// A device that cannot keep up gets fewer pixels, then no floor reflection, rather than a jerky room.
let last=0,slow=0,eased=0;
function pace(n){
  const took=n-last;last=n;if(took>500||eased>1)return;slow=took>45?slow+1:Math.max(0,slow-1);
  if(slow>40){slow=0;if(eased++===0)ren.setPixelRatio(1);else{poolTarget?.dispose();poolTarget=null;pool.on.value=0}size()}
}
function frame(n){pace(n);if(anim)anim(n);else if(mode==='house')orbit.update();cull();draw()}
// The bar of views tucks itself away, leaving its label; pointing at, tapping or tabbing to the label brings it back.
const bar=document.getElementById('views'),label=document.getElementById('more');let tuck=0,opened=0;label.tabIndex=-1;
const later=(wait=3000)=>{clearTimeout(tuck);tuck=setTimeout(()=>bar.matches(':hover')||label.matches(':hover')||bar.querySelector(':focus-visible')?later():tucked(true),wait)};
function tucked(on){if(!on&&document.body.classList.contains('tucked'))opened=performance.now();const inside=bar.contains(document.activeElement);document.body.classList.toggle('tucked',on);if(on&&inside)label.focus({preventScroll:true});label.setAttribute('aria-expanded',String(!on));label.tabIndex=on?0:-1;if(!on)later()}
label.onclick=e=>{tucked(false);if(!e.detail)bar.querySelector('button').focus()};
label.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')tucked(false)});
c.addEventListener('pointerdown',()=>tucked(true));
// The label stays underneath, unseen, so that a mouse resting on the very edge keeps the bar open.
// The bar opens under the pointer, so a click meant for the label must not also choose a view.
bar.addEventListener('click',e=>{if(e.detail&&performance.now()-opened<400)e.stopPropagation();later()},true);

// Pictures to keep. The studio asks for them by message; a downloaded copy of this page has its own button.
const VIEWS=[['house','Whole room'],['inside','Inside'],['c0','Corner 1'],['c1','Corner 2'],['c2','Corner 3'],['c3','Corner 4']];
const BIG=Math.min(matchMedia('(pointer:coarse)').matches?2560:3840,ren.capabilities.maxTextureSize);
function photograph(w,h,quality){
  const a=cam.aspect,r=ren.getPixelRatio();ren.setPixelRatio(1);ren.setSize(w,h,false);poolSize(w,h);cam.aspect=w/h;cam.updateProjectionMatrix();cull();draw();
  const shot=new Promise((ok,no)=>ren.domElement.toBlob(b=>b?ok(b):no(Error('This device could not save the picture.')),'image/jpeg',quality));
  ren.setPixelRatio(r);cam.aspect=a;size();cull();draw();return shot;
}
const thisView=()=>{const a=cam.aspect;return a>=1?photograph(BIG,Math.round(BIG/a),.93):photograph(Math.round(BIG*a),BIG,.93)};
async function allViews(){
  const was={m:mode,p:cam.position.clone(),q:cam.quaternion.clone(),f:cam.fov,t:orbit.target.clone(),yaw,pitch,spin:orbit.autoRotate},shots=[],a=cam.aspect;
  ren.setAnimationLoop(null);
  try{for(const[m,name]of VIEWS){cam.aspect=16/9;go(m,true);shots.push({name,blob:await photograph(BIG,Math.round(BIG*9/16),.92)})}}
  finally{cam.aspect=a;go(was.m,true);cam.position.copy(was.p);cam.quaternion.copy(was.q);cam.fov=was.f;cam.updateProjectionMatrix();yaw=was.yaw;pitch=was.pitch;orbit.target.copy(was.t);orbit.autoRotate=was.spin;if(!window.TEST)ren.setAnimationLoop(frame)}
  return shots;
}
const framed=window.parent!==window;
addEventListener('message',async e=>{
  if(!framed||e.source!==window.parent||!document.body.classList.contains('ready'))return;const ask=e.data&&e.data.picture;
  try{
    if(ask==='view')parent.postMessage({picture:ask,shots:[{name:'',blob:await thisView()}]},'*');
    else if(ask==='all')parent.postMessage({picture:ask,shots:await allViews()},'*');
    else if(ask==='thumb')parent.postMessage({picture:ask,shots:[{name:'',blob:await photograph(480,320,.8)}]},'*');
  }catch(err){parent.postMessage({picture:ask,error:err.message},'*')}
});
if(!framed){const b=document.createElement('button');b.textContent='Save picture';b.onclick=async()=>{const u=URL.createObjectURL(await thisView()),l=document.createElement('a');l.href=u;l.download=document.title+'.jpg';l.click();setTimeout(()=>URL.revokeObjectURL(u),30000)};document.querySelector('nav').append(b)}
window.SHOT=(m)=>{size();go(m,true);cull();draw();return ren.domElement.toDataURL('image/jpeg',.92)};
start().catch(e=>{document.getElementById('hint').textContent='This browser could not open the 3D view: '+e.message;document.body.classList.add('ready');console.error(e)});
