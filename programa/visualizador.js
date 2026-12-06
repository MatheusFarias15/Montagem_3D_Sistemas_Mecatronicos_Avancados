/* Controle de reprodução das amostras aprovadas e das duas vistas CAD. */
const data = JSON.parse(document.getElementById('dados').textContent);
const $ = id => document.getElementById(id);
const canvas = $('scene');
const fmt = new Intl.NumberFormat('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1});
const state = {mode:'iso', config:data.selected, time:0, playing:false,
               az:-.28,el:.63,zoom:1,grip:0,gripMotion:null,sample:false,labels:true,capture:false};
const modes = ['iso','planta','garra'];
let prevStatus = '';
let prevLog = '';

for (const config of data.layout.configuracoes) {
  const opt=document.createElement('option');
  opt.value=config.id;
  opt.textContent=`${config.id} · ${config.nome}`;
  $('config').append(opt);
}
$('config').value=state.config;

function upperBound(sequence,t) {
  let lo=0,hi=sequence.length;
  while (lo<hi) {
    const mid=(lo+hi) >>> 1;
    if (sequence[mid][0] <= t+1e-7) lo=mid+1; else hi=mid;
  }
  return Math.max(lo-1,0);
}

function frameAt(run,t) {
  const i=upperBound(run.frames,t);
  const left=run.frames[i], right=run.frames[Math.min(i+1,run.frames.length-1)];
  if (left===right || right[0]-left[0]<1e-6) return left;
  const u=(t-left[0])/(right[0]-left[0]);
  const part = left[2] && right[2] ? V.lerp(left[2],right[2],u) : left[2];
  return [t,V.lerp(left[1],right[1],u),part,...left.slice(3)];
}

function fitCanvas() {
  const dims=canvas.getBoundingClientRect();
  const pixels=state.capture ? 1 : Math.min(devicePixelRatio,1.8);
  const w=Math.round(dims.width*pixels), h=Math.round(dims.height*pixels);
  if (canvas.width!==w || canvas.height!==h) {
    canvas.width=w;
    canvas.height=h;
  }
}

function shadow(view,corners) {
  const ctx=view.ctx;
  ctx.beginPath();
  for (const [i,point] of corners.entries()) {
    const [x,y] = view.project(point);
    if(i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
  }
  ctx.closePath();
  ctx.fillStyle='rgba(4,15,22,.27)';
  ctx.fill();
}

function renderCell(plan,config,frame) {
  const w=canvas.width,h=canvas.height, {layout,points}=data;
  const scale=plan ? Math.min(w/1.85,h/1.93) : Math.min(w/1.84,h/1.445)*state.zoom;
  const view=plan ? new Orthographic(canvas,-Math.PI/2,Math.PI/2,[.08,-.02,0],scale)
    : new Orthographic(canvas,state.az,state.el,[.20,-.07,-.18],scale);
  view.background(plan);
  const z=plan ? 0 : layout.piso-.002;
  for (let x=-9;x<=12;x++) {
    view.wire([[x*.1,-1.12,z],[x*.1,.90,z]],plan ? '#c9d9dc' : '#365061',1);
  }
  for (let y=-11;y<=9;y++) {
    view.wire([[-.90,y*.1,z],[1.2,y*.1,z]],plan ? '#c9d9dc' : '#365061',1);
  }
  if (!plan) for(const [,a,b] of layout.obstaculos.slice(0,5)) {
    shadow(view,[[a[0]-.05,a[1]-.018,z],[b[0]+.04,a[1]-.018,z],[b[0]+.04,b[1]+.055,z],[a[0]-.05,b[1]+.055,z]]);
  }
  view.mesh(cellGeometry(layout,points,config.base,frame,plan));
  if (!state.labels) return;
  const unit=Math.min(w,h)/600;
  if (plan) {
    const [bx,by]=config.base;
    const rim = Array.from({length:101},(_,i) => [bx+.85*Math.cos(i*Math.PI/50),by+.85*Math.sin(i*Math.PI/50),0]);
    view.wire(rim,'#607b87',2,[7,7]);
    view.label([bx-.79,.30,0],'R 850 mm · nominal',{dx:-7,size:16*unit});
    const [x1,y1]=points.P1,[x2,y2]=points.P2,[x4,y4]=points.P4;
    view.arrow([x1,-.85,.08],[x1,y1-.065,.08],'#c9fff1',2.6);
    view.arrow([.31,-.52,.1],[.52,-.28,.1],'#236859',2.4);
    view.arrow([.60,-.21,.1],[.55,.14,.1],'#236859',2.4);
    view.arrow([.56,-.18,.1],[.28,.42,.1],'#984618',2.4);
    view.label([x1,y1,.10],'P1 · coleta',{dx:-.14*scale,dy:5,anchor:'right',size:16*unit});
    view.label([x2,y2,.10],'P2 · inspeção',{dx:.15*scale,dy:2,anchor:'left',size:16*unit});
    view.label([.74,.29,.08],'P3 · 2 × 3',{dx:.04*scale,dy:-2,anchor:'left',size:16*unit});
    view.label([x4,y4,.10],'P4 · refugo',{dx:-.14*scale,dy:-1,anchor:'right',size:16*unit});
    view.label([bx,by,0],'Base UR5e',{dx:-.15*scale,anchor:'right',size:16*unit});
    view.label([.52,.405,.13],'140 mm em X · 100 mm em Y',{dy:-7,size:13*unit,accent:true});
    view.arrow([-.66,-.70,0],[-.46,-.70,0],'#345268',2);
    view.arrow([-.66,-.70,0],[-.66,-.50,0],'#345268',2);
    view.label([-.46,-.70,0],'+X',{dx:15,size:14*unit});
    view.label([-.66,-.50,0],'+Y',{dy:-12,size:14*unit});
    view.wire([[.65,-.72,0],[.85,-.72,0]],'#264758',3);
    view.label([.75,-.72,0],'200 mm',{dy:16,size:14*unit});
  } else {
    view.label(points.P1,'P1 · esteira',{dark:true,dx:-22*unit,dy:38*unit,leg:true,anchor:'center',size:17*unit});
    view.label(points.P2,'P2 · inspeção',{dark:true,dx:36*unit,dy:38*unit,leg:true,anchor:'left',size:17*unit});
    view.label(points['P3.2'],'P3 · palete',{dark:true,dx:35*unit,dy:56*unit,leg:true,anchor:'left',size:17*unit});
    view.label(points.P4,'P4 · refugo',{dark:true,dx:47*unit,dy:16*unit,leg:true,anchor:'left',size:17*unit});
  }
}

function renderGrip() {
  const w=canvas.width,h=canvas.height;
  const scale=Math.min(w/.330,h/.171)*state.zoom;
  const view=new Orthographic(canvas,state.az,state.el,[.018,0,.040],scale);
  view.background(true);
  view.mesh(gripGeometry(state.grip,state.sample));
  if (!state.labels) return;
  const u=Math.min(w,h)/640;
  const label=(p,text,options) => view.label(V.mul(p,.001),text,{leg:true,size:19*u,...options});
  label([-57+state.grip,1,55],'Mordente + TPU',{dx:-50*u,dy:-52*u,anchor:'right'});
  label([134,1,34],'NEMA 16',{dx:15*u,dy:-77*u,anchor:'center'});
  label([0,0,18],'T8 · 2 mm/volta',{dx:-9*u,dy:84*u,anchor:'center'});
  label([-76,22,30],'Fim de curso',{dx:-39*u,dy:61*u,anchor:'right'});
  label([23,-20,18],'Guias Ø8 mm',{dx:74*u,dy:53*u,anchor:'left'});
  view.arrow([-.067,.002,.073],[-.037,.002,.073],'#087162',2.4);
  view.arrow([.067,.002,.073],[.037,.002,.073],'#087162',2.4);
  view.label([0,0,.083],'30 mm por mordente',{dy:-11*u,size:18*u,accent:true});
}

function updateSide(entries,events) {
  const statusStamp=JSON.stringify(entries);
  if (statusStamp!==prevStatus) {
    $('status').replaceChildren(...entries.flatMap(([label,value,tone]) => {
      const dt=document.createElement('dt');dt.textContent=label;
      const dd=document.createElement('dd');dd.textContent=value;dd.className=tone||'';
      return [dt,dd];
    }));
    prevStatus=statusStamp;
  }
  const logStamp=JSON.stringify(events);
  if (logStamp!==prevLog) {
    $('log').replaceChildren(...events.map(([time,name,message]) => {
      const row=document.createElement('li');
      const detail=document.createElement('span');
      row.textContent=typeof time==='number' ? `${fmt.format(time)} s · ${name}` : name;
      detail.textContent=message;
      row.append(detail);
      return row;
    }));
    prevLog=logStamp;
  }
}

function render() {
  fitCanvas();
  if (state.mode==='garra') {
    renderGrip();
    if (!state.capture) {
      $('travel').value=state.grip;
      $('millimeters').value=`${fmt.format(state.grip)} mm`;
      const status=state.gripMotion ? 'Em movimento' : state.sample && state.grip>=5 ? 'Pega virtual' : 'Em repouso';
      updateSide([['Curso por mordente',`${fmt.format(state.grip)} mm`],['Abertura',`${fmt.format(90-2*state.grip)} mm`],
                  ['Comando',status,state.sample && state.grip>=5 ? 'good' : '']],
                 [[null,'Material de contato','Almofadas em TPU. O fuso tem trechos de rosca oposta.'],
                  [null,'Fechamento a vazio','30 mm por mordente em 3,80 s no perfil de pulsos.'],
                  [null,'Pega simulada','A peça de 80 mm toca as faces quando cada mordente percorre 5 mm.']]);
    }
    return;
  }
  const run=data.runs[state.config];
  const config=data.layout.configuracoes.find(item=>item.id===state.config);
  const f=frameAt(run,state.time);
  renderCell(state.mode==='planta',config,f);
  if (!state.capture) {
    $('time').max=run.duration;
    $('time').value=state.time;
    $('clock').value=`${fmt.format(state.time)} s`;
    const outcome=f[6]===null ? '—' : f[6] ? '1 · OK' : '0 · NOK';
    const index=upperBound(run.events,state.time);
    updateSide([['DI0 · presença',f[5]],['DI1 · inspeção',outcome,f[6]===0?'warn':f[6]===1?'good':''],
                ['DO0 · vácuo',f[7]],['P3 · palete',`${f[3]} / 6`,'good'],['P4 · refugo',f[4],'warn']],
               run.events.slice(Math.max(0,index-6),index+1).reverse());
  }
}

function setMode(mode) {
  state.mode=mode;
  state.zoom=1;
  [state.az,state.el]=mode==='garra' ? [-1.15,.55] : [-.28,.63];
  for(const name of modes) $(name).setAttribute('aria-pressed',String(name===mode));
  $('cellActions').hidden=mode==='garra';
  $('gripActions').hidden=mode!=='garra';
  $('statusTitle').textContent=mode==='garra' ? 'Estado da garra' : 'Sinais da célula';
  $('logTitle').textContent=mode==='garra' ? 'Acionamento' : 'Eventos';
  $('hint').textContent=mode==='garra'
    ? 'Arraste para girar a montagem. Use Simular pega para visualizar o contato com uma peça de 80 mm.'
    : mode==='planta' ? 'Projeção superior em escala. As setas indicam o fluxo e o círculo representa o alcance nominal.'
    : 'Arraste para girar a célula ou use a roda do mouse para aproximar. O lote inclui ausência de peça, rotas OK e NOK e bloqueio ao completar o palete.';
  togglePlay(false);
  render();
}

function togglePlay(on) {
  state.playing=on;
  $('play').textContent=on?'Pausar':'Reproduzir';
}

function reset() { state.time=0;togglePlay(false);render(); }
for (const mode of modes) $(mode).addEventListener('click',()=>setMode(mode));
$('play').addEventListener('click',()=> {
  if (state.time>=data.runs[state.config].duration) state.time=0;
  togglePlay(!state.playing);
});
$('reset').addEventListener('click',reset);
$('config').addEventListener('change',event=>{state.config=event.target.value;reset();});
$('time').addEventListener('input',event=>{state.time=Number(event.target.value);togglePlay(false);render();});
$('travel').addEventListener('input',event=>{state.gripMotion=null;state.sample=false;state.grip=Number(event.target.value);render();});

function gripTo(target,showPart) {
  const start=showPart ? 0 : state.grip;
  state.grip=start;
  state.sample=showPart;
  const distance=Math.abs(target-start);
  if (distance===0) { state.gripMotion=null;render();return; }
  const a=12.5;
  const tr=Math.min(.8,Math.sqrt(distance/a));
  const vmax=a*tr;
  const duration=distance/vmax+tr;
  state.gripMotion={start,target,distance,tr,a,vmax,duration,t0:performance.now()};
}
$('openGrip').addEventListener('click',()=>gripTo(0,false));
$('closeGrip').addEventListener('click',()=>gripTo(30,false));
$('holdGrip').addEventListener('click',()=>gripTo(5,true));

let dragging;
canvas.addEventListener('pointerdown',e=>{
  if (state.mode==='planta') return;
  dragging=[e.clientX,e.clientY];
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove',e=>{
  if (!dragging) return;
  state.az-=(e.clientX-dragging[0])*.009;
  state.el=Math.max(.12,Math.min(1.48,state.el+(e.clientY-dragging[1])*.008));
  dragging=[e.clientX,e.clientY];
  render();
});
for (const eventName of ['pointerup','pointercancel','lostpointercapture']) {
  canvas.addEventListener(eventName,()=>{dragging=null;});
}
canvas.addEventListener('wheel',e=>{
  if (state.mode==='planta') return;
  e.preventDefault();
  state.zoom=Math.max(.60,Math.min(2.5,state.zoom*Math.exp(-e.deltaY*.001)));
  render();
},{passive:false});
new ResizeObserver(render).observe(canvas);

let previous=performance.now();
function animate(now) {
  const dt=Math.min(.05,(now-previous)/1000);
  previous=now;
  if (state.playing) {
    const duration=data.runs[state.config].duration;
    state.time=Math.min(duration,state.time+dt*Number($('speed').value));
    if (state.time>=duration) togglePlay(false);
    render();
  }
  if (state.mode==='garra' && state.gripMotion) {
    const m=state.gripMotion;
    const t=Math.min(m.duration,(now-m.t0)/1000);
    const gone=t<m.tr ? .5*m.a*t*t : t>m.duration-m.tr
      ? m.distance-.5*m.a*(m.duration-t)**2 : m.vmax*t-.5*m.vmax*m.tr;
    state.grip=m.start+(m.target-m.start)*gone/m.distance;
    if (t===m.duration) state.gripMotion=null;
    render();
  }
  requestAnimationFrame(animate);
}
window.montagem={
  capturar(mode,t=0,opts={}) {
    state.capture=true;document.body.classList.add('capture');
    setMode(mode);
    state.time=t;
    state.grip=opts.curso??0;
    state.sample=opts.peca??false;
    state.labels=opts.rotulos??true;
    state.az=opts.az??state.az;
    state.el=opts.el??state.el;
    state.zoom=opts.zoom??1;
    render();
  },
  get dados(){return data;}
};
render();
requestAnimationFrame(animate);
