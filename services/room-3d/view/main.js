import * as T from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
const W=4.6,D=4.8,H=2.5,SCALE=window.LM_SCALE;
T.ShaderChunk.tonemapping_pars_fragment=T.ShaderChunk.tonemapping_pars_fragment.replace('color = agxDefaultContrastApprox( color );','color = agxDefaultContrastApprox( color ); color = pow( max( color, vec3( 0.0 ) ), vec3( 1.22 ) ); { float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ); color = l + 1.12 * ( color - l ); }');
const bin=(b)=>Uint8Array.from(atob(b),c=>c.charCodeAt(0));
const el=document.getElementById('view');
const ren=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:!!window.TEST});
ren.toneMapping=T.AgXToneMapping;ren.toneMappingExposure=1.5;ren.setPixelRatio(Math.min(devicePixelRatio||1,2));el.appendChild(ren.domElement);
const scene=new T.Scene();scene.background=new T.Color(0xd9d6cf);
const cam=new T.PerspectiveCamera(40,1,.05,60);
const orbit=new OrbitControls(cam,ren.domElement);Object.assign(orbit,{enableDamping:true,dampingFactor:.07,minDistance:2,maxDistance:22,maxPolarAngle:Math.PI*.495,enablePan:false,autoRotate:!matchMedia('(prefers-reduced-motion: reduce)').matches,autoRotateSpeed:.7});
let mode='house',yaw=0,pitch=0,anim=null,floor=null,ceiling=null;const walls=[];
const size=()=>{const w=el.clientWidth,h=el.clientHeight;ren.setSize(w,h);cam.aspect=w/h;cam.updateProjectionMatrix()};
const houseDist=()=>cam.aspect<1?9.4/Math.max(cam.aspect,.45)*.98:9.8;
function patch(m){
  m.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <lights_fragment_maps>',T.ShaderChunk.lights_fragment_maps
    .replace('iblIrradiance += getIBLIrradiance( geometryNormal );','')
    +'\n#if defined( USE_LIGHTMAP ) && defined( RE_IndirectSpecular )\n radiance *= clamp( sqrt( dot( lightMapTexel.rgb, vec3( 0.333 ) ) * '+(SCALE*1.2).toFixed(2)+' ), 0.0, 1.0 );\n#endif\n')};
}
async function start(){
  const cib=self.createImageBitmap;self.createImageBitmap=undefined;/* load textures through <img> so the page's security policy allows it */const gp=new GLTFLoader().parseAsync(bin(window.ROOM).buffer,'');self.createImageBitmap=cib;const gltf=await gp;const texs={};
  await Promise.all(Object.entries(window.LM).map(async([k,b])=>{const bmp=await createImageBitmap(new Blob([bin(b)],{type:'image/webp'}));const t=new T.Texture(bmp);t.flipY=false;t.colorSpace=T.SRGBColorSpace;t.channel=1;t.needsUpdate=true;texs[k]=t}));
  const meshes=[];gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o=>{if(o.isMesh)meshes.push(o)});
  for(const o of meshes){
    let k=o.name;if(!texs[k]&&o.parent&&texs[o.parent.name])k=o.parent.name;
    const shell=/^(wall|floor|ceiling)/.test(k);
    o.material=o.material.clone();const m=o.material;m.lightMap=texs[k];m.lightMapIntensity=Math.PI*SCALE;m.side=shell?T.FrontSide:T.DoubleSide;m.emissiveIntensity=0;
    if(m.map)m.map.anisotropy=8;if(k==='floor'){m.roughness=.42;floor=o}if(k==='ceiling')ceiling=o;patch(m);
  }
  scene.add(gltf.scene);
  const skin=new T.MeshBasicMaterial({color:0xf3f1ec,toneMapped:false}),edge=new T.MeshBasicMaterial({color:0xc4c0b7,toneMapped:false}),t=.1,g=.003;
  const box=(w,h,d,x,y,z)=>{const b=new T.Mesh(new T.BoxGeometry(w,h,d),[edge,edge,skin,edge,edge,edge]);b.position.set(x,y,z);scene.add(b);return b};
  box(W+2*t,.12,D+2*t,0,-.06-g,0);
  const find=n=>meshes.find(o=>o.name===n||o.parent?.name===n);
  walls.push({n:new T.Vector3(0,0,1),p:-D/2,ax:'z',s:1,o:[find('wall_n'),box(W+2*t,H,t,0,H/2,-D/2-t/2-g)]},{ax:'z',p:D/2,s:-1,o:[find('wall_s'),box(W+2*t,H,t,0,H/2,D/2+t/2+g)]},
             {ax:'x',p:-W/2,s:1,o:[find('wall_w'),box(t,H,D+2*t,-W/2-t/2-g,H/2,0)]},{ax:'x',p:W/2,s:-1,o:[find('wall_e'),box(t,H,D+2*t,W/2+t/2+g,H/2,0)]});
  // reflections come from the room itself
  const rt=new T.WebGLCubeRenderTarget(256,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter}),cc=new T.CubeCamera(.05,30,rt);cc.position.set(0,1.3,.2);
  const tm=ren.toneMapping;ren.toneMapping=T.NoToneMapping;cc.update(ren,scene);ren.toneMapping=tm;
  const pm=new T.PMREMGenerator(ren);const env=pm.fromCubemap(rt.texture).texture;
  for(const o of meshes){o.material.envMap=env;o.material.envMapIntensity=/^(wall|ceil)/.test(o.name)?.22:1.5;o.material.needsUpdate=true}
  size();go('house',true);document.body.classList.add('ready');ren.setAnimationLoop(window.TEST?null:frame);
}
const cull=()=>{for(const w of walls){const v=(cam.position[w.ax]-w.p)*w.s>0;w.o.forEach(o=>o&&(o.visible=v))}if(ceiling)ceiling.visible=cam.position.y<H};
const look=()=>{cam.rotation.set(pitch,yaw,0,'YXZ')};
const corner=i=>{const sx=[1,-1,-1,1][i],sz=[1,1,-1,-1][i],L=Math.hypot(W,D),b=cam.aspect<1?3.4:1.95;return{p:new T.Vector3(sx*(W/2+b*W/L),1.28,sz*(D/2+b*D/L)),t:new T.Vector3(0,1.22,0)}};
function go(m,now){
  const from={p:cam.position.clone(),q:cam.quaternion.clone(),f:cam.fov};let p,t,f=40;
  if(m==='house'){const a=.62,d=houseDist();p=new T.Vector3(Math.sin(a)*d*.72,d*.68,Math.cos(a)*d*.72);t=new T.Vector3(0,.7,0)}
  else if(m==='inside'){p=new T.Vector3(.35,1.5,1.55);t=new T.Vector3(-.55,1.15,-1.6);f=cam.aspect<1?72:58}
  else{const c=corner(+m.slice(1));p=c.p;t=c.t;f=cam.aspect<1?56:50}
  const probe=new T.PerspectiveCamera();probe.position.copy(p);probe.lookAt(t);const to={p,q:probe.quaternion.clone(),f};
  mode=m;orbit.enabled=false;document.querySelectorAll('button[data-m]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.m===m));
  document.getElementById('hint').textContent=m==='inside'?'Drag to look round. Tap the floor to walk there.':m==='house'?'Drag to spin. Pinch or scroll to zoom.':'Drag to look round. Scroll or pinch to zoom.';
  const end=()=>{cam.position.copy(p);cam.quaternion.copy(to.q);cam.fov=f;cam.updateProjectionMatrix();if(m==='house'){orbit.target.copy(t);orbit.enabled=true;orbit.update()}else{orbit.autoRotate=false;const e=new T.Euler().setFromQuaternion(to.q,'YXZ');yaw=e.y;pitch=e.x;look()}anim=null};
  if(now||matchMedia('(prefers-reduced-motion: reduce)').matches){end();return}
  const t0=performance.now();anim=n=>{let k=Math.min(1,(n-t0)/1100);const s=k*k*(3-2*k);cam.position.lerpVectors(from.p,p,s);cam.quaternion.slerpQuaternions(from.q,to.q,s);cam.fov=from.f+(f-from.f)*s;cam.updateProjectionMatrix();if(k>=1)end()};
}
function walk(e){
  const r=ren.domElement.getBoundingClientRect(),v=new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),rc=new T.Raycaster();rc.setFromCamera(v,cam);const h=rc.intersectObjects(scene.children,true).filter(x=>x.object.visible)[0];
  if(!h||h.object!==floor)return;const a=cam.position.clone(),b=new T.Vector3(T.MathUtils.clamp(h.point.x,-W/2+.35,W/2-.35),1.5,T.MathUtils.clamp(h.point.z,-D/2+.35,D/2-.35)),t0=performance.now();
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
function frame(n){if(anim)anim(n);else if(mode==='house')orbit.update();cull();ren.render(scene,cam)}
window.SHOT=(m)=>{size();go(m,true);cull();ren.render(scene,cam);return ren.domElement.toDataURL('image/jpeg',.92)};
start().catch(e=>{document.getElementById('hint').textContent='This browser could not open the 3D view: '+e.message;document.body.classList.add('ready');console.error(e)});
