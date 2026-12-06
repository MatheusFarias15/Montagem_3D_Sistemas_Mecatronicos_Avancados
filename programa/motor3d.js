/* Geometria em metros e projeção ortográfica. Compartilhada pela visualização e pelo CAD de importação. */
const V = {
  add: (a, b) => a.map((x, i) => x + b[i]),
  sub: (a, b) => a.map((x, i) => x - b[i]),
  mul: (a, k) => a.map(x => x * k),
  dot: (a, b) => a.reduce((s, x, i) => s + x * b[i], 0),
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(...a),
  unit: a => V.mul(a, 1 / (Math.hypot(...a) || 1)),
  lerp: (a, b, u) => a.map((x, i) => x + (b[i] - x) * u)
};

class Geometry {
  constructor() { this.faces = []; }

  face(vertices, rgb, opacity = 1) {
    this.faces.push({ vertices, rgb, opacity });
  }

  box(lo, hi, rgb, opacity = 1) {
    const [x, y, z] = lo;
    const [X, Y, Z] = hi;
    const p = [[x,y,z],[X,y,z],[X,Y,z],[x,Y,z],[x,y,Z],[X,y,Z],[X,Y,Z],[x,Y,Z]];
    for (const side of [[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]) {
      this.face(side.map(index => p[index]), rgb, opacity);
    }
  }

  centered(center, extent, rgb, opacity = 1) {
    const half = V.mul(extent, .5);
    this.box(V.sub(center, half), V.add(center, half), rgb, opacity);
  }

  cylinder(a, b, r, rgb, sides = 24, far = r) {
    const w = V.unit(V.sub(b, a));
    const u = V.unit(V.cross(Math.abs(w[2]) > .9 ? [0,1,0] : [0,0,1], w));
    const v = V.cross(w, u);
    const ring = (point, radius) => Array.from({length: sides}, (_, i) => {
      const angle = 2 * Math.PI * i / sides;
      return V.add(point, V.add(V.mul(u, radius*Math.cos(angle)), V.mul(v, radius*Math.sin(angle))));
    });
    const start = ring(a, r);
    const end = ring(b, far);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.face([start[i], start[j], end[j], end[i]], rgb);
    }
    this.face(start.slice().reverse(), rgb);
    this.face(end, rgb);
  }

  sphere(center, radius, rgb) {
    const sides = 16;
    const bands = 8;
    const ring = (i, j) => {
      const a = 2*Math.PI*i/sides;
      const b = Math.PI*(j/bands-.5);
      return V.add(center, [radius*Math.cos(a)*Math.cos(b), radius*Math.sin(a)*Math.cos(b), radius*Math.sin(b)]);
    };
    for (let j = 0; j < bands; j++) for (let i = 0; i < sides; i++) {
      if (j === 0) this.face([ring(i,j),ring(i+1,j+1),ring(i,j+1)], rgb);
      else if (j === bands-1) this.face([ring(i,j),ring(i+1,j),ring(i,j+1)], rgb);
      else this.face([ring(i,j),ring(i+1,j),ring(i+1,j+1),ring(i,j+1)], rgb);
    }
  }
}

function roundedRectangle(width, height, radius, z, divisions = 8) {
  const result = [];
  const centers = [[1,1],[-1,1],[-1,-1],[1,-1]];
  for (let corner=0; corner<4; corner++) for (let i=0; i<=divisions; i++) {
    const angle = (corner+i/divisions)*Math.PI/2;
    result.push([centers[corner][0]*(width/2-radius)+radius*Math.cos(angle),
                 centers[corner][1]*(height/2-radius)+radius*Math.sin(angle), z]);
  }
  return result;
}

function shellFaces() {
  const r0 = roundedRectangle(.120,.080,.006,0);
  const r1 = roundedRectangle(.120,.080,.006,.040);
  const i0 = roundedRectangle(.115,.075,.0035,0);
  const i1 = roundedRectangle(.115,.075,.0035,.0375);
  const result = [r1, i1.slice().reverse()];
  for (let i=0; i<r0.length; i++) {
    const j=(i+1)%r0.length;
    result.push([r0[i],r0[j],r1[j],r1[i]], [i0[j],i0[i],i1[i],i1[j]], [r0[j],r0[i],i0[i],i0[j]]);
  }
  return result;
}

const shell = shellFaces();

function prepareDepthRenderer() {
  const surface=document.createElement('canvas');
  const gl=surface.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false,preserveDrawingBuffer:true});
  if (!gl) return null;
  const program=gl.createProgram();
  const shaders=[
    [gl.VERTEX_SHADER, 'attribute vec3 p;attribute vec4 rgba;varying vec4 color;void main(){gl_Position=vec4(p,1.0);color=rgba;}'],
    [gl.FRAGMENT_SHADER, 'precision mediump float;varying vec4 color;void main(){gl_FragColor=color;}']
  ];
  for (const [kind,source] of shaders) {
    const shader=gl.createShader(kind);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) return null;
    gl.attachShader(program,shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  const p=gl.getAttribLocation(program,'p');
  const rgba=gl.getAttribLocation(program,'rgba');
  gl.enableVertexAttribArray(p);
  gl.enableVertexAttribArray(rgba);
  gl.vertexAttribPointer(p,3,gl.FLOAT,false,28,0);
  gl.vertexAttribPointer(rgba,4,gl.FLOAT,false,28,12);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  return {surface,gl};
}

let depthRenderer;

function renderDepth(view,faces) {
  if (depthRenderer===undefined) depthRenderer=prepareDepthRenderer();
  if (!depthRenderer) return false;
  const {surface,gl}=depthRenderer;
  const {width:w,height:h}=view.canvas;
  if (surface.width!==w || surface.height!==h) { surface.width=w;surface.height=h; }
  gl.viewport(0,0,w,h);
  gl.clearColor(0,0,0,0);
  gl.depthMask(true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const opaque=[], translucent=[];
  for (const [distance,points,rgb,alpha] of faces) {
    (alpha===1 ? opaque : translucent).push([distance,points,rgb,alpha]);
  }
  translucent.sort((a,b)=>a[0]-b[0]);
  const draw = group => {
    const vertices=[];
    for (const [,points,rgb,alpha] of group) {
      const shade=rgb.map(k=>k/255);
      for (let j=1;j<points.length-1;j++) {
        for (const [x,y,z] of [points[0],points[j],points[j+1]]) {
          vertices.push(x*2/w-1,1-y*2/h,-.30*z,...shade,alpha);
        }
      }
    }
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES,0,vertices.length/7);
  };
  gl.disable(gl.BLEND);
  draw(opaque);
  if (translucent.length) {
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    draw(translucent);
    gl.depthMask(true);
  }
  view.ctx.drawImage(surface,0,0);
  return true;
}

const c = {
  steel: [160,177,190], silver: [194,211,223], beam: [68,86,105], dark: [30,47,62],
  blue: [52,154,190], teal: [63,164,145], belt: [58,130,117], wood: [172,139,98],
  amber: [223,127,62], gold: [215,162,83], poly: [77,164,210], ok: [56,167,132],
  red: [191,83,56], floor: [209,220,222], light: [223,237,240], motor: [45,57,73],
  tpu: [213,124,70], body: [54,131,142]
};

function product(scene, xyz, color, orientation) {
  const transform = orientation ? point => {
    const relative = [point[0], -point[1], .040-point[2]];
    return [0,1,2].map(i => V.dot(orientation[i].slice(0,3), relative)+orientation[i][3]);
  } : point => V.add(point, xyz);
  for (const polygon of shell) scene.face(polygon.map(transform), color);
  const top = roundedRectangle(.104,.066,.004,.0401);
  scene.face(top.map(transform), V.mul(color,1.06));
}

function legs(scene, lo, hi, floor, color) {
  for (const x of [lo[0]+.029, hi[0]-.029]) for (const y of [lo[1]+.035, hi[1]-.035]) {
    scene.box([x-.016,y-.016,floor+.012],[x+.016,y+.016,lo[2]],color);
    scene.box([x-.022,y-.022,floor],[x+.022,y+.022,floor+.012],c.dark);
  }
}

function cellGeometry(layout, points, base, frame, plan = false) {
  const s = new Geometry();
  const floor = layout.piso;
  const [bx, by] = base;
  const cul = new Map(layout.obstaculos.map(([name, lo, hi]) => [name,[lo,hi]]));
  s.box([bx-.13,by-.13,floor],[bx+.13,by+.13,floor+.035],c.beam);
  s.cylinder([bx,by,floor+.035],[bx,by,-.027],.083,c.beam,12);
  for (const a of [-1,1]) s.box([bx+a*.055-.013,by-.055,floor+.027],[bx+a*.055+.013,by+.055,-.027],c.steel);
  s.box([bx-.11,by-.11,-.027],[bx+.11,by+.11,0],c.steel);
  s.cylinder([bx,by,0],[bx,by,.048],.0755,c.silver);

  const [bl, bh] = cul.get('Esteira');
  legs(s,bl,bh,floor,c.beam);
  s.box(bl,[bh[0],bh[1],bl[2]+.039],c.beam);
  s.box([bl[0]+.015,bl[1]+.013,bl[2]+.033],[bh[0]-.015,bh[1]-.013,bh[2]],c.belt);
  for (const x of [bl[0], bh[0]-.015]) {
    s.box([x,bl[1],bl[2]],[x+.015,bh[1],bh[2]+.009],c.steel);
    for (let j=0;j<6;j++) s.centered([x+.007,bl[1]+.04+j*.09,bh[2]+.009], [.009,.013,.002],c.beam);
  }
  for (let j=0;j<11;j++) {
    const y=bl[1]+.03+j*.045;
    s.box([bl[0]+.017,y,bh[2]],[bh[0]-.017,y+.0014,bh[2]+.0006],[49,114,104]);
  }
  s.centered([bl[0]-.014,bh[1]-.11,.034],[.029,.026,.035],c.dark);

  const [il, ih] = cul.get('Estação');
  legs(s,il,ih,floor,c.beam);
  s.box([il[0],il[1],ih[2]-.044],ih,c.steel);
  s.box([il[0]+.02,il[1]+.018,ih[2]],[ih[0]-.02,ih[1]-.018,ih[2]+.001],c.beam);
  const [cl, ch] = cul.get('Sensor');
  s.box([cl[0]+.018,cl[1]+.020,il[2]],[ch[0],ch[1]-.017,ch[2]-.064],c.steel);
  s.box([cl[0],cl[1],ch[2]-.069],ch,c.dark);
  s.cylinder([cl[0]+.002,-.275,.254],[cl[0]-.004,-.275,.254],.015,c.blue,16);

  const [pl, ph] = cul.get('Palete');
  legs(s, pl, ph, floor,c.beam);
  s.box([pl[0],pl[1],pl[2]-.014],[ph[0],ph[1],pl[2]],c.beam);
  for (const x of [pl[0]+.022,(pl[0]+ph[0])/2,ph[0]-.022])
    s.centered([x,(pl[1]+ph[1])/2,pl[2]+.025],[.043,ph[1]-pl[1],.05],c.wood);
  for (let y=0;y<5;y++) {
    const ya = pl[1] + y*(ph[1]-pl[1])/5;
    s.box([pl[0],ya,ph[2]-.024],[ph[0],ya+.04,ph[2]],c.wood);
  }
  for(let i=0;i<6;i++) {
    const [x,y,z] = points[`P3.${i+1}`];
    s.centered([x,y,ph[2]+.0009],[.121,.081,.0013],i<frame[3] ? c.ok : [107,162,147]);
    if (i<frame[3]) product(s,[x,y,z-.04],c.ok);
  }

  const [rl, rh] = cul.get('Refugo fundo');
  legs(s,[rl[0],rl[1],rl[2]],[rh[0],rh[1],rh[2]],floor,c.beam);
  for (const [name,[a,b]] of cul) if (name.startsWith('Refugo')) s.box(a,b,name.endsWith('fundo') ? c.red : c.amber);
  if (frame[5]) product(s,V.add(points.P1,[0,0,-.04]),c.poly);
  if (frame[2]) {
    const orientation = [0,4,8].map(i=>frame[2].slice(i,i+4));
    product(s,null,frame[6] === 0 ? c.amber : frame[6] === 1 ? c.ok : c.poly,orientation);
  }

  if (!plan) {
    const p = Array.from({length:8}, (_, i) => frame[1].slice(3*i,3*i+3));
    const radii = [.055,.047,.040,.036,.034,.034];
    for (let n=0; n<6; n++) {
      const span=V.sub(p[n+1],p[n]);
      if (V.len(span) > .001) {
        const a=V.lerp(p[n],p[n+1],.13), b=V.lerp(p[n],p[n+1],.90);
        s.cylinder(a,b,radii[n],c.silver,20,radii[n]*.90);
      }
      if (n>0) {
        s.sphere(p[n],radii[n-1]+.004,c.silver);
        const a=V.add(p[n],[.024,-.010,0]), b=V.add(p[n],[radii[n-1]+.003,-.010,0]);
        s.cylinder(a,b,radii[n-1]*.85,c.blue,20);
      }
    }
    const a=p[6], b=p[7];
    s.cylinder(V.lerp(a,b,-.04),V.lerp(a,b,.22),.033,c.dark,24);
    s.cylinder(V.lerp(a,b,.22),V.lerp(a,b,.83),.009,c.steel,18);
    s.cylinder(V.lerp(a,b,.78),b,.0105,frame[7] ? c.teal : c.dark,24,.016);
  }
  return s;
}

function gripGeometry(travel, showSample) {
  const s = new Geometry();
  const p = xyz => xyz.map(x=>x/1000);
  const box = (center, size, color, alpha) => s.centered(p(center),p(size),color,alpha);
  const axle = (x1,x2,y,z,r,color) => s.cylinder(p([x1,y,z]),p([x2,y,z]),r/1000,color,20);
  box([0,0,2.5],[212,64,5],c.beam);
  for(const side of [-1,1]) {
    box([89*side,0,17],[10,60,24],c.steel);
    axle(89*side-5.5,89*side+5.5,0,18,8,c.silver);
    for(const y of [-20,20]) axle(89*side-5.6,89*side+5.6,y,18,5.5,c.dark);
  }
  for (const y of [-20,20]) axle(-92,92,y,18,4,c.silver);
  axle(-105.5,105.5,0,18,3.85,c.gold);
  for (const side of [-1,1]) {
    for(let i=0;i<37;i++) {
      const x=side*(7+2*i);
      axle(x-.25,x+.25,0,18,4.2,[183,134,62]);
    }
    const x=side*(57-travel);
    box([x,0,18],[20,52,18],c.body);
    box([x,0,38],[20,29,40],c.body);
    box([side*(46-travel),0,44],[2,29,27],c.tpu);
    for (const z of [38,50]) {
      axle(x-10.55,x+10.55,0,z,2.2,c.silver);
    }
    axle(x-10.7,x+10.7,0,18,6.5,c.gold);
  }
  axle(95,111,0,18,7.5,c.silver);
  box([114,0,19.5],[5,48,39],c.steel);
  box([134,0,18],[35,39,39],c.motor);
  box([117,0,18],[3,39,39],c.steel);
  box([150,0,18],[3,38,38],c.steel);
  for (const z of [-.13,36.2]) box([133,0,z],[19,39.15,.40],c.dark);
  for (const y of [-15.5,15.5]) for (const z of [2.5,33.5]) axle(111.3,113.1,y,z,1.8,c.dark);
  box([-76,22,28],[13,7,5],c.amber);
  if (showSample) box([0,0,64],[80,120,40],c.poly,.50);
  return s;
}

class Orthographic {
  constructor(canvas, azimuth, elevation, target, scale) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dir = [Math.cos(azimuth)*Math.cos(elevation), Math.sin(azimuth)*Math.cos(elevation), Math.sin(elevation)];
    this.right = [-Math.sin(azimuth),Math.cos(azimuth),0];
    this.up = V.cross(this.dir,this.right);
    this.target=target;
    this.scale=scale;
  }

  project(point) {
    const relative=V.sub(point,this.target);
    return [this.canvas.width/2+this.scale*V.dot(this.right,relative),
            this.canvas.height/2-this.scale*V.dot(this.up,relative),V.dot(this.dir,relative)];
  }

  background(light = false) {
    const context=this.ctx;
    const [w,h]=[this.canvas.width,this.canvas.height];
    const g=context.createLinearGradient(0,0,w,h);
    g.addColorStop(0,light ? '#f2f6f5' : '#122939');
    g.addColorStop(1,light ? '#dbe6e8' : '#182739');
    context.fillStyle=g;
    context.fillRect(0,0,w,h);
  }

  wire(points, stroke, width = 1, dash = []) {
    const ctx=this.ctx;
    ctx.save();
    ctx.strokeStyle=stroke;
    ctx.lineWidth=width;
    ctx.lineJoin='round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    points.forEach((point,i)=> {
      const [x,y]=this.project(point);
      if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
    });
    ctx.stroke();
    ctx.restore();
  }

  mesh(scene) {
    const ctx=this.ctx;
    const light=V.unit([.2,-.45,1]);
    const faces=[];
    for(const face of scene.faces) {
      const [a,b,c]=face.vertices;
      const n=V.unit(V.cross(V.sub(b,a),V.sub(c,a)));
      if (V.dot(n,this.dir)<.0005) continue;
      const xy=face.vertices.map(point=>this.project(point));
      const d=xy.reduce((sum, point)=>sum+point[2],0)/xy.length;
      const shade=.58+.48*Math.max(0,V.dot(n,light));
      const rgb=face.rgb.map(k=>Math.floor(Math.min(255,k*shade)));
      faces.push([d,xy,rgb,face.opacity]);
    }
    if (renderDepth(this,faces)) return;
    faces.sort((a,b)=>a[0]-b[0]);
    ctx.lineWidth=.55;
    ctx.lineJoin='round';
    for(const [,xy,rgb,alpha] of faces) {
      const color=`rgba(${rgb.join(',')},${alpha})`;
      ctx.beginPath();
      ctx.moveTo(xy[0][0],xy[0][1]);
      for(const [x,y] of xy.slice(1)) ctx.lineTo(x,y);
      ctx.closePath();
      ctx.fillStyle=color;
      ctx.fill();
      ctx.strokeStyle=color;
      ctx.stroke();
    }
  }

  label(point, text, options = {}) {
    const ctx=this.ctx;
    const [X,Y]=this.project(point);
    const {dx=0,dy=0,dark=false,accent=false,anchor='center',size=14,leg=false}=options;
    const x=X+dx,y=Y+dy;
    ctx.save();
    ctx.font=`600 ${size}px "Segoe UI",sans-serif`;
    ctx.textBaseline='middle';
    ctx.textAlign=anchor;
    if(leg) {
      ctx.strokeStyle=dark ? '#d0e2eb' : '#374c5d';
      ctx.beginPath();ctx.moveTo(X,Y);ctx.lineTo(x,y);ctx.stroke();
      ctx.fillStyle=ctx.strokeStyle;ctx.beginPath();ctx.arc(X,Y,2.5,0,2*Math.PI);ctx.fill();
    }
    ctx.strokeStyle=dark ? '#142737' : '#e9f0ef';
    ctx.lineWidth=4;
    ctx.lineJoin='round';
    ctx.strokeText(text,x,y);
    ctx.fillStyle=accent ? (dark ? '#94f5dd' : '#066658') : (dark ? '#e7f4f9' : '#183047');
    ctx.fillText(text,x,y);
    ctx.restore();
  }

  arrow(a,b,color,width=2) {
    this.wire([a,b],color,width);
    const [x,y]=this.project(b), [X,Y]=this.project(a);
    const direction = Math.atan2(y-Y,x-X);
    this.ctx.beginPath();
    this.ctx.moveTo(x,y);
    for (const offset of [-.52,.52]) this.ctx.lineTo(x-9*Math.cos(direction+offset),y-9*Math.sin(direction+offset));
    this.ctx.closePath();this.ctx.fillStyle=color;this.ctx.fill();
  }
}
