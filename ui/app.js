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
// Pick roots by surface area, independent of tessellation density.
let fibres;
function makeFibres(g) {
  const pos=g.attributes.position, tri=new T.Triangle(), cumulative=[];
  let area=0, seed=19377;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<pos.count;i+=3) {
    tri.setFromAttributeAndIndices(pos,i,i+1,i+2);
    area+=tri.getArea();
    cumulative.push(area);
  }
  const lines=[], colors=[], span=g.boundingBox.getSize(new V()).length();
  for(let j=0;j<68 && area>0;j++) {
    const pick=rand()*area;
    let lo=0,hi=cumulative.length-1;
    while(lo<hi) {
      const mid=(lo+hi)>>1;
      if(cumulative[mid]<pick) lo=mid+1; else hi=mid;
    }
    const i=lo*3;
    tri.setFromAttributeAndIndices(pos,i,i+1,i+2);
    const n=tri.getNormal(new V());
    if(n.z<-.6) continue;
    const a=Math.sqrt(rand()), b=rand();
    const root=tri.a.clone().multiplyScalar(1-a).addScaledVector(tri.b,a*(1-b)).addScaledVector(tri.c,a*b);
    const tangent=new V(rand()-.5,rand()-.5,rand()-.5).cross(n).normalize();
    const length=span*(.004+.011*rand());
    const hue=new T.Color(rand()<.22?0xb33a28:0x30191a);
    let last=root;
    for(let k=1;k<=6;k++){
      const u=k/6;
      const tip=root.clone().addScaledVector(n,length*u*(1-.46*u))
        .addScaledVector(tangent,length*u*u*.72);
      tip.z-=length*u*u*.17;
      lines.push(...last.toArray(),...tip.toArray());
      for(const f of [u-1/6,u]) colors.push(hue.r,hue.g,hue.b,1-f*f);
      last=tip;
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(lines,3));
  geo.setAttribute("color",new T.Float32BufferAttribute(colors,4));
  return new T.LineSegments(geo,new T.LineBasicMaterial({transparent:true,vertexColors:true,depthWrite:false}));
}
function detailLayer() {
  if(fibres && fibres.userData.owner!==mesh?.geometry) {
    scene.remove(fibres);
    fibres.geometry.dispose();
    fibres.material.dispose();
    fibres=null;
  }
  const visible=zoom>1.55 && mesh?.visible && !mesh.userData.diff && !measuring &&
    !stopMotion && !dragGhost && $("hair").checked && !$("axis").selectedIndex &&
    !$("wire").checked && !$("over").checked && !$("ghost").checked;
  if(visible && !fibres) {
    fibres=makeFibres(mesh.geometry);
    fibres.userData.owner=mesh.geometry;
    scene.add(fibres);
  }
  if(fibres) {
    fibres.visible=!!visible;
    fibres.material.opacity=.83*minJerk((zoom-1.55)/.85);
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
  let a=0, b=0, va=33+60*speed, vb=9+24*speed, time=0;
  return t=>{
    while(time<t) {
      const dt=Math.min(1/480,t-time);
      const coupling=820*(a-b)+5*(va-vb);
      va-=dt*(2050*a+19*va+coupling);
      vb-=dt*(1220*b+17*vb-coupling);
      a+=va*dt;
      b+=vb*dt;
      time+=dt;
    }
    return [a,b];
  };
}
// Fine suspended grit with drag, a small upward impulse and a fading soft core.
function puff(source,rim,span,speed) {
  const count=82+Math.round(58*speed), vertices=[], drift=[], sizes=[];
  for(let i=0;i<count;i++) {
    const index=rim[Math.floor(Math.random()*rim.length)];
    vertices.push(source[index],source[index+1],source[index+2]);
    const v=(.18+.36*Math.random())*(.78+.5*speed)*span;
    drift.push((Math.random()-.5)*v,(Math.random()-.5)*v,(.09+.52*Math.random())*v);
    sizes.push(1.7+Math.random()**3*10);
  }
  const g=new T.BufferGeometry();
  g.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
  g.setAttribute("drift",new T.Float32BufferAttribute(drift,3));
  g.setAttribute("diameter",new T.Float32BufferAttribute(sizes,1));
  const m=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{age:{value:0},span:{value:span}},
    vertexShader:`
      attribute vec3 drift;
      attribute float diameter;
      uniform float age,span;
      varying float strength;
      void main(){
        vec3 p=position+drift*(1.-exp(-4.*age))*.25;
        p.z-=span*.09*age*age;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize=diameter*(1.+age*1.6);
        strength=(1.-smoothstep(.06,.68,age))*(.76-.045*diameter);
      }`,
    fragmentShader:`
      varying float strength;
      void main(){
        float r=length(gl_PointCoord-.5);
        gl_FragColor=vec4(1.,.79,.57,strength*(1.-smoothstep(.02,.5,r)));
      }`
  });
  const cloud=new T.Points(g,m);
  cloud.frustumCulled=false;
  scene.add(cloud);
  return cloud;
}
let stopMotion, sliderGesture = false;
function settle(oldBox, lastBox, geometry) {
  if (still.matches || measuring || $("axis").selectedIndex || $("over").checked ||
      (!$("flex").checked && !$("chips").checked && !$("dust").checked)) return;
  const end = geometry.boundingBox;
  const span = end.getSize(new V()).length();
  const attr = geometry.attributes.position;
  if (!span || attr.count > 300000) return;
  let axis = 0, side = 0, delta = 0;
  for (let k=0;k<3;k++) for (const sign of [-1,1]) {
    const edge = sign > 0 ? "max" : "min";
    const change = end[edge].getComponent(k) - oldBox[edge].getComponent(k);
    if (Math.abs(change) > Math.abs(delta)) {
      axis = k; side = sign; delta = change;
    }
  }
  if (Math.abs(delta) < span*0.0005) return;
  const extent = end.getSize(new V()).getComponent(axis);
  if (extent < 0.001) return;
  const lo = end.min.getComponent(axis), floorZ = end.min.z;
  const speed = releaseSpeed;
  const spring = impact(speed);
  const amp = Math.min(Math.abs(delta)*.22,span*.033,extent*.102)*(.52+.48*speed);
  const cross = axis===0 ? 1 : 0;
  const base = end.min.getComponent(cross);
  const width = end.max.getComponent(cross)-base || 1;
  const source = attr.array.slice(), bend = (axis+1)%2;
  const travel = [0,1,2].map(k => {
    const a = end.min.getComponent(k), width = end.max.getComponent(k)-a;
    const clamp = x => Math.max(-width*.35,Math.min(width*.35,x));
    return [clamp(lastBox.min.getComponent(k)-a),clamp(lastBox.max.getComponent(k)-end.max.getComponent(k)),a,width];
  });
  const blend = new Float32Array(attr.count);
  const weights = new Float32Array(attr.count);
  const shift = new Float32Array(source.length);
  const rim = [];
  for(let i=0;i<source.length;i+=3) {
    const f = (source[i+axis]-lo)/extent;
    const w = side>0 ? f : 1-f;
    weights[i/3] = w;
    blend[i/3] = (source[i+cross]-base)/width;
    if (w>.94) rim.push(i);
    for(let k=0;k<3;k++) {
      const [a,b,start,length] = travel[k];
      shift[i+k] = a+(b-a)*(source[i+k]-start)/(length||1);
    }
  }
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
    const count = Math.min(26, 4+Math.round(amp/span*1800));
    debris = new T.InstancedMesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial(),count);
    debris.frustumCulled = false;
    for(let j=0;j<count;j++) {
      const i = rim[Math.floor(Math.random()*rim.length)];
      const chip = new T.Object3D();
      chip.position.fromArray(source,i);
      const r = span*(.0016+Math.random()*.0028);
      chip.scale.set(r*1.6,r*.72,r);
      const velocity = new V(Math.random()-.5,Math.random()-.5,.2+Math.random()*.45)
        .multiplyScalar(span*(.38+.35*speed));
      if(axis!==2) velocity.setComponent(axis,side*span*(.09+Math.random()*.22));
      chip.rotation.set(j,2*j,3*j);
      pieces.push({chip,velocity,r,spin:8+Math.random()*15});
      debris.setColorAt(j,new T.Color(j%4 ? 0xf03c30 : 0xffdfb2));
    }
    scene.add(debris);
  }
  function step(now) {
    start ??= now;
    const t = (now-start)/1000;
    if (still.matches) return finish();
    if (!restored && $("flex").checked && t<.58) {
      const [a,b] = spring(t);
      const pull = (1+34*t)*Math.exp(-34*t);
      const bow = (b-a)*.52;
      for(let i=0;i<source.length;i+=3) {
        const w = weights[i/3];
        const kick = a+(b-a)*blend[i/3];
        for(let k=0;k<3;k++) attr.array[i+k] = source[i+k]+shift[i+k]*pull;
        attr.array[i+axis] += Math.sign(delta)*amp*kick*w;
        attr.array[i+bend] += Math.sign(delta)*amp*bow*w*(2.5-2*w);
        attr.array[i+2] = Math.max(floorZ,attr.array[i+2]);
      }
      attr.needsUpdate = true;
    } else restore();
    if (!dust && t<.32 && $("dust").checked && rim.length)
      dust=puff(source,rim,span,speed);
    if(dust) dust.material.uniforms.age.value=t;
    if (!debris && t>=.045 && t<.32 && $("chips").checked && rim.length) scatter();
    if (debris) {
      const dt = Math.min(.035,t-last);
      pieces.forEach(({chip,velocity,r,spin},j)=>{
        velocity.z -= span*5.8*dt;
        chip.position.addScaledVector(velocity,dt);
        if (chip.position.z < floorZ+r) {
          chip.position.z = floorZ+r;
          velocity.z = Math.abs(velocity.z)*.26;
          velocity.multiplyScalar(.77);
        }
        chip.rotation.x += spin*dt;
        chip.rotation.y += spin*.6*dt;
        chip.scale.set(1.6,.72,1).multiplyScalar(r*(1-minJerk((t-.57)/.28)));
        chip.updateMatrix();
        debris.setMatrixAt(j,chip.matrix);
      });
      debris.instanceMatrix.needsUpdate = true;
    }
    last = t;
    if (t >= (debris ? .85 : dust ? .68 : .58)) return finish();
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
  const size0 = from.getSize(new V()), size1 = to.getSize(new V());
  const distance = Math.max(from.min.distanceTo(to.min),from.max.distanceTo(to.max));
  const travel = distance > size1.length()*.001 && Math.min(...size0.toArray())>0;
  const duration = travel ? 175-62*releaseSpeed : 165;
  const ratio = travel ? size1.divide(size0) : new V(1,1,1);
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
      origin.scale.setScalar(1).lerp(ratio,u);
      origin.position.copy(from.min).lerp(to.min,u)
        .sub(from.min.clone().multiply(origin.scale));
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
      if (travel) settle(from,to,targetMesh.geometry);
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
    if (!origin && animate && !$("flex").checked) settle(previousFull.boundingBox,box,g);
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
  project = await api(route);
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
}
async function fileAction(action) {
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
};
$("edit").onclick = () => {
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
const bridge = window.chrome?.webview, panel = $("updatePanel");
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

load("init");
