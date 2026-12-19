#![cfg_attr(windows, windows_subsystem = "windows")]
mod lab;
mod capture;
use serde_json::{json, Value};
use std::{
    collections::hash_map::RandomState,
    fs,
    hash::{BuildHasher, Hasher},
    io::Read,
    path::PathBuf,
    process::Command,
    time::{Duration, Instant},
};
use tiny_http::{Header, Response, Server};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn command(p: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(p);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    c
}
fn effects_path() -> PathBuf {
    std::env::var_os("LOCALAPPDATA").map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir).join("CADAVER").join("effects.json")
}
fn home() -> PathBuf {
    std::env::current_exe()
        .unwrap()
        .parent()
        .unwrap()
        .to_owned()
}
fn nonce() -> String {
    format!(
        "{:016x}{:016x}",
        RandomState::new().build_hasher().finish(),
        RandomState::new().build_hasher().finish()
    )
}
#[cfg(windows)]
mod dialog;
#[cfg(windows)]
use dialog::pick;
#[cfg(not(windows))]
fn pick(_: &str, _: &str, _: &str) -> Result<PathBuf> {
    Err("File picker requires Windows".into())
}
// A cancellation can arrive before its preview is dequeued. Keep only recent
// tickets and scope them to the window. Exports never consult this queue.
type Stops = std::sync::Arc<std::sync::Mutex<std::collections::VecDeque<(String, String)>>>;
fn take_stop(stops: &Stops, window: &str, ticket: &str) -> bool {
    let mut list = stops.lock().unwrap();
    if let Some(i) = list.iter().position(|(w,t)| w == window && t == ticket) {
        list.remove(i);
        return true;
    }
    false
}

fn preview_output(c: &mut Command, stop: impl Fn() -> bool) -> Result<std::process::Output> {
    use std::process::Stdio;
    if stop() { return Err("Preview superseded".into()); }
    let mut child = c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn()?;
    // Drain diagnostics while polling so large OpenSCAD logs cannot block exit.
    let mut pipe = child.stderr.take().unwrap();
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        pipe.read_to_end(&mut bytes).map(|_| bytes)
    });
    let status = loop {
        if let Some(status) = child.try_wait()? { break status; }
        if stop() {
            // openscad.com can launch openscad.exe on Windows.
            #[cfg(windows)]
            if let Some(root) = std::env::var_os("SystemRoot") {
                let _ = command(PathBuf::from(root).join("System32/taskkill.exe"))
                    .args(["/T","/F","/PID"]).arg(child.id().to_string())
                    .stdout(Stdio::null()).stderr(Stdio::null()).status();
            }
            let _ = child.kill();
            let _ = child.wait();
            let _ = reader.join();
            return Err("Preview superseded".into());
        }
        std::thread::sleep(Duration::from_millis(12));
    };
    let stderr = reader.join().map_err(|_| "Reading OpenSCAD diagnostics failed")??;
    Ok(std::process::Output { status, stderr, stdout: Vec::new() })
}

struct Project {
    stops: Stops,
    window: String,
    path: PathBuf,
    last: Option<PathBuf>,
    resume: Option<Value>,
}
impl Project {
    fn side(&self) -> PathBuf {
        self.path.with_extension("cadaver.json")
    }
    fn revision(&self) -> Result<String> {
        let m = fs::metadata(&self.path)?;
        Ok(format!("{:?}-{}", m.modified()?, m.len()))
    }
    fn api(&mut self, route: &str, v: Value) -> Result<Vec<u8>> {
        match route {
            "effects" => {
                let path = effects_path();
                let data = serde_json::to_vec(&v)?;
                if !v.is_object() || data.len() > 4096 { return Err("Invalid effects settings".into()); }
                fs::create_dir_all(path.parent().unwrap())?;
                fs::write(path, data)?;
                Ok(b"{}".to_vec())
            }
            "open" | "init" => {
                let p = if route == "open" {
                    pick(&self.window, "open", "")?
                } else {
                    self.path.clone()
                };
                let code = fs::read_to_string(&p)?;
                let side = p.with_extension("cadaver.json");
                let presets: Value = if side.exists() {
                    serde_json::from_slice(&fs::read(side)?)?
                } else {
                    json!({})
                };
                if !presets.is_object() {
                    return Err("Invalid variant file".into());
                }
                let effects = fs::read(effects_path()).ok()
                    .and_then(|b| serde_json::from_slice::<Value>(&b).ok()).unwrap_or_default();
                capture::close();
                self.path = p;
                self.last = None;
                Ok(serde_json::to_vec(
                    &json!({"effects":effects,"name":self.path.file_stem().unwrap().to_string_lossy(),"code":code,"resume":self.resume.take(),"revision":self.revision()?,"variants":presets}),
                )?)
            }
            "checkpoint" => {
                let id = nonce();
                let file = home().join(format!("resume-{id}.json"));
                let bytes = serde_json::to_vec(&json!({"path":self.path,"state":v}))?;
                fs::write(file, bytes)?;
                Ok(serde_json::to_vec(&id)?)
            }
            "revision" => Ok(serde_json::to_vec(&self.revision()?)?),
            "variants" => {
                let f = self.side();
                let tmp = f.with_extension(format!("{}.tmp", nonce()));
                fs::write(&tmp, serde_json::to_vec_pretty(&v)?)?;
                fs::rename(tmp, f)?;
                Ok(vec![])
            }
            "render" | "export" => {
                let dir = self.path.parent().unwrap();
                let id = nonce();
                let src = dir.join(format!(".cadaver-{id}.scad"));
                let target = std::env::temp_dir().join(format!("{id}.stl"));

                let mut c = command(if cfg!(windows) {
                    home().join("OpenSCAD-2026.12.14-x86-64/openscad.com")
                } else {
                    "openscad".into()
                });
                c.current_dir(dir)
                    .args(["--backend", "Manifold", "--export-format", "binstl", "-o"])
                    .arg(&target);
                for (k, val) in v["params"].as_object().ok_or("Missing parameters")? {
                    if !k.chars().all(|x| x.is_ascii_alphanumeric() || x == '_') {
                        return Err("Invalid name".into());
                    }
                    c.arg("-D").arg(format!("{k}={val}"));
                }
                fs::write(&src, v["code"].as_str().ok_or("Missing source")?)?;
                c.arg(&src);
                let output = if route == "render" {
                    let ticket = v["ticket"].as_str().unwrap_or("");
                    preview_output(&mut c, || take_stop(&self.stops, &self.window, ticket))
                } else {
                    c.output().map_err(Into::into)
                };
                let _ = fs::remove_file(src);
                if output.is_err() { let _ = fs::remove_file(&target); }
                let out = output?;
                let data = fs::read(&target);
                let _ = fs::remove_file(target);
                let log = String::from_utf8_lossy(&out.stderr);
                if !out.status.success() || data.is_err() || log.contains("ERROR:") {
                    return Err(log.into_owned().into());
                }
                let data = data?;
                if route == "render" {
                    return Ok(data);
                }
                let warnings = check(&data)?;
                if !warnings.is_empty() && v["accept"] != true {
                    return Ok(json!({"warning":warnings}).to_string().into_bytes());
                }
                let dest = pick(
                    &self.window,
                    "save",
                    v["name"].as_str().unwrap_or("model.stl"),
                )?;
                if !dest
                    .extension()
                    .is_some_and(|x| x.eq_ignore_ascii_case("stl"))
                {
                    return Err("Select an STL file".into());
                }
                fs::write(&dest, data)?;
                self.last = Some(dest.clone());
                Ok(json!({"saved":dest}).to_string().into_bytes())
            }
            "slicer" => {
                let f = home().join("slicer.txt");
                let mut exe = PathBuf::from(fs::read_to_string(&f).unwrap_or_default());
                if !exe.is_file() || v["change"] == true {
                    exe = pick(&self.window, "slicer", "")?;
                    fs::write(f, exe.to_string_lossy().as_bytes())?
                }
                Command::new(exe)
                    .arg(self.last.as_ref().ok_or("Export first")?)
                    .spawn()?;
                Ok(vec![])
            }
            _ => Err("Unknown request".into()),
        }
    }
}
fn check(data: &[u8]) -> Result<String> {
    use std::collections::HashMap;
    let mut edges = HashMap::new();
    let mut lo = [f32::INFINITY; 3];
    let mut hi = [f32::NEG_INFINITY; 3];
    if data.len() < 134
        || data.len() != 84 + 50 * u32::from_le_bytes(data[80..84].try_into()?) as usize
    {
        return Err("Invalid binary STL".into());
    }
    for tri in data[84..].chunks_exact(50) {
        let mut pts = [[0u32; 3]; 3];
        for (i, b) in tri[12..48].chunks_exact(4).enumerate() {
            let n = f32::from_le_bytes(b.try_into()?);
            if !n.is_finite() {
                return Err("Invalid coordinate".into());
            }
            let a = i % 3;
            lo[a] = lo[a].min(n);
            hi[a] = hi[a].max(n);
            pts[i / 3][a] = if n == 0. { 0 } else { n.to_bits() };
        }
        for i in 0..3 {
            let (a, b) = (pts[i], pts[(i + 1) % 3]);
            let e = edges.entry((a.min(b), a.max(b))).or_insert((0i32, 0i32));
            e.0 += 1;
            e.1 += if a < b { 1 } else { -1 };
        }
    }
    let mut msg = String::new();
    if edges.values().any(|e| *e != (2, 0)) {
        msg.push_str("Open, non-manifold or inconsistently oriented edges. ")
    }
    if (0..3).any(|i| hi[i] - lo[i] > 250.001) {
        msg.push_str("Exceeds Kobra S1 build volume (250 mm per axis) in this orientation.")
    }
    Ok(msg)
}
// The first ICO entry is the 256px PNG used in the toolbar.
fn portrait() -> &'static [u8] {
    let ico = include_bytes!("../CADAVER.ico");
    let start = u32::from_le_bytes(ico[18..22].try_into().unwrap()) as usize;
    let size = u32::from_le_bytes(ico[14..18].try_into().unwrap()) as usize;
    &ico[start..start + size]
}

fn main() -> Result<()> {
    let path = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| home().join("Tray.scad"));
    let mut project = Project {
        stops: Stops::default(),
        window: String::new(),
        path: std::path::absolute(path)?,
        last: None,
        resume: None,
    };
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--self-test")) {
        project.path = home().join("Tray.scad");
        let init: Value = serde_json::from_slice(&project.api("init", Value::Null)?)?;
        for part in ["Tray", "Lid"] {
            let bytes = project.api(
                "render",
                json!({"code":init["code"],"params":{"part":part,"width":135}}),
            )?;
            if !check(&bytes)?.is_empty() {
                return Err("Sample mesh failed checks".into());
            }
            let mut min = f32::INFINITY;
            let mut max = f32::NEG_INFINITY;
            for t in bytes[84..].chunks_exact(50) {
                for v in t[12..48].chunks_exact(12) {
                    let x = f32::from_le_bytes(v[..4].try_into()?);
                    min = min.min(x);
                    max = max.max(x);
                }
            }
            if (max - min - 135.).abs() > 0.01 {
                return Err("Unexpected sample width".into());
            }
        }
        return Ok(());
    }
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--resume")) {
        let id = std::env::args().nth(2).ok_or("Missing session")?;
        if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Invalid session".into());
        }
        let file = home().join(format!("resume-{id}.json"));
        let session: Value = serde_json::from_slice(&fs::read(&file)?)?;
        project.path = PathBuf::from(session["path"].as_str().ok_or("Missing path")?);
        project.resume = Some(session["state"].clone());
        if project.path.is_file() {
            let _ = fs::remove_file(file);
        }
    }
    if std::env::args_os().nth(1).as_deref()==Some(std::ffi::OsStr::new("--lab-test")){
        let sample=home().join("Tray.scad");
        let code=fs::read_to_string(&sample)?;
        let result=lab::run(sample.clone(),"lab-demo",json!({"code":code}))?;
        let row:Value=serde_json::from_slice(&result)?;
        assert!(row["code"].as_str().unwrap().contains("height = 50;"));
        assert_eq!(fs::read_to_string(&sample)?,code);
        assert!(lab::run(sample.clone(),"lab-history",Value::Null)?.len()>2);
        let status=lab::run(sample,"lab-status",Value::Null)?;
        assert_eq!(serde_json::from_slice::<Value>(&status)?["connected"],false);
        return Ok(());
    }
    let server = Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let host = server.server_addr().to_string();
    let token = nonce();
    let url = format!("http://{host}/#{token}");
    let mut native = if cfg!(windows) {
        command(home().join("Window.exe"))
            .arg(&url)
            .arg(env!("CARGO_PKG_VERSION"))
            .arg(std::process::id().to_string())
            .spawn()
            .ok()
    } else {
        println!("{url}");
        None
    };
    // Receive cancellation even when the serial project loop is busy in OpenSCAD.
    let (send, incoming) = std::sync::mpsc::channel();
    let expected = token.clone();
    let address = host.clone();
    let stops = project.stops.clone();
    std::thread::spawn(move || {
        for req in server.incoming_requests() {
            if let Some(ticket) = req.url().strip_prefix("/cancel/") {
                let header = |key: &'static str| req.headers().iter()
                    .find(|h| h.field.equiv(key)).map(|h| h.value.as_str()).unwrap_or("");
                let window = header("X-Window");
                let valid = req.method().as_str() == "POST" && header("Host") == address
                    && header("X-Cadaver") == expected && !window.is_empty()
                    && window.len() <= 64 && ticket.len() == 36;
                if valid {
                    let mut list = stops.lock().unwrap();
                    if list.len() >= 128 { list.pop_front(); }
                    list.push_back((window.to_owned(),ticket.to_owned()));
                }
                let _ = req.respond(Response::empty(if valid { 204 } else { 403 }));
            } else if send.send(req).is_err() { break; }
        }
    });
    let mut fallback = cfg!(windows) && native.is_none();
    let mut last = Instant::now();
    let mut windows = std::collections::HashSet::<String>::new();
    let mut closing: Option<Instant> = None;
    let (closed, events) = std::sync::mpsc::channel::<String>();
    while !windows.is_empty() || last.elapsed().as_secs() < 180 {
        if let Some(window) = native.as_mut() {
            if let Some(status) = window.try_wait()? {
                if status.success() || !windows.is_empty() {
                    break;
                }
                native = None;
                fallback = true;
            }
        }
        if fallback {
            fallback = false;
            let edge = ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"]
                .iter()
                .filter_map(std::env::var_os)
                .map(|p| PathBuf::from(p).join("Microsoft/Edge/Application/msedge.exe"))
                .find(|p| p.exists());
            if let Some(e) = edge {
                Command::new(e).arg(format!("--app={url}")).spawn()?;
            } else {
                command("rundll32.exe")
                    .args(["url.dll,FileProtocolHandler", &url])
                    .spawn()?;
            }
        }
        for id in events.try_iter() {
            if windows.remove(&id) && windows.is_empty() {
                closing = Some(Instant::now());
            }
        }
        if closing.is_some_and(|t| t.elapsed() >= Duration::from_secs(2)) {
            break;
        }
        let mut req = match incoming.recv_timeout(Duration::from_millis(250)) {
            Ok(req) => req,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        };
        let header = |key: &'static str| {
            req.headers()
                .iter()
                .find(|h| h.field.equiv(key))
                .map(|h| h.value.as_str())
                .unwrap_or("")
        };
        let route = req.url().trim_start_matches('/').to_owned();
        let ok = header("Host") == host
            && header("X-Cadaver") == token
            && req.method().as_str() == "POST";
        let window = header("X-Window").to_owned();
        if ok && route == "watch" && !window.is_empty() {
            if windows.insert(window.clone()) {
                closing = None;
                let tx = closed.clone();
                std::thread::spawn(move || {
                    use std::io::Write;
                    let mut stream = req.into_writer();
                    let _=stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
                    while stream
                        .write_all(b": alive\n\n")
                        .and_then(|_| stream.flush())
                        .is_ok()
                    {
                        std::thread::sleep(Duration::from_millis(400));
                    }
                    let _ = tx.send(window);
                });
                continue;
            }
        }
        let mut status = 200;
        let (mime, bytes) = match route.as_str() {
            "" => (
                "text/html; charset=utf-8",
                include_bytes!("../ui/index.html").to_vec(),
            ),
            "capture.html" => ("text/html; charset=utf-8",include_bytes!("../ui/capture.html").to_vec()),
            "qr.js" => ("text/javascript",include_bytes!("../ui/qr.js").to_vec()),
            "app.js" => ("text/javascript", include_bytes!("../ui/app.js").to_vec()),
            "three.js" => (
                "text/javascript",
                include_bytes!("../ui/three.min.js").to_vec(),
            ),
            "portrait.png" => ("image/png", portrait().to_vec()),
            "favicon.ico" => ("image/x-icon", include_bytes!("../CADAVER.ico").to_vec()),
            _ if ok => {
                let mut buf = Vec::new();
                let _ = req.as_reader().take(16_777_216).read_to_end(&mut buf);
                if route == "close" && windows.remove(&window) && windows.is_empty() {
                    closing = Some(Instant::now());
                }
                if route.starts_with("lab-") {
                    let path=project.path.clone();
                    std::thread::spawn(move || {
                        let (status,bytes)=match lab::run(path,&route,serde_json::from_slice(&buf).unwrap_or_default()){
                            Ok(data)=>(200,data),
                            Err(e)=>(400,e.to_string().into_bytes())
                        };
                        let _=req.respond(Response::from_data(bytes).with_status_code(status)
                            .with_header(Header::from_bytes("Cache-Control","no-store").unwrap()));
                    });
                    continue;
                }
                let result = if route == "ping" || route == "close" {
                    Ok(vec![])
                } else {
                    project.window = window;
                    project.api(&route, serde_json::from_slice(&buf).unwrap_or_default())
                };
                last = Instant::now();
                (
                    "application/octet-stream",
                    result.unwrap_or_else(|e| {
                        status = 400;
                        e.to_string().into_bytes()
                    }),
                )
            }
            _ => {
                status = 403;
                ("text/plain", vec![])
            }
        };
        let _ = req.respond(
            Response::from_data(bytes)
                // Mesh bytes already exist in memory. Keep Content-Length for client progress.
                .with_chunked_threshold(usize::MAX)
                .with_status_code(status)
                .with_header(Header::from_bytes("Content-Type", mime).unwrap())
                .with_header(Header::from_bytes("Cache-Control", "no-store").unwrap())
                .with_header(Header::from_bytes("X-Frame-Options", "SAMEORIGIN").unwrap()),
        );
    }
    Ok(())
}
#[test]
fn mesh_checks() {
    assert!(check(&[]).is_err());
    let mut d = vec![0; 134];
    d[80] = 1;
    d[96..100].copy_from_slice(&251f32.to_le_bytes());
    let m = check(&d).unwrap();
    assert!(m.contains("Kobra") && m.contains("edges"));
}

#[test]
fn toolbar_uses_full_size_png() {
    let png = portrait();
    assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"));
    assert_eq!(&png[16..24], b"\0\0\x01\0\0\0\x01\0");
    assert_eq!(&png[png.len() - 8..png.len() - 4], b"IEND");
}

#[test]
fn stops_are_window_and_job_specific() {
    let stops = Stops::default();
    stops.lock().unwrap().push_back(("a".into(), "1".into()));
    assert!(!take_stop(&stops, "b", "1"));
    assert!(!take_stop(&stops, "a", "2"));
    assert!(take_stop(&stops, "a", "1"));
    assert!(!take_stop(&stops, "a", "1"));
}

#[test]
fn cancel_running_preview() {
    if std::env::var_os("CADAVER_TEST_CHILD").is_some() {
        std::thread::sleep(Duration::from_secs(12));
        return;
    }
    let mut c = command(std::env::current_exe().unwrap());
    c.arg("cancel_running_preview").env("CADAVER_TEST_CHILD", "yes");
    let start = Instant::now();
    let err = preview_output(&mut c, || start.elapsed() > Duration::from_millis(200)).unwrap_err();
    assert_eq!(err.to_string(), "Preview superseded");
    assert!(start.elapsed() < Duration::from_secs(8));
}
