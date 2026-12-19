"use strict";
const $ = (id) => document.getElementById(id),
  T = THREE,
  V = T.Vector3,
  view = $("view"),
  canvas = $("scene");
for (const b of document.querySelectorAll("[data-icon]"))
  b.insertAdjacentHTML(
    "afterbegin",
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="' +
      b.dataset.icon +
      '"/></svg>',
  );
const msg = (s) => {
  $("msg").textContent = $("msg").title = s;
};
$("msg").onclick = () => alert($("msg").title);
// Each document owns a lease, including a second tab or a page reload.
const headers = { "X-Cadaver": location.hash.slice(1) };
async function watchWindow() {
  headers["X-Window"] = crypto.randomUUID();
  document.title = "CADAVER [" + headers["X-Window"].slice(0, 8) + "]";
  try {
    const response = await fetch("/watch", { method: "POST", headers });
    if (!response.ok) return;
    const reader = response.body.getReader();
    while (!(await reader.read()).done) {}
  } catch {}
}
watchWindow();
window.addEventListener("pagehide", () => {
  fetch("/close", { method: "POST", headers, keepalive: true }).catch(() => {});
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) watchWindow();
});
async function api(route, body = {}, transfer) {
  const r = await fetch("/" + route, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error((await r.text()) || "OpenSCAD failed");
  if (transfer) {
    const length = Number(r.headers.get("content-length"));
    transfer(0);
    if (length > 0 && r.body) {
      const reader = r.body.getReader(),
        data = new Uint8Array(length);
      let offset = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        data.set(value, offset);
        offset += value.length;
        transfer(offset / length);
      }
      if (offset !== length) throw Error("Incomplete mesh transfer");
      return data.buffer;
    }
  }
  return route === "render"
    ? r.arrayBuffer()
    : JSON.parse((await r.text()) || "{}");
}
setInterval(
  () => api("ping").catch(() => msg("Session ended. Reopen CADAVER.")),
  30000,
);
window.onunhandledrejection = (e) => msg(e.reason.message);
const scene = new T.Scene(),
  renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true }),
  target = new V(),
  key = new T.DirectionalLight(0xfff5ec, 2.1),
  grid = new T.Mesh(
    new T.PlaneGeometry(20000, 20000),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader: `
    varying vec2 mm;
    void main(){mm=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}
  `,
      fragmentShader: `
    varying vec2 mm;
    float lines(float stepMM,float width){
      vec2 uv=mm/stepMM;
      vec2 px=max(fwidth(uv),vec2(.000001));
      vec2 dist=abs(fract(uv+0.5)-0.5)/px;
      vec2 coverage=(1.0-smoothstep(vec2(0.),vec2(width),dist))*(1.0-smoothstep(vec2(.12),vec2(.33),px));
      return max(coverage.x,coverage.y);
    }
    void main(){
      float alpha=max(.23*lines(10.,1.05),.37*lines(50.,1.25));
      gl_FragColor=vec4(.73,.74,.77,alpha);
    }
  `,
    }),
  );
renderer.localClippingEnabled = true;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.normalBias = 0.18;
key.shadow.bias = -0.0002;
grid.renderOrder = 2;
const floor = new T.Mesh(
  new T.PlaneGeometry(2000, 2000),
  new T.ShadowMaterial({ opacity: 0.38, depthWrite: false }),
);
floor.receiveShadow = true;
const fill = new T.DirectionalLight(0xe4eeff, 1.3);
fill.position.set(-1, 2, 1.4);
scene.add(
  key,
  key.target,
  fill,
  new T.AmbientLight(0xffffff, 1.1),
  grid,
  floor,
);
const cr = new T.WebGLRenderer({
    canvas: $("cube"),
    alpha: true,
    antialias: true,
  }),
  cc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10),
  cs = new T.Scene();
cr.setSize(82, 82);
cr.setPixelRatio(2);
const cube = new T.Mesh(
  new T.BoxGeometry(),
  ["X", "−X", "Y", "−Y", "Z", "−Z"].map((s, i) => {
    const a = document.createElement("canvas");
    a.width = a.height = 128;
    const c = a.getContext("2d");
    c.fillStyle = [
      "#575354",
      "#575354",
      "#343436",
      "#343436",
      "#767274",
      "#767274",
    ][i];
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = "#ff352d";
    c.lineWidth = 5;
    c.strokeRect(0, 0, 128, 128);
    c.fillStyle = "white";
    c.font = "bold 54px Arial";
    c.textAlign = "center";
    c.fillText(s, 64, 83);
    let map = new T.CanvasTexture(a);
    map.colorSpace = T.SRGBColorSpace;
    return new T.MeshBasicMaterial({ map });
  }),
);
cs.add(cube);
let camera,
  mesh,
  box,
  size = 100,
  yaw = 0.65,
  pitch = 0.61,
  zoom = 1,
  ortho = false,
  drag,
  points = [],
  line,
  measuring = false;
// Keep the detail outside the printable geometry and stable across camera moves.
let fibres;
const rimCache=new WeakMap();
function printRims(g){
  if(rimCache.has(g))return rimCache.get(g);
  const edges=new T.EdgesGeometry(g,18),pos=edges.attributes.position;
  const span=g.boundingBox.getSize(new V()).length(), rims=[];
  let weight=0;
  for(let i=0;i<pos.count;i+=2){
    const a=new V().fromBufferAttribute(pos,i),b=new V().fromBufferAttribute(pos,i+1);
    const length=a.distanceTo(b);
    if(!length || Math.max(a.z,b.z)<=g.boundingBox.min.z+span*1e-5)continue;
    const slope=Math.abs(a.z-b.z)/length;
    if(slope>.85)continue;
    weight+=length*(1-slope*slope);
    rims.push({a,b,weight});
  }
  edges.dispose();
  const result={span,rims,weight};
  rimCache.set(g,result);
  return result;
}
function makeFibres(g){
  const {span,rims,weight}=printRims(g);
  let seed=19377;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const vertices=[], normals=[], indices=[];
  const count=Math.round(Math.min(136,weight/Math.min(14,span*.065))*fx.hair/100);
  for(let j=0;j<count;j++){
    const pick=rand()*weight;
    let lo=0,hi=rims.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(rims[mid].weight<pick)lo=mid+1;else hi=mid;
    }
    const {a,b}=rims[lo], root=a.clone().lerp(b,rand());
    const along=b.clone().sub(a).normalize().multiplyScalar(rand()<.5?-1:1);
    const side=new V(along.y,-along.x,0).normalize();
    const length=Math.min(1.25,span*.009)*(.24+.76*rand()**2);
    const radius=Math.min(.045,span*.00036)*(.52+.48*rand());
    const phase=rand()*Math.PI*2, drift=rand()*.65-.325, lift=.12+rand()*.23;
    const path=[];
    for(let k=0;k<=8;k++){
      const t=k/8;
      const p=root.clone().addScaledVector(along,length*t)
        .addScaledVector(side,length*(drift*t+.082*Math.sin(8*t+phase)*Math.sin(Math.PI*t)));
      p.z+=length*(lift*Math.sin(t*2.7)+.043*Math.sin(t*11)*t);
      path.push(p);
    }
    const tube=new T.TubeGeometry(new T.CatmullRomCurve3(path),10,radius,5,false);
    const offset=vertices.length/3, {position,normal}=tube.attributes;
    for(let i=0;i<position.count;i++){
      const n=new V().fromBufferAttribute(normal,i);
      const t=Math.floor(i/6)/10;
      const p=new V().fromBufferAttribute(position,i).addScaledVector(n,-radius*t*t*.94);
      vertices.push(p.x,p.y,p.z);normals.push(n.x,n.y,n.z);
    }
    for(const i of tube.index.array)indices.push(offset+i);
    tube.dispose();
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
  geo.setAttribute("normal",new T.Float32BufferAttribute(normals,3));
  geo.setIndex(indices);
  return new T.Mesh(geo,new T.MeshStandardMaterial({transparent:true,depthWrite:false}));
}
function detailLayer() {
  if(fibres && fibres.userData.owner!==mesh?.geometry) {
    scene.remove(fibres);
    fibres.geometry.dispose();
    fibres.material.dispose();
    fibres=null;
  }
  const visible=zoom>2 && fx.hair>0 && mesh?.visible && !mesh.userData.diff && !measuring &&
    !stopMotion && !dragGhost && $("hair").checked && !$("axis").selectedIndex &&
    !$("wire").checked && !$("over").checked && !$("ghost").checked;
  if(visible && !fibres) {
    fibres=makeFibres(mesh.geometry);
    fibres.userData.owner=mesh.geometry;
    scene.add(fibres);
  }
  if(fibres) {
    fibres.visible=!!visible;
    if(visible){
      const m=fibres.material;
      m.color.copy(mesh.material.color);
      m.roughness=mesh.material.roughness;
      m.metalness=mesh.material.metalness;
      m.opacity=.88*minJerk((zoom-2)/1.6);
    }
  }
}

function draw() {
  const w = view.clientWidth,
    h = view.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(2, devicePixelRatio);
  if (
    renderer.getPixelRatio() !== ratio ||
    canvas.width !== Math.floor(w * ratio) ||
    canvas.height !== Math.floor(h * ratio)
  ) {
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
  }
  let a = w / h,
    d = ((size * 1.12) / zoom) * Math.max(1, 1 / a),
    dir = new V(
      Math.sin(yaw) * Math.cos(pitch),
      -Math.cos(yaw) * Math.cos(pitch),
      Math.sin(pitch),
    );
  // Scale the near plane with the eye distance to keep thin walls distinct.
  const distance = ortho ? size * 3 : d * 1.54;
  const near = distance * 0.005;
  const far =
    distance * 5 + size * 5 + (box ? box.getSize(new V()).length() : 0);
  camera = ortho
    ? new T.OrthographicCamera(
        (-d * a) / 2,
        (d * a) / 2,
        d / 2,
        -d / 2,
        near,
        far,
      )
    : new T.PerspectiveCamera(36, a, near, far);
  camera.position.copy(target).addScaledVector(dir, distance);
  camera.up.set(0, 0, 1);
  camera.lookAt(target);
  cc.position.copy(dir).multiplyScalar(3);
  cc.up.copy(camera.up);
  cc.lookAt(0, 0, 0);
  floor.visible = $("grid").checked && pitch > 0;
  grid.visible = floor.visible;
  hideInk();
  detailLayer();
  updateMark();
  renderer.render(scene, camera);
  cr.render(cs, cc);
}
new ResizeObserver(draw).observe(view);
function hit(e, obj, cam) {
  let r = e.target.getBoundingClientRect(),
    ray = new T.Raycaster();
  ray.setFromCamera(
    {
      x: (2 * (e.clientX - r.left)) / r.width - 1,
      y: 1 - (2 * (e.clientY - r.top)) / r.height,
    },
    cam,
  );
  return ray.intersectObject(obj)[0];
}
$("cube").onclick = (e) => {
  let n = hit(e, cube, cc)?.face.normal;
  if (!n) return;
  pitch = Math.asin(n.z) * 0.99999;
  yaw = n.z ? 0 : Math.atan2(n.x, -n.y);
  draw();
};
function fit() {
  if (box) {
    box.getCenter(target);
    size = box.getSize(new V()).length();
  }
  zoom = 1;
  draw();
}
$("fit").onclick = fit;
$("iso").onclick = () => {
  yaw = 0.65;
  pitch = 0.61;
  fit();
};
$("projection").onclick = () => {
  ortho = !ortho;
  $("projection").textContent = ortho ? "Orthographic" : "Perspective";
  draw();
};
canvas.oncontextmenu = (e) => e.preventDefault();
canvas.onpointerdown = (e) => {
  if (drag || e.button > 2) return;
  if (measuring && mesh?.visible && !busy && e.button === 0) {
    if ($("axis").selectedIndex) return msg("Turn off Section before measuring");
    const p = hit(e, mesh, camera)?.point;
    if (!p) return;
    points.push(p);
    $("distance").textContent = "Select second point";
    if (points.length === 2) {
      line = new T.Line(
        new T.BufferGeometry().setFromPoints(points),
        new T.LineBasicMaterial({ color: 0xff352d, depthTest: false }),
      );
      line.renderOrder = 10;
      scene.add(line);
      $("distance").textContent = points[0].distanceTo(p).toFixed(2) + " mm · " +
        p.clone().sub(points[0]).toArray().map((n,i)=>"XYZ"[i]+" "+Math.abs(n).toFixed(2)).join(" / ");
      measuring = false;
      draw();
    }
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  // pointermove.button is normally -1. Keep the original gesture until release.
  drag = {
    id: e.pointerId,
    button: e.button,
    clientX: e.clientX,
    clientY: e.clientY,
  };
};
canvas.onpointerup =
  canvas.onpointercancel =
  canvas.onlostpointercapture =
    (e) => {
      if (drag?.id === e.pointerId) drag = null;
    };
window.addEventListener("blur", () => {
  drag = null;
});
canvas.onpointermove = (e) => {
  if (drag?.id !== e.pointerId) return;
  let dx = e.clientX - drag.clientX,
    dy = e.clientY - drag.clientY;
  if (drag.button === 0) {
    yaw -= dx * 0.009;
    pitch = Math.max(-1.57, Math.min(1.57, pitch + dy * 0.009));
  } else {
    target.add(
      new V(-dx, dy, 0)
        .applyQuaternion(camera.quaternion)
        .multiplyScalar(
          (size * 1.12) /
            zoom /
            Math.min(canvas.clientHeight, canvas.clientWidth),
        ),
    );
  }
  drag.clientX = e.clientX;
  drag.clientY = e.clientY;
  draw();
};
canvas.onwheel = (e) => {
  e.preventDefault();
  zoom = Math.max(0.08, Math.min(35, zoom * Math.exp(-e.deltaY * 0.0015)));
  draw();
};
function clearMeasure() {
  if (line) {
    scene.remove(line);
    line.geometry.dispose();
    line.material.dispose();
    line = null;
  }
  points = [];
  measuring = false;
  $("distance").textContent = "";
}
$("measure").onclick = () => {
  let start = !measuring;
  clearMeasure();
  measuring = start;
  draw();
  if (start) $("distance").textContent = "Select first point";
};
function style() {
  if (!mesh) return;
  let m = mesh.material;
  m.vertexColors = mesh.userData.diff || $("over").checked;
  m.color.set(m.vertexColors ? "white" : $("color").value);
  m.roughness = [0.83,0.38,0.3][$("finish").selectedIndex];
  m.metalness = $("finish").selectedIndex === 2 ? 0.53 : 0;
  m.wireframe = $("wire").checked;
  m.transparent = $("ghost").checked;
  m.opacity = m.transparent ? 0.4 : 1;
  let i = $("axis").selectedIndex - 1;
  m.clippingPlanes =
    i < 0
      ? []
      : [
          new T.Plane(
            new V().setComponent(i, -1),
            box.min.getComponent(i) +
              (box.getSize(new V()).getComponent(i) * $("slice").value) / 100,
          ),
        ];
  if (dragGhost) {
    dragGhost.material.clippingPlanes = m.clippingPlanes;
    for (const line of dragGhost.children) line.material.clippingPlanes = m.clippingPlanes;
  }
  m.needsUpdate = true;
  key.intensity = +$("light").value;
  draw();
}
$("tools").oninput = () => { stopMotion?.(); style(); };
const timings = new Map();
let pulse, current;
function updateProgress() {
  if (!current || current.id !== version) return;
  const { start, part, count, estimate, bytes, draft } = current;
  const elapsed = performance.now() - start;
  const index = count > 1 ? " " + (part + 1) + "/" + count : "";
  let f = 0;
  if (bytes !== null) {

    phase.textContent =
      bytes === 1
        ? "Preparing mesh"
        : "Loading mesh" + index + " · " + Math.floor(bytes * 100) + "%";
  } else {
    const label = (draft ? "Previewing" : "Rendering") + index;
    if (estimate) {
      f = 0.84 * (1 - Math.exp((-1.85 * elapsed) / estimate));
      phase.textContent =
        label + " · est. " + Math.floor((100 * (part + f)) / count) + "%";
    } else
      phase.textContent = label + " · " + (elapsed / 1000).toFixed(1) + " s";
  }

}
let cache = new Map(), cacheBytes = 0, hits = 0;
function resetCache() {
  cache = new Map();
  cacheBytes = 0;
  timings.clear();
}
function previewParams(params, code, draft) {
  if (!draft || !/^\s*draft_segments\s*=\s*\d+\s*;\s*\/\/ cadaver-adaptive\s*$/m.test(code))
    return params;
  const ms = timings.get(JSON.stringify([params.part, true]));
  const draft_segments = ms > 450 ? 8 : ms > 220 ? 12 : ms < 100 ? 24 : 16;
  return { ...params, draft_segments };
}
async function renderPart(id, draft, params, code, part, count) {
  params = previewParams(params, code, draft);
  // Cache only deterministic, self-contained previews in the current document.
  const owner = cache;
  const reusable = code === project.code &&
    !/\b(include|use|import|surface|rands|import_stl|import_dxf|dxf_dim|dxf_cross)\b/.test(code);
  const signature = JSON.stringify(params);
  if (reusable && owner.has(signature)) {
    const mesh = owner.get(signature);
    owner.delete(signature);
    owner.set(signature, mesh);
    hits++;
    return mesh;
  }
  const key = JSON.stringify([params.part, draft]);
  const start = performance.now();
  const job = {
    id,
    draft,
    part,
    count,
    start,
    estimate:
      timings.get(key) || timings.get(JSON.stringify([params.part, !draft])),
    bytes: null,
  };
  current = job;
  updateProgress();
  job.ticket = crypto.randomUUID();
  const result = await api("render", { params, code, ticket: job.ticket }, (ratio) => {
    if (job.bytes === null && owner === cache) {
      const dt = performance.now() - start;
      timings.set(
        key,
        timings.has(key) ? 0.65 * timings.get(key) + 0.35 * dt : dt,
      );
    }
    job.bytes = ratio;
    updateProgress();
  });
  job.ticket = null;
  const limit = 64 * 1024 * 1024;
  if (reusable && owner === cache && result.byteLength <= limit) {
    while (cache.size >= 24 || cacheBytes + result.byteLength > limit) {
      const oldest = cache.keys().next().value;
      cacheBytes -= cache.get(oldest).byteLength;
      cache.delete(oldest);
    }
    cache.set(signature, result);
    cacheBytes += result.byteLength;
  }
  return result;
}
// Sample the front surface once per character cell in the same camera.
// No OpenSCAD calls, no continuous render loop, no edits to the STL.
const ink = $("changeInk"), pen = ink.getContext("2d");
const still = matchMedia("(prefers-reduced-motion: reduce)");
let previousFull, fullValues, inkTimer, inkFrame = 0, referenceKey;
still.addEventListener("change",hideInk);
function hideInk() {
  inkFrame++;
  clearInterval(inkTimer);
  inkTimer = null;
  ink.style.opacity = "0";
}
const probe = new T.Scene();
const depthInk = new T.ShaderMaterial({
  side: T.DoubleSide,
  vertexShader: `
    varying float distanceMM;
    void main() {
      vec4 p = modelViewMatrix * vec4(position,1.);
      distanceMM = -p.z;
      gl_Position = projectionMatrix * p;
    }`,
  fragmentShader: `
    varying float distanceMM;
    void main() {
      float d = min(16777215.,floor(distanceMM*100.+.5));
      gl_FragColor = vec4(mod(d,256.),mod(floor(d/256.),256.),floor(d/65536.),255.) / 255.;
    }`
});
const samples = new T.WebGLRenderTarget(1,1);
const nextSamples = samples.clone();
async function paintChanges(before, after) {
  const frame = inkFrame;
  const gl = renderer.getContext();
  if (!gl.fenceSync) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h || still.matches || !$("ascii").checked ||
      $("axis").selectedIndex || $("wire").checked || $("ghost").checked) return;
  const cols = Math.ceil(w/8), rows = Math.ceil(h/11);
  const oldTarget = renderer.getRenderTarget();
  function capture(geometry, buffer) {
    buffer.setSize(cols,rows);
    const object = new T.Mesh(geometry,depthInk);
    probe.add(object);
    try {
      renderer.setRenderTarget(buffer);
      renderer.render(probe,camera);
    } finally {
      probe.remove(object);
      renderer.setRenderTarget(oldTarget);
    }
  }
  // All drafts in a gesture share the last full surface and camera.
  const key = [before.uuid,cols,rows,...camera.projectionMatrix.elements,
    ...camera.matrixWorldInverse.elements].join(",");
  if (key !== referenceKey) {
    capture(before,samples);
    referenceKey = key;
  }
  capture(after,nextSamples);
  // Let the GPU finish both passes without blocking the next interaction.
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if (!fence) return;
  gl.flush();
  try {
    for (;;) {
      await new Promise(requestAnimationFrame);
      if (frame !== inkFrame || gl.isContextLost()) return;
      const status = gl.clientWaitSync(fence,0,0);
      if (status === gl.WAIT_FAILED) return;
      if (status !== gl.TIMEOUT_EXPIRED) break;
    }
  } finally { gl.deleteSync(fence); }
  const [a,b] = [samples,nextSamples].map(buffer=>{
    const data = new Uint8Array(cols*rows*4);
    renderer.readRenderTargetPixels(buffer,0,0,cols,rows,data);
    return data;
  });
  const depth = (buf,i) => buf[i]+256*buf[i+1]+65536*buf[i+2];
  const ratio = renderer.getPixelRatio();
  ink.width = canvas.width;
  ink.height = canvas.height;
  pen.scale(ratio,ratio);
  pen.font = "bold 10px Consolas, monospace";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  const chars = "01:+/x#";
  const cells = [];
  const changed = i => (!!a[i+3] !== !!b[i+3]) ||
    (a[i+3] && b[i+3] && Math.abs(depth(b,i)-depth(a,i))>10);
  for(let n=0; n<cols*rows; n++) {
    const i=n*4;
    // Include receding surfaces and cuts as well as additions.
    if(!changed(i)) continue;
    // Reject isolated samples from coarser draft tessellation.
    const neighbors = [n%cols && changed(i-4), n%cols<cols-1 && changed(i+4),
      changed(i-4*cols), changed(i+4*cols)];
    if(neighbors.filter(Boolean).length<2) continue;
    cells.push([(n%cols+.5)*w/cols,h-(Math.floor(n/cols)+.5)*h/rows]);
  }
  if(!cells.length) return;
  function scramble() {
    pen.clearRect(0,0,w,h);
    for(const [x,y] of cells) {
      if(Math.random()>.34) continue;
      pen.globalAlpha=.48+Math.random()*.52;
      pen.fillText(chars[Math.floor(Math.random()*chars.length)],x,y);
    }
  }
  pen.fillStyle="#ed281c";
  ink.style.opacity=".68";
  scramble();
  inkTimer=setInterval(scramble,90);
}
function markPending() {
  clearInterval(pulse);
  pulse=setInterval(updateProgress,100);
}
function clearPending() {
  clearInterval(pulse);
  current=null;
}
// Smooth particle fade.
const fxSpec = [
  ["chips","Bone fragments",35,0,120,1,""],
  ["grains","Dust particles",350,0,1200,10,""],
  ["density","Smoke density",65,0,100,1,"%"],
  ["size","Smoke size",180,50,300,5,"%"],
  ["turb","Turbulence",30,0,100,1,"%"],
  ["drag","Air resistance",45,0,100,1,"%"],
  ["life","Lifetime",3.5,1,7,.1," s"],
  ["force","Impact strength",100,0,175,5,"%"],
  ["stiff","Spring stiffness",100,50,180,5,"%"],
  ["damp","Damping",100,55,160,5,"%"],
  ["hair","Frizz density",50,0,100,1,"%"]
];
const fx = Object.fromEntries(fxSpec.map(([id,,v])=>[id,v]));
function minJerk(t) {
  t = Math.max(0, Math.min(1, t));
  return t*t*t*(10 + t*(-15 + 6*t));
}
// Measure speed in slider ranges per second. Latch it before waiting for OpenSCAD.
let stroke, releaseSpeed = 0;
function sampleStroke(slider, at, begin = false) {
  const x = (+slider.value - +slider.min) / (+slider.max - +slider.min || 1);
  const old = stroke;
  const dt = old ? Math.max(8, at - old.at) : 0;
  let speed = 0;
  if (!begin && old?.slider === slider && dt < 240) {
    const retain = Math.exp(-dt/42);
    speed = old.speed*retain + (1-retain)*(x-old.x)*1000/dt;
  }
  stroke = {slider,x,at,speed};
}
function latchStroke(at) {
  releaseSpeed = stroke ? Math.min(1,Math.abs(stroke.speed)/1.45) *
    Math.exp(-Math.max(0,at-stroke.at-28)/90) : 0;
  stroke = null;
}
// Two coupled masses along the moving edge. The first takes the impulse,
// the other follows through the spring. Integrate with bounded substeps.
function impact(speed) {
  const k=fx.stiff/100, d=fx.damp/100;
  let a=0, b=0, va=33+60*speed, vb=9+24*speed, time=0;
  return t=>{
    while(time<t) {
      const dt=Math.min(1/480,t-time);
      const coupling=820*k*(a-b)+5*d*(va-vb);
      va-=dt*(2050*k*a+19*d*va+coupling);
      vb-=dt*(1220*k*b+17*d*vb-coupling);
      a+=va*dt;
      b+=vb*dt;
      time+=dt;
    }
    return [a,b];
  };
}
// Area-weighted STL sampling. Bias towards the moving end without concentrating
// the whole burst on the vertices of a few densely tessellated corners.
function impactEmitter(source,weights,span) {
  const pos=new T.BufferAttribute(source,3), tri=new T.Triangle();
  const cdf=[], ids=[];
  let sum=0;
  for(let i=0;i<pos.count;i+=3) {
    tri.setFromAttributeAndIndices(pos,i,i+1,i+2);
    const w=(weights[i]+weights[i+1]+weights[i+2])/3;
    const area=tri.getArea()*w*w;
    if(area>0) {sum+=area; cdf.push(sum); ids.push(i);}
  }
  if(!sum) return null;
  return ()=>{
    const pick=Math.random()*sum;
    let lo=0,hi=ids.length-1;
    while(lo<hi){
      const m=(lo+hi)>>1;
      if(cdf[m]<pick) lo=m+1; else hi=m;
    }
    const i=ids[lo];
    tri.setFromAttributeAndIndices(pos,i,i+1,i+2);
    const n=tri.getNormal(new V());
    const a=Math.sqrt(Math.random()), b=Math.random();
    const p=tri.a.clone().multiplyScalar(1-a).addScaledVector(tri.b,a*(1-b))
      .addScaledVector(tri.c,a*b).addScaledVector(n,span*.001);
    return {p,n};
  };
}

// A single draw call for turbulent dust wisps and individually drifting grains.
function puff(emit,span,energy,tint,floorZ) {
  const vertices=[], drift=[], params=[];
  const random=Math.random;
  const mistCount=fx.density ? 112 : 0;
  for(let j=0;j<mistCount+fx.grains;j++){
    const fine=j>=mistCount;
    const {p,n}=emit();
    const velocity=n.multiplyScalar(fine?.1+.35*random():.11+.08*random());
    velocity.z+=fine?.08+.2*random():.13;
    velocity.multiplyScalar(span*(.58+energy*.55)*fx.force/100);
    vertices.push(...p.toArray());
    drift.push(...velocity.toArray());
    params.push(random()**2*.14*fx.life/3.5,fx.life*(fine?.30+.51*random():.67+.28*random()),
      random()*40, fine?.001+random()*.0028:(.088+.066*random())*fx.size/100);
  }
  const g=new T.BufferGeometry();
  g.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
  g.setAttribute("drift",new T.Float32BufferAttribute(drift,3));
  g.setAttribute("data4",new T.Float32BufferAttribute(params,4));
  const m=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{age:{value:0},span:{value:span},tint:{value:tint},floorZ:{value:floorZ},
      pixels:{value:900},density:{value:fx.density/100},
      turbulence:{value:fx.turb/30},resistance:{value:.25+fx.drag/60}},
    vertexShader:`
      attribute vec3 drift;
      attribute vec4 data4;
      uniform float age,span,pixels,floorZ,turbulence,resistance;
      varying vec4 field;
      varying vec4 vState;
      void main(){
        float t=max(0.,age-data4.x), f=t/data4.y, s=data4.z;
        float mist=step(.01,data4.w);
        float drag=resistance*mix(1.7+.35*sin(s),3.8,mist);
        vec3 p=position+drift*(1.-exp(-drag*t))/drag;
        vec3 flow=position/span*6.+age*vec3(.85,-.7,.64);
        vec3 wind=vec3(.016,0.,0.)+turbulence*.014*vec3(sin(flow.y+flow.z),cos(flow.x-flow.z),sin(flow.x+flow.y));
        p+=span*t*(wind+vec3(0.,0.,mix(-.053,.009,mist)));
        p.z=max(floorZ,p.z);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        float scale=pixels*projectionMatrix[1][1]*.5/gl_Position.w;
        float growth=mix(1.,.52+1.22*sqrt(f),mist);
        gl_PointSize=clamp(data4.w*span*growth*scale,1.,320.);
        field=vec4(p/span,gl_PointSize/(scale*span));
        float alpha=smoothstep(0.,.065,t)*(1.-smoothstep(.09,1.,f));
        vState=vec4(t,s,mist,alpha);
      }`,
    fragmentShader:`
      uniform vec3 tint;
      uniform float age,density,turbulence;
      varying vec4 field;
      varying vec4 vState;
      float hash(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),u=fract(p);
        u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),
                   mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
      }
      void main(){
        if(vState.w<=0.) discard;
        vec2 uv=gl_PointCoord-.5;
        float s=vState.y,t=vState.x;
        float a=.86*(1.-smoothstep(.1,.5,length(uv)));
        float light=.72+.5*fract(s);
        if(vState.z>.5){
          // Reconstruct each sprite fragment in the same model-space noise field.
          vec3 pos=field.xyz+vec3(uv.x,-uv.y,0.)*mat3(viewMatrix)*field.w;
          vec2 q=vec2(pos.x+.37*pos.y,pos.z+.57*pos.y)*10.-age*vec2(.17,.33);
          float driftTime=age*turbulence;
          q+=.78*vec2(noise(q+driftTime*.3),noise(q+4.-driftTime*.32));
          float d=.53*noise(q)+.28*noise(q*2.15-driftTime*.45)+.13*noise(q*4.4+driftTime*.6)+.06*noise(q*9.);
          a=density*(.045+.135*smoothstep(.16,.84,d))*(1.-smoothstep(.0,.5,length(uv)));
          light=.55+.65*d;
        }
        gl_FragColor=vec4(tint*light,a*vState.w);
        #include <colorspace_fragment>
      }`
  });
  const cloud=new T.Points(g,m);
  cloud.onBeforeRender=r=>{m.uniforms.pixels.value=r.domElement.height;};
  cloud.frustumCulled=false;
  scene.add(cloud);
  return cloud;
}
let stopMotion, sliderGesture = false;
// STL has no part IDs. Group triangles sharing exact vertices. Integrate
// oriented tetrahedra relative to a nearby point to avoid world-origin error.
function solids(g){
  const pos=g.attributes.position, parent=new Int32Array(pos.count/3), seen=new Map();
  function find(i){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}
    return i;
  }
  for(let i=0;i<parent.length;i++){
    parent[i]=i;
    for(let j=3*i;j<3*i+3;j++){
      const key=pos.getX(j)+","+pos.getY(j)+","+pos.getZ(j);
      if(seen.has(key))parent[find(i)]=find(seen.get(key));else seen.set(key,i);
    }
  }
  const groups=new Map(), tri=new T.Triangle(), cross=new V(), center=new V();
  for(let i=0;i<parent.length;i++){
    const id=find(i);
    tri.setFromAttributeAndIndices(pos,i*3,i*3+1,i*3+2);
    const {a,b,c}=tri;
    if(!groups.has(id))groups.set(id,{ids:[],box:new T.Box3(),ref:a.clone(),mass:0,com:new V()});
    const p=groups.get(id);
    p.ids.push(9*i);
    p.box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    a.sub(p.ref);b.sub(p.ref);c.sub(p.ref);
    const v=a.dot(cross.crossVectors(b,c));
    p.mass+=v;
    p.com.addScaledVector(center.copy(a).add(b).add(c),v);
  }
  for(const p of groups.values()){
    p.size=p.box.getSize(new V());
    p.mid=p.box.getCenter(new V());
    if(Math.abs(p.mass)>1e-10*p.size.length()**3)p.com.multiplyScalar(.25/p.mass).add(p.ref);
    else p.com.copy(p.mid);
    if(!p.box.containsPoint(p.com))p.com.copy(p.mid);
  }
  return [...groups.values()];
}
function motionPlan(before,after,speed){
  if(Math.max(before.attributes.position.count,after.attributes.position.count)>300000)return [];
  const old=solids(before), parts=solids(after);
  if(old.length*parts.length>65536)return [];
  const pairs=[];
  for(const a of old)for(const b of parts){
    const scale=Math.max(1e-8,a.size.length()+b.size.length());
    const score=(a.mid.distanceTo(b.mid)+.65*a.size.distanceTo(b.size))/scale;
    pairs.push({a,b,score});
  }
  // Match unchanged parts first, even if the STL writer reordered them.
  const plan=[],used=new Set();
  for(const {a,b} of pairs.sort((x,y)=>x.score-y.score)){
    if(used.has(a)||used.has(b))continue;
    used.add(a);used.add(b);
    const delta=b.com.clone().sub(a.com), stretch=b.size.clone().sub(a.size);
    const span=b.size.length(), travel=delta.length()+stretch.length()*.5;
    if(travel<span*.0005||!span)continue;
    const gain=new V();
    for(let k=0;k<3;k++)gain.setComponent(k,stretch.getComponent(k)/(a.size.getComponent(k)||1));
    // Terminal velocity of the quadratic approach, in model mm/s.
    const duration=(175-62*speed)/1000;
    const velocity=delta.clone().multiplyScalar(2/duration);
    const strain=stretch.clone().multiplyScalar(2/duration);
    plan.push({a,b,delta,gain,velocity,strain,travel,span});
  }
  return plan;
}
function approach(plan,src,out,u){
  for(const {a,delta,gain} of plan){
    const {x,y,z}=a.com;
    for(const j of a.ids)for(let i=j;i<j+9;i+=3){
      out[i]=src[i]+u*(delta.x+(src[i]-x)*gain.x);
      out[i+1]=src[i+1]+u*(delta.y+(src[i+1]-y)*gain.y);
      out[i+2]=src[i+2]+u*(delta.z+(src[i+2]-z)*gain.z);
    }
  }
}
function recoil(plan,source,speed,floorZ=-Infinity){
  const weights=new Float32Array(source.length/3);
  const local=new Float32Array(source.length);
  for(const part of plan){
    const {b,span,velocity,strain}=part;
    const peak=velocity.length()+strain.length()*.5||1;
    const impulse=Math.min(.012*peak,.035*span)*fx.force/100;

    const dir=velocity.clone().normalize();
    const support=b.mid.clone();
    support.z=b.box.min.z;
    const lever=support.sub(b.com).multiplyScalar(1/span);
    // A centred stretch excites no rigid rotation. Off-centre impulses
    // excite the coupled mode about the component's own centre of mass.
    part.spin=lever.cross(dir).multiplyScalar(impulse*3/span);
    part.spring=impact(speed);
    const v=new V(), r=new V();
    for(const j of b.ids)for(let i=j;i<j+9;i+=3){
      r.fromArray(source,i).sub(b.com);
      v.set(r.x/(b.size.x||1),r.y/(b.size.y||1),r.z/(b.size.z||1)).multiply(strain).add(velocity);
      weights[i/3]=Math.min(1,v.length()/peak);
      v.multiplyScalar(impulse/peak).toArray(local,i);
    }
  }
  return {weights,apply(out,t){
    const r=new V(),v=new V(),rot=new V();
    for(const {b,spin,spring} of plan){
      const [a,c]=spring(t), fade=1-minJerk((t-.43)/.15);
      const turn=(c-a)*fade;
      for(const j of b.ids)for(let i=j;i<j+9;i+=3){
        r.fromArray(source,i).sub(b.com);
        rot.crossVectors(spin,r).multiplyScalar(turn);
        v.fromArray(local,i).multiplyScalar((.78*a+.22*c)*fade).add(rot);
        out[i]=source[i]+v.x;out[i+1]=source[i+1]+v.y;
        out[i+2]=Math.max(floorZ,source[i+2]+v.z);
      }
    }
  }};
}
function settle(oldBox, lastBox, geometry, rate=1, onComplete=null, plan=null) {
  if (still.matches || measuring || $("axis").selectedIndex || $("over").checked ||
      (!$("flex").checked && !$("chips").checked && !$("dust").checked)) return;
  const end = geometry.boundingBox;
  const span = end.getSize(new V()).length();
  const attr = geometry.attributes.position;
  if (!span || attr.count > 300000) return;
  const speed=releaseSpeed,source=attr.array.slice(),floorZ=end.min.z;
  if(!plan){
    // Effects preview simulates the same relative resize on each solid.
    const prev=geometry.clone(), pos=prev.attributes.position;
    for(const p of solids(geometry))for(const j of p.ids)for(let i=j;i<j+9;i+=3){
      for(let k=0;k<3;k++){
        const d=end.max.getComponent(k)-end.min.getComponent(k)||1;
        const f=(source[i+k]-p.box.min.getComponent(k))/(p.size.getComponent(k)||1);
        pos.array[i+k]+=((1-f)*(oldBox.min.getComponent(k)-end.min.getComponent(k))+f*(oldBox.max.getComponent(k)-end.max.getComponent(k)))*p.size.getComponent(k)/d;
      }
    }
    plan=motionPlan(prev,geometry,speed);
    prev.dispose();
  }
  if(!plan.length){onComplete?.();return;}
  const motion=recoil(plan,source,speed,end.min.z),weights=motion.weights;
  const delta=Math.max(...plan.map(p=>p.travel));
  const emit=($("dust").checked || $("chips").checked) && impactEmitter(source,weights,span);
  const life=fx.life;
  const energy=Math.min(1,.22+speed*.52+Math.abs(delta)/span*1.6);
  const tint=new T.Color($("color").value);
  let dust, debris, pieces = [], frame, start, last = 0, restored = false;
  function restore() {
    if (restored) return;
    attr.array.set(source);
    attr.needsUpdate = true;
    restored = true;
  }
  function finish() {
    cancelAnimationFrame(frame);
    restore();
    if (dust) {
      scene.remove(dust);
      dust.geometry.dispose();
      dust.material.dispose();
    }
    if (debris) {
      scene.remove(debris);
      debris.geometry.dispose();
      debris.material.dispose();
      debris.dispose();
    }
    stopMotion = null;
    draw();
  }
  function scatter() {
    const count=fx.chips;
    const shard=new T.OctahedronGeometry(1);
    const verts=shard.attributes.position;
    for(let i=0;i<verts.count;i++){
      const x=verts.getX(i), y=verts.getY(i), z=verts.getZ(i);
      verts.setXYZ(i,x+.32*y-.15*z,y+.2*x*x,z+.21*y*y);
    }
    shard.computeVertexNormals();
    debris=new T.InstancedMesh(shard,new T.MeshStandardMaterial({roughness:.89}),count);
    debris.frustumCulled=false;
    for(let j=0;j<count;j++){
      const {p,n}=emit();
      const chip=new T.Object3D(), rand=Math.random;
      const r=span*(.0018+.0044*rand()**2);
      const shape=new V(.9+rand()*1.25,.4+rand()*.45,.22+rand()*.4);
      chip.position.copy(p).addScaledVector(n,r);
      chip.rotation.set(j,2*j,3*j);
      const velocity=n.multiplyScalar(.14+rand()*.37)
        .add(new V((rand()-.5)*.24,(rand()-.5)*.24,.08+rand()*.37))
        .multiplyScalar(span*(.58+.58*energy)*fx.force/100);
      pieces.push({chip,velocity,r,shape,spin:8+rand()*25,birth:rand()**2*.17,
        life:life*(.38+rand()*.43),bounce:.28+.25*rand()});
      debris.setColorAt(j,tint.clone().multiplyScalar(.62+rand()*.6));
    }
    scene.add(debris);
  }
  function step(now) {
    start ??= now;
    const t = (now-start)*rate/1000;
    if (still.matches) return finish();
    if (!restored && $("flex").checked && t<.58) {
      motion.apply(attr.array,t);
      attr.needsUpdate = true;
    } else restore();
    if (!dust && (fx.grains || fx.density) && t<.32 && $("dust").checked && emit)
      dust=puff(emit,span,energy,tint,floorZ);
    if(dust) dust.material.uniforms.age.value=t;
    if (!debris && fx.chips && t>=.025 && t<.32 && $("chips").checked && emit) scatter();
    if (debris) {
      pieces.forEach((piece,j)=>{
        const {chip,velocity,r,shape,life,birth,bounce}=piece;
        const age=t-birth;
        let left=Math.min(.25,age,t-last);
        while(left>0) {
          const dt=Math.min(1/120,left);
          velocity.z-=span*3.35*dt;
          chip.position.addScaledVector(velocity,dt);
          if(chip.position.z<floorZ+r*.45){
            chip.position.z=floorZ+r*.45;
            velocity.z=Math.abs(velocity.z)*bounce;
            velocity.x*=.8; velocity.y*=.8;
            piece.spin*=.72;
          }
          chip.rotation.x+=piece.spin*dt;
          chip.rotation.y+=piece.spin*.6*dt;
          left-=dt;
        }
        chip.scale.copy(shape).multiplyScalar(age<0?0:r*(1-minJerk((age/life-.72)/.28)));
        chip.updateMatrix();
        debris.setMatrixAt(j,chip.matrix);
      });
      debris.instanceMatrix.needsUpdate = true;
    }
    last = t;
    if (t >= (dust || debris ? life : .58)) {
      finish();
      onComplete?.();
      return;
    }
    draw();
    frame = requestAnimationFrame(step);
  }
  stopMotion = finish;
  frame = requestAnimationFrame(step);
}
for (const id of ["flex","chips","dust","measure","axis","over"])
  $(id).addEventListener("click",()=>stopMotion?.());

// Keep the full-detail surface fixed in model coordinates across draft frames.
let dragGhost;
function clearBaseline() {
  if (!dragGhost) return;
  scene.remove(dragGhost);
  dragGhost.children[0]?.geometry.dispose();
  dragGhost.children.forEach(line => {
    line.material.dispose();
  });
  dragGhost.geometry.dispose();
  dragGhost.material.dispose();
  dragGhost = null;
}
function showBaseline(goal) {
  if (dragGhost?.geometry === goal) return;
  clearBaseline();
  const tint = 0xff9182;
  dragGhost = new T.Mesh(goal, new T.MeshBasicMaterial({
    color: tint, transparent: true, opacity: 0.16, depthTest: false, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  }));
  dragGhost.renderOrder = 4;
  // Suppress triangulation lines. Bound the temporary edge map on dense models.
  if (goal.attributes.position.count <= 75000) {
    const edges = new T.EdgesGeometry(goal,24);
    for(const [color,depthFunc,opacity] of [
      [0xff9990,T.LessEqualDepth,.84], [0xb30711,T.GreaterDepth,.94]
    ]) {
      const line=new T.LineSegments(edges,new T.LineBasicMaterial({
        color,transparent:true,opacity,depthFunc,depthWrite:false
      }));
      line.userData.alpha=opacity;
      line.renderOrder=5;
      dragGhost.add(line);
    }
  } else {
    dragGhost.material.depthTest = false;
    dragGhost.material.opacity = 0.1;
  }
  scene.add(dragGhost);
}
// Move the intact old solid in world space. Never pair STL vertices across
// renders: even a tessellation change can reorder the entire triangle soup.
function launch(origin, targetMesh) {
  const from = origin.geometry.boundingBox, to = targetMesh.geometry.boundingBox;
  const plan=motionPlan(origin.geometry,targetMesh.geometry,releaseSpeed);
  const travel=plan.length>0;
  const duration=travel?175-62*releaseSpeed:165;
  const pos=origin.geometry.attributes.position, original=travel?pos.array.slice():null;
  origin.frustumCulled=false;
  const oldMat = origin.material, newMat = targetMesh.material;
  const opacity = newMat.opacity, transparent = newMat.transparent;
  let frame, start;
  newMat.transparent = true;
  oldMat.depthWrite = !transparent;
  origin.renderOrder = 2;
  targetMesh.visible = false;
  function finish() {
    cancelAnimationFrame(frame);
    scene.remove(origin);
    oldMat.dispose();
    origin.geometry.dispose();
    clearBaseline();
    targetMesh.visible = true;
    newMat.opacity = opacity;
    newMat.transparent = transparent;
    newMat.needsUpdate = true;
    stopMotion = null;
    draw();
  }
  function step(now) {
    start ??= now;
    if (still.matches) return finish();
    const t = Math.min(1,(now-start)/duration);
    const u = t*t;
    const fade = minJerk(travel ? (t-.70)/.30 : t);
    if (travel) {
      approach(plan,original,pos.array,u);
      pos.needsUpdate=true;
    }
    oldMat.transparent = transparent || fade>0;
    oldMat.opacity = opacity*(1-fade);
    targetMesh.visible = fade>0;
    newMat.opacity = opacity*fade;
    if (dragGhost) {
      dragGhost.material.opacity = .16*(1-fade);
      for (const edge of dragGhost.children) edge.material.opacity=edge.userData.alpha*(1-fade);
    }
    if (t===1) {
      finish();
      if (travel) settle(from,to,targetMesh.geometry,1,null,plan);
      return;
    }
    draw();
    frame = requestAnimationFrame(step);
  }
  stopMotion = finish;
  frame = requestAnimationFrame(step);
}
function display(buff, reset, added = null, draft = false) {
  stopMotion?.();
  const animate = !draft && !reset && added === null && sliderGesture &&
    previousFull && JSON.stringify(params)!==fullValues;
  const origin = animate && !still.matches && !measuring && !$("axis").selectedIndex &&
    !$("over").checked && $("flex").checked && mesh?.geometry===previousFull ? mesh : null;
  const b = new DataView(buff),
    n = b.getUint32(80, true);
  if (!n || 84 + n * 50 !== buff.byteLength) throw Error("Invalid STL");
  const g = new T.BufferGeometry(),
    pos = new Float32Array(n * 9);
  for (let f = 0; f < n; f++)
    for (let j = 0; j < 9; j++)
      pos[9 * f + j] = b.getFloat32(96 + 50 * f + 4 * j, true);
  g.setAttribute("position", new T.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.computeBoundingBox();
  if (draft && !reset && previousFull && mesh?.geometry===previousFull) {
    if (JSON.stringify(params)===fullValues) {
      clearBaseline();
      g.dispose();
    } else {
      showBaseline(g);
    }
    $("dims").textContent = g.boundingBox.getSize(new V()).toArray()
      .map(x=>+x.toFixed(2)).join(" × ")+" mm";
    style();
    if (dragGhost) paintChanges(previousFull,g).catch(error=>console.warn("Change overlay unavailable",error));
    return;
  }
  box = g.boundingBox;
  const dims = box.getSize(new V()),
    center = box.getCenter(new V());
  if (reset) size = dims.length();
  const colors = new Float32Array(pos.length).fill(1);
  for (let j = 0; j < pos.length; j += 3)
    if (
      g.attributes.normal.array[j + 2] < -0.7071 &&
      pos[j + 2] > box.min.z + 0.01
    ) {
      colors[j + 1] = 0.055;
      colors[j + 2] = 0.01;
    }
  if (added !== null) {
    for(let i=0;i<colors.length;i+=3) {
      colors[i]=i<added*9?0.04:1;
      colors[i+1]=i<added*9?0.85:0.045;
      colors[i+2]=i<added*9?0.28:0.02;
    }
  }
  $("analysis").textContent = added === null ?
    (parts.length > 1 && parts.filter(p=>p.checked).length > 1 ?
      "Assembly bounds · select one part for individual fit\n" : "") + printStats(pos,dims)
    : "Exit Diff to inspect the model";
  g.setAttribute("color", new T.BufferAttribute(colors, 3));
  clearMeasure();
  if (mesh && !origin) {
    scene.remove(mesh);
    if(mesh.geometry !== previousFull) mesh.geometry.dispose();
    mesh.material.dispose();
  }
  mesh = new T.Mesh(
    g,
    new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.72 }),
  );

  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.diff = added !== null;
  scene.add(mesh);
  grid.position.set(0, 0, box.min.z - 0.08);
  floor.position.copy(grid.position);
  floor.position.z -= 0.01;
  const span = dims.length();
  key.position.copy(center).addScaledVector(new V(-1, -1, 2), span);
  key.target.position.copy(center);
  Object.assign(key.shadow.camera, {
    left: -span,
    right: span,
    top: span,
    bottom: -span,
    far: 5 * span,
  });
  key.shadow.camera.updateProjectionMatrix();
  $("dims").textContent =
    dims
      .toArray()
      .map((x) => +x.toFixed(2))
      .join(" × ") + " mm";
  if (reset) {
    target.copy(center);
    zoom = 1;
  }
  if (origin) mesh.visible = false;
  else clearBaseline();
  style();
  if (origin) launch(origin,mesh);
  if (!draft || reset) {
    if (!origin && animate && !$("flex").checked) settle(previousFull.boundingBox,box,g,1,null,motionPlan(previousFull,g,releaseSpeed));
    sliderGesture = false;
    if (!origin) previousFull?.dispose();
    previousFull = draft || added !== null ? null : g;
    fullValues = JSON.stringify(params);
  }
}
let project,
  params = {},
  parts = [],
  version = 0,
  busy = false,
  pending,
  reset = true;
function values(part) {
  return { ...params, ...(part ? { part } : {}) };
}
let generation = 0;
const badge = $("progress"),
  badgeText = $("change"),
  phase = $("phase");
let dismiss;
function feedback(state, detail) {
  clearTimeout(dismiss);
  badge.hidden = false;
  badge.dataset.state = state;
  if (detail) badgeText.textContent = detail;
  phase.textContent = state;
  if (state === "Updated")
    dismiss = setTimeout(() => (badge.hidden = true), 850);
}
function preview(draft = false, detail) {
  cancelTests();
  stopMotion?.();
  if (draft) sliderGesture = true;
  feedback(draft ? "Previewing" : "Rendering", detail || "Model");
  if (!draft || JSON.stringify(params)===fullValues) hideInk();
  markPending();
  // Let intermediate drafts finish during a continuous drag to avoid starvation.
  if (!draft || (busy && current && !current.draft && current.id === version)) {
    generation++;
    if (busy && current?.ticket) {
      api("cancel/" + current.ticket).catch(() => {});
      current.ticket = null;
    }
  }
  const id = ++version;
  pending = { id, draft, epoch: generation };
  $("slicer").hidden = true;
  if (busy) return;
  run();
}
async function run() {
  busy = true;
  jobs: while (pending) {
    const started = performance.now();
    hits = 0;
    let { id, draft, epoch } = pending;
    pending = null;
    try {
      msg("Rendering…");
      let list = parts.filter((p) => p.checked);
      if (parts.length && !list.length) throw Error("Select a part");
      let p = values(
        parts.length
          ? list.length === parts.length
            ? "All"
            : list[0].value
          : null,
      );
      if (project.code.includes("// cadaver-draft")) p.draft = draft;
      const code = project.code;
      const count =
        list.length > 1 && list.length < parts.length ? list.length : 1;
      if (difference) {
        if (count > 1) throw Error("Compare one part or all parts");
        if (draft) { feedback("Preview","Release to compare"); continue; }
        await compareMeshes(code,p,id);
        continue;
      }
      let buf = await renderPart(id, draft, p, code, 0, count);
      if (list.length > 1 && list.length < parts.length) {
        const buffers = [buf];
        for (const item of list.slice(1)) {
          if (epoch !== generation) continue jobs;
          buffers.push(
            await renderPart(
              id,
              draft,
              { ...p, part: item.value },
              code,
              buffers.length,
              count,
            ),
          );
        }
        let joined = new Uint8Array(
            84 + buffers.reduce((n, x) => n + x.byteLength - 84, 0),
          ),
          offset = 84;
        for (const item of buffers) {
          joined.set(new Uint8Array(item, 84), offset);
          offset += item.byteLength - 84;
        }
        buf = joined.buffer;
        new DataView(buf).setUint32(80, (offset - 84) / 50, true);
      }
      // Show intermediate frames from this drag, never from an older model.
      if (epoch === generation) {
        if (id === version) clearPending();
        display(buf, reset, null, draft);
        if(cameraAfterUpdate) {
          const c=cameraAfterUpdate;
          cameraAfterUpdate=null;
          yaw=c.yaw; pitch=c.pitch; zoom=c.zoom; ortho=c.ortho; size=c.size;
          target.fromArray(c.target);
          $("projection").textContent=ortho?"Orthographic":"Perspective";
          draw();
        }
        reset = false;
        if (id === version)
          requestAnimationFrame(() => {
            if (id === version) feedback(draft ? "Preview" : "Updated");
          });
        const elapsed = Math.round(performance.now() - started);
        const triangles = (buf.byteLength - 84) / 50;
        msg(project.name + ".scad · " + (draft ? "Draft" : "Ready") +
          (hits === count ? " · Cached" : "") + " · " + elapsed +
          " ms · " + triangles.toLocaleString("en-US") + " tris");
      }
    } catch (e) {
      if (id === version) {
        clearPending();
        clearBaseline();
        sliderGesture = false;
        feedback("Failed");
        msg(e.message);
        if (mesh) mesh.visible = false;
        if(previousFull && previousFull !== mesh?.geometry) previousFull.dispose();
        previousFull = null;
        $("analysis").textContent = "Preview unavailable";
        $("dims").textContent = "";
        draw();
      }
    }
  }
  busy = false;
}
function add(parent, tag, text) {
  let e = document.createElement(tag);
  if (text != null) e.textContent = text;
  parent.append(e);
  return e;
}
function option(sel, label, value) {
  let o = add(sel, "option", label);
  o.value = value;
}
const past = [], future = [], setters = new Map();
let baseline, committed, difference = "", revision, checking = false;
function snapshot() { return {...params}; }
function buttons() {
  $("undo").disabled = !past.length;
  $("redo").disabled = !future.length;
  $("swap").disabled = $("diff").disabled = !baseline;
  $("diff").textContent = difference ? "Exit diff" : "Diff";
  $("changes").textContent = baseline ? Object.keys(params)
    .filter(k => params[k] !== baseline[k])
    .map(k => k + "  " + baseline[k] + " → " + params[k]).join("\n") || "Matches reference" : "";
}
function commitEdit() {
  if (committed && Object.keys(params).some(k => params[k] !== committed[k])) {
    past.push(committed);
    if (past.length > 100) past.shift();
    future.length = 0;
  }
  committed = snapshot();
  buttons();
}
function restore(state) {
  for (const [k, set] of setters) set(state[k]);
  committed = snapshot();
  buttons();
  preview();
}
function travel(from, to) {
  commitEdit();
  if (!from.length) return;
  to.push(committed);
  restore(from.pop());
}
$("undo").onclick = () => travel(past, future);
$("redo").onclick = () => travel(future, past);
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && measuring) { clearMeasure(); draw(); return; }
  if (!e.ctrlKey || e.altKey || e.target.matches("textarea,input[type=text],input[type=number]")) return;
  const k = e.key.toLowerCase();
  if (k === "z" || k === "y") {
    e.preventDefault();
    (k === "y" || e.shiftKey ? $("redo") : $("undo")).click();
  }
});
$("pin").onclick = () => { baseline = snapshot(); buttons(); if (difference) preview(); };
$("swap").onclick = () => {
  const other = baseline;
  baseline = snapshot();
  for (const [k,set] of setters) set(other[k]);
  commitEdit();
  preview();
};
$("diff").onclick = () => {
  difference = difference ? "" : "active";
  $("legend").hidden = !difference;
  $("export").title = difference ? "Exit Diff to export" : "";
  buttons();
  preview();
};
function comparisonCode(code, state) {
  // Scope two copies separately. OpenSCAD applies the last assignments in each scope.
  const body = (name, data) => "module "+name+"(){\n"+code+"\n"+
    Object.entries(data).map(([k,v])=>k+"="+JSON.stringify(v)+";").join("\n")+"\n}\n";
  return body("cad_current",state) + body("cad_reference",{...state,...baseline});
}
function fineDrag(slider, sync, refresh) {
  slider.title = "Shift + drag for 10× finer steps";
  const normalStep = +slider.step;
  let start;
  slider.addEventListener("pointerdown", e => {
    if (!e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    slider.setPointerCapture(e.pointerId);
    start = {id:e.pointerId,x:e.clientX,value:+slider.value,step:normalStep};
    slider.step = start.step / 10;
  });
  slider.onpointermove = e => {
    if (start?.id !== e.pointerId) return;
    const value = start.value + Math.round((e.clientX-start.x)/4)*start.step/10;
    slider.value = value;
    if (+slider.value === start.last) return;
    start.last = +slider.value;
    sampleStroke(slider,e.timeStamp);
    sync(+slider.value);
    refresh(true);
  };
  slider.onlostpointercapture = e => {
    if (start?.id !== e.pointerId) return;
    latchStroke(e.timeStamp);
    slider.step = start.step;
    start = null;
    commitEdit();
    refresh();
  };
}
$("reload").onclick = () => {
  if (confirm("Reload from disk? Unsaved edits and history will be discarded."))
    fileAction(() => load("init"));
};
setInterval(async () => {
  if (checking || !revision || busy || document.hidden || $("open").disabled) return;
  checking = true;
  const doc = project;
  try {
    const stamp = await api("revision");
    if (doc === project) $("reload").hidden = stamp === revision;
  } catch { if (doc === project) msg("Source file unavailable"); }
  finally { checking = false; }
}, 2500);
async function compareMeshes(code,p,id) {
  if (/\b(use|include|rands)\b/.test(code)) throw Error("Diff requires a deterministic standalone model");
  const source = comparisonCode(code,p);
  const chunks = [];
  for (const pair of ["cad_current();cad_reference();","cad_reference();cad_current();"]) {
    if (id !== version) return;
    try {
      chunks.push(await renderPart(id,false,{},source+"difference(){"+pair+"}",chunks.length,2));
    } catch (e) {
      if (!/Current top level object is empty/i.test(e.message) ||
          e.message.split("\n").some(l=>l.includes("ERROR:")&&!l.includes("object is empty"))) throw e;
      chunks.push(new ArrayBuffer(84));
    }
  }
  if (id !== version) return;
  const [a,b]=chunks, bytes=new Uint8Array(a.byteLength+b.byteLength-84);
  bytes.set(new Uint8Array(a));
  bytes.set(new Uint8Array(b,84),a.byteLength);
  new DataView(bytes.buffer).setUint32(80,(bytes.byteLength-84)/50,true);
  clearPending();
  if (bytes.length===84) {
    if (mesh) mesh.visible=false;
    clearMeasure();
    $("dims").textContent="";
    $("analysis").textContent="No difference";
    draw();
    msg("No solid difference detected");
  } else {
    display(bytes.buffer,reset,(a.byteLength-84)/50);
    reset=false;
    msg("Difference · green added / red removed");
  }
  feedback("Updated");
}
function printStats(pos,dims) {
  let volume=0, area=0, steep=0;
  const a=new V(),b=new V(),c=new V(),normal=new V();
  for(let i=0;i<pos.length;i+=9) {
    a.fromArray(pos,i);
    b.fromArray(pos,i+3).sub(a);
    c.fromArray(pos,i+6).sub(a);
    normal.crossVectors(b,c);
    const length=normal.length();
    area+=length;
    volume+=a.dot(normal);
    if(normal.z < -0.707107*length && Math.max(pos[i+2],pos[i+5],pos[i+8])>box.min.z+0.01) steep+=length;
  }
  return ["Kobra S1 · "+(Math.max(...dims.toArray())>250.001?"Exceeds 250 mm":"Within 250 mm per axis"),
    "Solid volume ≈ "+(Math.abs(volume)/6000).toFixed(2)+" cm³",
    "Surface ≈ "+(area/200).toFixed(1)+" cm²",
    "Overhangs >45° ≈ "+(100*steep/(area||1)).toFixed(1)+"% of area",
    "Current preview · assumes a closed mesh"].join("\n");
}

function controls(saved = {}, selected) {
  setters.clear();
  past.length = future.length = 0;
  committed = null;
  let root = $("params");
  root.replaceChildren();
  $("parts").replaceChildren();
  params = {};
  parts = [];
  let pm = project.code.match(/\/\/\s*cadaver-parts:\s*(.+)/);
  if (pm) {
    add($("parts"), "h3", "Parts");
    for (let s of pm[1].split(",")) {
      let l = add($("parts"), "label"),
        cb = add(l, "input");
      cb.type = "checkbox";
      cb.value = s.trim();
      cb.checked = !selected || selected.includes(cb.value);
      cb.onchange = () => {
        reset = true;
        preview();
      };
      l.append(cb.value);
      parts.push(cb);
    }
  }
  let hidden = false,
    group = root;
  for (let line of project.code.split("\n")) {
    let title = line.match(/^\s*\/\*\s*\[([^\]]+)\]/);
    if (title) {
      hidden = title[1] === "Hidden";
      if (!hidden) {
        group = add(root, "details");
        group.open = title[1] !== "Advanced";
        add(group, "summary", title[1]);
      }
      continue;
    }
    if (/^\s*(module|function)\b|\{/.test(line)) break;
    let m = line.match(
      /^([A-Za-z_]\w*)\s*=\s*(.+?)\s*;\s*(?:\/\/\s*\[(.*?)\])?/,
    );
    if (!m || hidden) continue;
    let [, k, literal, hint] = m,
      initial;
    try {
      initial = JSON.parse(literal);
    } catch {
      continue;
    }
    if (initial === null || typeof initial === "object" || k === "__proto__")
      continue;
    let val = (params[k] =
      typeof saved[k] === typeof initial ? saved[k] : initial);
    let field = add(group, "div");
    field.className = "field";
    let label = add(
      field,
      "label",
      k[0].toUpperCase() + k.slice(1).replaceAll("_", " "),
    );
    let row = add(field, "div");
    row.className = "row";
    let numeric = typeof val === "number",
      bool = typeof val === "boolean",
      choices = hint?.includes(","),
      slider,
      input;
    if (numeric && !choices && hint) {
      let a = hint.split(":").map(Number);
      if (a.every(Number.isFinite)) {
        slider = add(row, "input");
        slider.className = "grow";
        slider.type = "range";
        slider.min = a.length === 1 ? 0 : a[0];
        slider.max = a.at(-1);
        slider.step = a.length === 3 ? a[1] : 1;
        slider.value = val;
      }
    }
    input = add(row, choices ? "select" : "input");
    input.id = "param-" + k;
    label.htmlFor = input.id;
    if (choices) {
      for (const entry of hint.split(",")) {
        let [v, t] = entry.trim().split(":");
        option(input, t || v, v);
      }
    } else {
      input.type = bool ? "checkbox" : numeric ? "number" : "text";
      if (numeric) input.step = slider?.step || "any";
    }
    if (!slider && !bool) input.className = "grow";
    function sync(x) {
      params[k] = x;
      input.value = x;
      input.checked = !!x;
      if (slider) slider.value = x;
      input.classList.toggle("changed", x !== initial);
    }
    setters.set(k,sync);
    sync(val);
    input.onchange = () => {
      if (numeric && input.value === "") sync(params[k]);
      commitEdit();
    };
    const refresh = (draft = false) =>
      preview(draft, label.textContent + "  " + params[k]);
    input.oninput = () => {
      if (numeric && input.value === "") return;
      params[k] = bool
        ? input.checked
        : numeric
          ? Number(input.value)
          : input.value;
      if (slider) slider.value = params[k];
      input.classList.toggle("changed", params[k] !== initial);
      refresh();
    };
    if (slider) {
      let sliding = false;
      slider.addEventListener("pointerdown",e=>sampleStroke(slider,e.timeStamp,true));
      slider.oninput = e => {
        sampleStroke(slider,e.timeStamp);
        sliding = true;
        sync(+slider.value);
        refresh(true);
      };
      slider.onchange = e => { latchStroke(e?.timeStamp ?? performance.now()); sliding = false; commitEdit(); refresh(); };
      // Browsers may omit change when the thumb returns to its starting value.
      const finish = () => setTimeout(()=>{ if(sliding && slider.isConnected) slider.onchange(); },0);
      slider.onpointerup = slider.onpointercancel = finish;
      slider.onblur = finish;
      fineDrag(slider,sync,refresh);
    }
    let back = add(row, "button", "↺");
    back.title = "Reset " + k;
    back.onclick = () => {
      sync(initial);
      commitEdit();
      refresh();
    };
  }
  if (!Object.keys(params).length)
    add(
      root,
      "small",
      "No editable literals found. Use Code to adjust this model.",
    );
  commitEdit();
  reset = true;
  preview();
}
function variants(name = "") {
  let s = $("variant");
  s.replaceChildren();
  option(s, "Default", "");
  for (let k of Object.keys(project.variants)) option(s, k, k);
  s.value = name;
}
$("variant").onchange = () => controls(project.variants[$("variant").value]);
$("save").onclick = async () => {
  let name = prompt("Variant name")?.trim();
  if (
    !name ||
    name === "__proto__" ||
    (Object.hasOwn(project.variants, name) && !confirm("Replace variant?"))
  )
    return;
  let v = { ...project.variants, [name]: params };
  await api("variants", v);
  project.variants = JSON.parse(JSON.stringify(v));
  variants(name);
  msg("Variant saved · parameter values only");
};
async function load(route) {
  const first=!project;
  project = await api(route);
  if(first) initEffects(project.effects || {});
  revision = project.revision;
  $("reload").hidden = true;
  baseline = null;
  difference = "";
  $("legend").hidden = true;
  $("export").title = "";
  resetCache();
  const state = project.resume;
  if (state) project.code=state.code;
  $("code").value = state?.editor ?? project.code;
  $("source").hidden = !state || state.editor===project.code;
  variants(state?.variant || "");
  baseline = state?.baseline;
  cameraAfterUpdate = state?.camera;
  controls(state?.params, state?.parts);
  await startLab();
}
async function fileAction(action) {
  cancelTests();
  const buttons = ["open", "export", "slicer"].map($);
  if (buttons.some((b) => b.disabled)) return;
  buttons.forEach((b) => (b.disabled = true));
  try {
    await action();
  } catch (error) {
    msg(error.message);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}
$("open").onclick = () => fileAction(() => load("open"));
$("tool").onclick = () => {
  $("source").hidden = true;
  $("tools").hidden = !$("tools").hidden;
  if($("tools").hidden) cancelTests();
};
$("edit").onclick = () => {
  cancelTests();
  $("tools").hidden = true;
  $("source").hidden = !$("source").hidden;
};
$("apply").onclick = () => {
  baseline = null;
  difference = "";
  $("legend").hidden = true;
  $("export").title = "";
  resetCache();
  project.code = $("code").value;
  variants();
  controls();
  $("source").hidden = true;
};
async function exportModel() {
  if (difference) return msg("Exit Diff to export the current model");
  let list = parts.length
    ? parts.filter((p) => p.checked).map((p) => p.value)
    : [null];
  if (!list.length) return msg("Select a part");

  const code = project.code,
    base = project.name + ($("variant").value ? "-" + $("variant").value : ""),
    snapshot = { ...params };
  for (let part of list) {
    msg("Rendering full resolution…");
    let payload = {
      code,
      params: { ...snapshot, ...(part ? { part } : {}) },
      name:
        (base + (part ? "-" + part : "")).replace(/[\\/:*?"<>|]/g, "_") +
        ".stl",
    };
    let r = await api("export", payload);
    if (r.warning) {
      if (!confirm(r.warning + " Export anyway?")) return msg("Cancelled");
      r = await api("export", { ...payload, accept: true });
    }
    msg("Saved " + r.saved);
    $("slicer").hidden = false;
  }
}
$("export").onclick = () => fileAction(exportModel);
$("slicer").title =
  "Choose the slicer executable on first use. Shift-click to change.";
$("slicer").onclick = (e) =>
  fileAction(async () => {
    await api("slicer", { change: e.shiftKey });
    msg("Sent to slicer");
  });
const bridge = null, panel = $("updatePanel");
let updating=false, cameraAfterUpdate;
if(bridge) {
  $("updates").hidden=false;
  $("updates").onclick=()=>panel.showModal();
  $("check").onclick=()=>bridge.postMessage("check");
  for (const id of ["automatic","download","experimental"])
    $(id).onchange=()=>bridge.postMessage("prefs:"+JSON.stringify({
      automatic:$("automatic").checked,download:$("download").checked,experimental:$("experimental").checked
    }));
  bridge.addEventListener("message",e=>{
    const data=e.data;
    $("updates").textContent=data.tag?"Update "+data.tag:"Updates";
    $("updates").classList.toggle("available",!!data.tag);
    $("updateVersion").textContent="CADAVER "+data.version;
    $("updateStatus").textContent=data.status;
    $("notes").textContent=data.notes||"";
    for (const id of ["automatic","download","experimental"]) $(id).checked=data.prefs[id];
    for (const id of ["automatic","download","experimental","check","install"]) $(id).disabled=data.running;
    $("install").hidden=!data.tag;
    $("install").textContent="Update & Restart "+data.tag;
    if (!data.running) updating=false;
  });
  panel.oncancel=e=>{if(updating)e.preventDefault()};
  $("dismissUpdate").onclick=()=>{if(!updating)panel.close()};
  $("install").onclick=async()=>{
    if(updating || busy || !project || $("open").disabled) {
      $("updateStatus").textContent="Finish the current operation first."; return;
    }
    updating=true;
    $("install").disabled=true;
    try {
      window.cadaverCheckpoint=await api("checkpoint",{
        code:project.code,editor:$("code").value,params:snapshot(),baseline,
        variant:$("variant").value,parts:parts.filter(p=>p.checked).map(p=>p.value),
        camera:{yaw,pitch,zoom,ortho,size,target:target.toArray()}
      });
      bridge.postMessage("install");
    } catch(e) {updating=false;$("install").disabled=false;$("updateStatus").textContent=e.message}
  };
  bridge.postMessage("startup");
}

let fxTimer, replayTimer, saveTimer, testing=false;
const fxFlags=["ascii","flex","chips","dust","hair"];
function storeEffects(){
  clearTimeout(saveTimer);
  const flags=Object.fromEntries(fxFlags.map(k=>[k,$(k).checked]));
  saveTimer=setTimeout(()=>api("effects",{...fx,flags,speed:$("fxRate").value})
    .catch(()=>msg("Could not save effects settings")),180);
}
function cancelTests(){
  clearTimeout(fxTimer);
  clearTimeout(replayTimer);
  $("fxLoop").checked=false;
  if(testing) stopMotion?.();
  testing=false;
}
function testImpact(){
  clearTimeout(fxTimer);
  clearTimeout(replayTimer);
  if(!mesh?.visible || busy || mesh.userData.diff || measuring || still.matches ||
      $("over").checked || $("axis").selectedIndex || mesh.geometry.attributes.position.count>300000 ||
      !($("chips").checked || $("dust").checked || $("flex").checked)){
    cancelTests();
    msg("Impact needs an idle solid up to 100k triangles, motion enabled and inspection modes off.");
    return;
  }
  stopMotion?.();
  const end=mesh.geometry.boundingBox, from=end.clone();
  from.max.z-=end.getSize(new V()).z*.5;
  testing=true;
  const old=releaseSpeed;
  releaseSpeed=.72;
  settle(from,end,mesh.geometry,+$("fxRate").value,()=>{
    testing=false;
    if($("fxLoop").checked) replayTimer=setTimeout(testImpact,280);
  });
  releaseSpeed=old;
}
function editFX(){
  storeEffects();
  if(testing || $("fxLoop").checked){
    clearTimeout(replayTimer);
    clearTimeout(fxTimer);
    fxTimer=setTimeout(testImpact,130);
  }
}
function initEffects(saved={}){
  for(const [id,,v,min,max] of fxSpec){
    const range=$("fx-"+id);
    range.value=Number.isFinite(saved[id])?Math.max(min,Math.min(max,saved[id])):v;
    range.oninput();
  }
  for(const k of fxFlags) $(k).checked=saved.flags?.[k]!==false;
  $("fxRate").value=["1","0.5","0.25"].includes(saved.speed)?saved.speed:"1";
}
for(const [id,name,v,min,max,step,unit] of fxSpec){
  const row=add($("fxRanges"),"label");
  add(row,"span",name);
  const range=add(row,"input"), out=add(row,"output");
  Object.assign(range,{id:"fx-"+id,type:"range",min,max,step,value:v});
  range.oninput=()=>{
    fx[id]=+range.value;
    out.textContent=range.value+unit;
    if(id==="hair" && fibres) {
      scene.remove(fibres);
      fibres.geometry.dispose();
      fibres.material.dispose();
      fibres=null;
    }
  };
}
$("fxPanel").oninput=e=>{
  e.stopPropagation();
  if(e.target.id==="fxLoop") return;
  if(e.target.id==="fx-hair" || e.target.id==="hair") draw();
  editFX();
};
$("fxLoop").onchange=()=> $("fxLoop").checked ? testImpact() : cancelTests();
$("fxPlay").onclick=testImpact;
$("fxReset").onclick=()=>{cancelTests();initEffects();storeEffects();draw();};
$("fxPanel").ontoggle=()=>{if(!$("fxPanel").open) cancelTests();};

let labRows=[], originalSource="", selectedRev=0, pickMode=false, anchor=null, pendingTurn=false;
function updateMark(){
  if(!anchor || !camera || document.body.classList.contains("noChat")) { $("mark").hidden=true;return; }
  camera.updateMatrixWorld();
  const p=new V(...anchor).project(camera);
  $("mark").hidden=Math.abs(p.z)>1;
  $("mark").style.left=(1+p.x)*canvas.clientWidth/2+"px";
  $("mark").style.top=(1-p.y)*canvas.clientHeight/2+"px";
}
function resetMark(){
  anchor=null; pickMode=false;
  $("pickPoint").classList.remove("active");
  $("pickPoint").textContent="＋ Pick a point";
  $("mark").hidden=true;
}
$("pickPoint").onclick=()=>{
  if(pickMode || anchor) return resetMark();
  stopMotion?.();
  pickMode=true;
  $("pickPoint").classList.add("active");
  $("pickPoint").textContent="Click a surface · Cancel";
};
canvas.addEventListener("pointerdown",e=>{
  if(!pickMode || e.button!==0) return;
  e.stopImmediatePropagation();
  if(!mesh?.visible || busy || difference || $("axis").selectedIndex) return msg("Select a finished solid with Section and Diff off.");
  const point=hit(e,mesh,camera)?.point;
  if(!point) return;
  anchor=point.toArray().map(n=>+n.toFixed(2));
  pickMode=false;
  $("pickPoint").textContent="① "+anchor.join(" / ")+" mm  ×";
  updateMark();
},true);
$("layout").onclick=()=>{
  $("layout").textContent=document.body.classList.toggle("compact")?"Split":"Compact";
};
$("chatToggle").onclick=()=>{
  document.body.classList.toggle("noChat");
  if(document.body.classList.contains("noChat")) resetMark();
};
function populate(){
  const revs=$("revisions"), feed=$("messages");
  revs.replaceChildren(); feed.replaceChildren();
  for(let i=0;i<=labRows.length;i++){
    const button=add(revs,"button",i?"V"+i:"Original");
    button.classList.toggle("selected",selectedRev===i);
    button.onclick=()=>{if(!pendingTurn && !busy) activate(i);};
    if(!i) continue;
    const row=labRows[i-1];
    add(feed,"b","YOU   /   "+(row.request.parent?"V"+row.request.parent:"ORIGINAL"));
    add(feed,"p",row.request.message).className="human";
    if(row.request.point) add(feed,"small","① "+row.request.point.join(" / ")+" mm");
    add(feed,"b","CADAVER   /   V"+i);
    add(feed,"p",row.note);
  }
  if(!labRows.length){
    add(feed,"b","START A PROJECT");
    add(feed,"p","Open a SCAD file and describe the next revision. Pick a point to include its coordinates.");
    add(feed,"p","Try offline raises the sample tray to 50 mm without contacting Codex.");
  }
  feed.scrollTop=feed.scrollHeight;
  revs.querySelector(".selected")?.scrollIntoView({block:"nearest",inline:"nearest"});
  $("demoRun").hidden=!project.code.includes("height = 30; // [12:1:110]") || project.name!=="Tray";
}
function activate(i){
  selectedRev=i;
  resetMark();
  $("code").value=i?labRows[i-1].code:originalSource;
  $("apply").onclick();
  populate();
}
async function startLab(){
  resetPhotos();
  originalSource=project.code;
  $("projectName").textContent=project.name;
  $("promptText").value="";
  resetMark();
  selectedRev=0;
  labRows=await api("lab-history");
  populate();
}
async function account(login){
  try{
    if(login){
      await api("lab-login");
      $("connection").textContent="Finish sign-in in your browser, then click Check.";
    }else{
      const data=await api("lab-status");
      $("connection").textContent=data.connected?"ChatGPT connected":"Not signed in";
    }
  }catch(e){ $("connection").textContent=e.message; }
}
$("login").onclick=()=>account(true);
$("verify").onclick=()=>account(false);
async function requestRevision(demo){
  if(pendingTurn || busy || difference) return msg("Finish the current preview first.");
  const message=demo?"Raise the tray to 50 mm.":$("promptText").value.trim();
  if(!message) return $("promptText").focus();
  if(!demo && $("code").value!==project.code.replace(/\r\n?/g,"\n")) return msg("Apply or discard your code edits first.");
  const request={photos:demo?[]:[...attached],message,code:project.code,params:snapshot(),point:anchor,parent:selectedRev};
  pendingTurn=true;
  const keys=["open","submitTurn","demoRun","apply","promptText"];
  keys.forEach(id=>$(id).disabled=true);
  $("connection").textContent=demo?"Preparing local example…":"Waiting for Codex…";
  try{
    const row=await api(demo?"lab-demo":"lab-send",request);
    labRows.push(row);
    for(const id of request.photos){attached.delete(id);const box=$(id);if(box)box.checked=false;}
    if(!demo) $("promptText").value="";
    if(JSON.stringify(request.params)===JSON.stringify(snapshot()) && $("code").value===project.code.replace(/\r\n?/g,"\n") && !busy){
      activate(labRows.length);
      $("connection").textContent="V"+row.index+" saved locally";
    } else {
      populate();
      $("connection").textContent="V"+row.index+" ready · Select to preview";
    }
  } catch(e){ $("connection").textContent=e.message; }
  finally {pendingTurn=false;keys.forEach(id=>$(id).disabled=false);}
}
$("demoRun").onclick=()=>requestRevision(true);
$("submitTurn").onclick=()=>requestRevision(false);

load("init");

const attached=new Set(), seenPhotos=new Set();
let photoEpoch=0, pairTimer, pairUntil=0, readingEpoch;
function resetPhotos(){
  ++photoEpoch;
  clearInterval(pairTimer);
  pairUntil=0;
  attached.clear();seenPhotos.clear();
  $("photos").replaceChildren();
  $("pairBox").close();$("editBox").close();$("videoReview").close();
  refreshPhotos().catch(e=>msg(e.message));
}
async function refreshPhotos(){
  const epoch=photoEpoch;
  if(readingEpoch===epoch)return;
  readingEpoch=epoch;
  try{
    for(const id of await api("lab-photos")){
      if(epoch!==photoEpoch)return;
      if(seenPhotos.has(id))continue;
      const photo=await api("lab-photo",{id});
      if(epoch!==photoEpoch)return;
      seenPhotos.add(id);
      $("pairBox").close();
      const cell=add($("photos"),"div","");
      cell.style.cssText="display:flex;align-items:center;gap:3px";
      if(photo.frames){
        const video=add(cell,"button","▶ "+photo.frames.length+" frames");
        video.style.whiteSpace="nowrap";
        video.onclick=()=>reviewVideo(id,photo);
        continue;
      }
      const box=add(cell,"input","");
      box.type="checkbox"; box.id=id;box.title="Attach to next message";
      box.style.cssText="width:16px;height:16px;accent-color:#ed5446";
      box.onchange=()=>{
        if(box.checked&&attached.size>=6){box.checked=false;msg("Select up to six photos");}
        if(box.checked)attached.add(id);else attached.delete(id);
      };
      const img=add(cell,"img","");
      img.src=photo.thumb; img.alt="Edit photo";img.title=photo.note||"Edit photo";
      img.style.cssText="width:62px;height:50px;object-fit:cover;cursor:pointer;border-radius:4px";
      img.onclick=async()=>{
        const data=await api("lab-photo",{id});
        if(epoch!==photoEpoch)return;
        const frame=$("editorPhoto");
        frame.onload=()=>frame.contentWindow.postMessage(data,location.origin);
        frame.src="/capture.html";$("editBox").showModal();
      };
    }
  }finally{if(readingEpoch===epoch)readingEpoch=null;}
}
$("pair").onclick=async()=>{
  if(Date.now()<pairUntil)return $("pairBox").showModal();
  const epoch=photoEpoch;
  try{
    const {url}=await api("lab-pair");
    if(epoch!==photoEpoch)return;
    const qr=qrcode(0,"M");qr.addData(url);qr.make();
    $("qr").innerHTML=qr.createImgTag(6,24);
    $("qr").style.cssText="background:white;text-align:center";
    $("pairBox").showModal();
    pairUntil=Date.now()+600000;
    clearInterval(pairTimer);
    pairTimer=setInterval(()=>{
      if(Date.now()>pairUntil){clearInterval(pairTimer);$("pairBox").close();}
      refreshPhotos().catch(e=>msg(e.message));
    },1600);
  }catch(e){msg(e.message);}
};
$("stopPair").onclick=async()=>{await api("lab-stop");pairUntil=0;clearInterval(pairTimer);$("pairBox").close();await refreshPhotos();};
$("hidePair").onclick=()=>$("pairBox").close();
$("closeEdit").onclick=()=>$("editBox").close();
window.addEventListener("message",async e=>{
  if(e.origin!==location.origin||e.source!==$("editorPhoto").contentWindow||!$("editBox").open)return;
  try{await api("lab-save-photo",e.data);$("editBox").close();await refreshPhotos();}
  catch(err){msg(err.message);}
});

let videoSession=0;
async function reviewVideo(id,data){
 const epoch=++videoSession,dialog=$("videoReview"),status=$("speechStatus"),text=$("speechText"),brief=$("briefText");
 const live=()=>epoch===videoSession&&dialog.open;
 const projectEpoch=photoEpoch;
 const stored=await api("lab-review",{id});
 if(epoch!==videoSession||projectEpoch!==photoEpoch)return;
 for(const c of [text,brief,$("videoFrames"),$("speechRetry"),$("draftBrief"),$("useBrief")])c.inert=false;
 const selected=new Set(stored.frames??data.frames.map((_,i)=>i).filter(i=>i%Math.ceil(data.frames.length/20)===0));
 let saving=Promise.resolve();
 function save(){
   const data={text:text.value,brief:brief.value,frames:[...selected]};
   saving=saving.then(()=>projectEpoch===photoEpoch&&api("lab-review",{id,data})).catch(e=>status.textContent=e.message);
 }
 text.value=stored.text||"";brief.value=stored.brief||"";
 text.oninput=brief.oninput=save;
 const preview=i=>$("videoStill").src=data.frames[i].image;
 const buttons=$("videoFrames");buttons.replaceChildren();
 function update(){
   status.textContent=selected.size+" / 24 frames selected";
   $("draftBrief").disabled=selected.size>24;
 }
 data.frames.forEach((f,i)=>{
  const b=add(buttons,"button","");add(b,"img","").src=f.thumb;add(b,"span",f.time.toFixed(1)+" s");
  b.setAttribute("aria-pressed",selected.has(i));
  b.onmouseenter=b.onfocus=()=>preview(i);
  b.onclick=()=>{
   preview(i);if(selected.has(i))selected.delete(i);else selected.add(i);
   b.setAttribute("aria-pressed",selected.has(i));update();save();
  };
 });
 text.onclick=()=>{
  const match=text.value.slice(0,text.selectionStart).split("\n").pop().match(/\[([\d.]+)s\]/);
  if(!match)return;
  const t=+match[1];
  const i=data.frames.reduce((best,f,i)=>Math.abs(f.time-t)<Math.abs(data.frames[best].time-t)?i:best,0);
  preview(i);buttons.children[i].scrollIntoView({block:"nearest",inline:"center"});
 };
 $("exitVideo").onclick=()=>dialog.close();
 $("useBrief").onclick=()=>{
  if(!brief.value.trim())return;
  const msg=$("promptText"),next=[msg.value,brief.value].filter(Boolean).join("\n");
  if(next.length>msg.maxLength){status.textContent="Shorten the instructions first.";return;}
  msg.value=next;dialog.close();msg.focus();
 };
 async function run(local){
  if(!local&&!text.value.trim()){status.textContent="Add a transcript first.";return;}
  if(local&&text.value&&!confirm("Replace your edited transcript?"))return;
  const controls=[text,brief,buttons,$("speechRetry"),$("draftBrief"),$("useBrief")];
  controls.forEach(c=>c.inert=true);
  status.textContent=local?"Transcribing Swedish locally…":"Drafting instructions in Codex…";
  try{
   const result=local?await api("lab-speech",{id}):await api("lab-brief",{id,transcript:text.value,frames:[...selected].sort((a,b)=>a-b)});
   if(!live())return;
   if(local)text.value=result.text;else brief.value=result.note;
   save();update();
   if(local&&!text.value)status.textContent="No speech found. Enter the measurements manually.";
   if(!local)brief.focus();
  }catch(e){if(live())status.textContent=e.message;}
  finally{if(epoch===videoSession)controls.forEach(c=>c.inert=false);}
 }
 $("speechRetry").onclick=()=>run(true);$("draftBrief").onclick=()=>run(false);
 preview(0);update();dialog.showModal();
 if(!text.value)run(true);
}
