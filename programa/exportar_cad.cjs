/* Exporta malhas do visualizador para GLB (m) e a casca da peça para STL (mm).
   Execute node programa/exportar_cad.cjs de qualquer diretório. */
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const cad = path.join(root, 'cad');
const data = JSON.parse(fs.readFileSync(path.join(root, 'evidencias', 'simulacao.json'), 'utf8'));
const engine = fs.readFileSync(path.join(__dirname, 'motor3d.js'), 'utf8');
const { V, shell, c, cellGeometry, gripGeometry } = vm.runInNewContext(
  engine + '\n;({V,shell,c,cellGeometry,gripGeometry})');

function* triangles(faces) {
  for (const {vertices, rgb, opacity} of faces) {
    for (let index=1;index<vertices.length-1;index++) {
      const points=[vertices[0],vertices[index],vertices[index+1]];
      const cross=V.cross(V.sub(points[1],points[0]),V.sub(points[2],points[0]));
      if (V.len(cross)>1e-13) yield {points, normal:V.unit(cross), rgb, opacity};
    }
  }
}

function stl(filename, faces) {
  const mesh=[...triangles(faces)];
  const bytes=Buffer.alloc(84+50*mesh.length);
  bytes.write('EX-12 | casca 120 x 80 x 40 mm | milimetros');
  bytes.writeUInt32LE(mesh.length,80);
  let offset=84;
  for (const {points,normal} of mesh) {
    for (const x of [...normal,...points.flat().map(value=>1000*value)]) {
      bytes.writeFloatLE(x,offset);
      offset+=4;
    }
    offset+=2;
  }
  fs.writeFileSync(path.join(cad,filename),bytes);
}

function glb(filename, faces, label, studio = false) {
  const buffers=[], accessors=[], bufferViews=[], materials=[];
  const groups = new Map();
  const up = studio ? xyz=>xyz : ([x,y,z])=>[x,z,-y];  // Mantém Z para cima na versão Studio.
  const linear = k => (k/255<=.04045) ? k/255/12.92 : ((k/255+.055)/1.055)**2.4;
  let bytesCount=0;
  for (const {points,normal,rgb,opacity} of triangles(faces)) {
    const key=[...rgb,opacity].join(',');
    if (!groups.has(key)) groups.set(key,{positions:[], normals:[], rgb, opacity});
    const group=groups.get(key);
    group.positions.push(...points.flatMap(up));
    group.normals.push(...up(normal),...up(normal),...up(normal));
  }
  const put = (data, bounds) => {
    const bytes=Buffer.alloc(data.length*4);
    data.forEach((value,index)=>bytes.writeFloatLE(value,index*4));
    const view=bufferViews.length;
    bufferViews.push({buffer:0,byteOffset:bytesCount,byteLength:bytes.length,target:34962});
    bytesCount+=bytes.length;
    buffers.push(bytes);
    const accessor={bufferView:view,componentType:5126,count:data.length/3,type:'VEC3'};
    if (bounds) {
      accessor.min=[Infinity,Infinity,Infinity];
      accessor.max=[-Infinity,-Infinity,-Infinity];
      data.forEach((n,index)=>{
        const axis=index%3;
        accessor.min[axis]=Math.min(n,accessor.min[axis]);
        accessor.max[axis]=Math.max(n,accessor.max[axis]);
      });
    }
    return accessors.push(accessor)-1;
  };
  const primitives=[];
  for (const group of groups.values()) {
    const material=materials.length;
    materials.push({pbrMetallicRoughness:{baseColorFactor:[...group.rgb.map(linear),group.opacity],
      metallicFactor:.10,roughnessFactor:.72}, alphaMode:group.opacity<1?'BLEND':'OPAQUE'});
    primitives.push({attributes:{POSITION:put(group.positions,true),NORMAL:put(group.normals,false)},material});
  }
  const meta={asset:{version:'2.0',generator:'Montagem SMA'},scene:0,scenes:[{nodes:[0]}],
    nodes:[{name:label,mesh:0}],meshes:[{primitives}],materials,accessors,bufferViews,buffers:[{byteLength:bytesCount}]};
  const json=Buffer.from(JSON.stringify(meta),'utf8');
  const jsonPadded=Buffer.alloc(Math.ceil(json.length/4)*4,32);
  json.copy(jsonPadded);
  const header=Buffer.alloc(20);
  header.write('glTF',0);
  header.writeUInt32LE(2,4);
  header.writeUInt32LE(28+jsonPadded.length+bytesCount,8);
  header.writeUInt32LE(jsonPadded.length,12);
  header.write('JSON',16);
  const bin=Buffer.alloc(8);
  bin.writeUInt32LE(bytesCount,0);
  bin.writeUInt32LE(0x004E4942,4);
  fs.writeFileSync(path.join(cad,filename),Buffer.concat([header,jsonPadded,bin,...buffers]));
}

const housing=shell.map(vertices=>({vertices,rgb:c.poly,opacity:1}));
stl('Carcaca_EX12.stl',housing);
glb('Carcaca_EX12.glb',housing,'Casca · 120 × 80 × 40 mm');
glb('Carcaca_UR_Studio.glb',housing,'Casca EX-12 · Z para cima',true);
const selected=data.layout.configuracoes.find(item=>item.id===data.selected);
const run=data.runs[data.selected];
const inspection=run.events.filter(row=>row[1]==='Inspeção')[3][0];
const view=run.frames.find(frame=>frame[0]>=inspection+.10);
glb('Celula_EX12.glb',cellGeometry(data.layout,data.points,selected.base,view).faces,'Célula EX-12');
glb('Garra_SMA15.glb',gripGeometry(0,false).faces,'Garra SMA-15 · posição aberta');
