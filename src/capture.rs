use super::*;
use std::net::{Ipv4Addr,UdpSocket};
use std::sync::atomic::{AtomicU64,Ordering};
static SESSION:AtomicU64=AtomicU64::new(0);
const MAX:usize=12_000_000;
pub fn close(){SESSION.fetch_add(1,Ordering::SeqCst);}
fn local()->Result<Ipv4Addr>{
    let s=UdpSocket::bind("0.0.0.0:0")?;
    // Only select the default route. No datagrams are sent.
    s.connect("192.0.2.1:9")?;
    if let std::net::IpAddr::V4(ip)=s.local_addr()?.ip(){
        if ip.is_private(){return Ok(ip);}
    }
    Err("Connect the PC to a private IPv4 LAN first.".into())
}
fn item(dir:&std::path::Path,id:&str)->Result<PathBuf>{
    if id.len()!=32 || !id.bytes().all(|c|c.is_ascii_hexdigit()){return Err("Invalid photo ID".into());}
    Ok(dir.join(format!("{id}.photo")))
}
pub fn read(dir:&std::path::Path,id:&str)->Result<Value>{
    Ok(serde_json::from_slice(&fs::read(item(dir,id)?)?)?)
}
fn validate(v:&Value)->Result<()> {
    for k in ["clean","marked","thumb"]{
        let data=v[k].as_str().and_then(|s|s.strip_prefix("data:image/jpeg;base64,/9j/")).ok_or("Expected JPEG")?;
        if data.is_empty() || (k=="thumb" && data.len()>150000) ||
            !data.bytes().all(|c|c.is_ascii_alphanumeric() || b"+/=".contains(&c)) {return Err("Invalid JPEG".into());}
    }
    if v["note"].as_str().is_none_or(|s|s.len()>6000) || !v["marks"].is_array() ||
       v["marks"].to_string().len()>24000 {return Err("Invalid annotations".into());}
    for m in v["marks"].as_array().unwrap(){
        if !matches!(m["type"].as_str(),Some("mm"|"diameter"|"radius"|"depth"|"arrow"|"circle")) ||
          ["x","y","u","v"].iter().any(|k|m[k].as_f64().is_none_or(|n|!(0.0..=1.0).contains(&n))) ||
          m["label"].as_str().is_none_or(|s|s.len()>64) {return Err("Invalid mark".into());}
    }
    Ok(())
}
fn store(dir:&std::path::Path,v:&Value)->Result<String>{
    validate(v)?;
    let id=nonce();
    let tmp=dir.join(format!("{id}.part"));
    fs::write(&tmp,serde_json::to_vec(&json!({"clean":v["clean"],"marked":v["marked"],"thumb":v["thumb"],"note":v["note"],"marks":v["marks"]}))?)?;
    fs::rename(tmp,item(dir,&id)?)?;
    Ok(id)
}
// The phone sends a JSON frame list followed by mono PCM16, not a media container.
fn clip(dir:&std::path::Path,data:&[u8])->Result<String>{
    let n=u32::from_le_bytes(data.get(..4).ok_or("Header")?.try_into()?) as usize;
    let frames:Vec<Value>=serde_json::from_slice(data.get(4..4+n).ok_or("Frames")?)?;
    let pcm=&data[4+n..];
    if pcm.len()<16000 || pcm.len()>32_000*61 || pcm.len()%2!=0 || !(1..=30).contains(&frames.len()){return Err("Clip length".into());}
    for f in &frames {
        let v=json!({"clean":f["image"],"marked":f["image"],"thumb":f["thumb"],"marks":[],"note":""});
        validate(&v)?;
        if f["time"].as_f64().is_none_or(|t|t<0. || t>61.){return Err("Frame time".into());}
    }
    let id=nonce();
    let file=item(dir,&id)?;
    let len=pcm.len() as u32;
    let mut wav=b"RIFF".to_vec();
    wav.extend((36+len).to_le_bytes());
    wav.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0\x80\x3e\0\0\x00\x7d\0\0\x02\0\x10\0data");
    wav.extend(len.to_le_bytes());wav.extend(pcm);
    fs::write(file.with_extension("wav"),wav)?;
    let tmp=file.with_extension("part");
    fs::write(&tmp,serde_json::to_vec(&json!({"frames":frames,"thumb":frames[0]["thumb"],"note":"Video · Review on PC"}))?)?;
    fs::rename(tmp,file)?;
    Ok(id)
}
pub fn transcribe(dir:&std::path::Path,id:&str)->Result<Value>{
    let path=item(dir,id)?.with_extension("wav");
    if !path.is_file(){return Err("Missing recording".into());}
    let cache=path.with_extension("speech");
    if cache.exists(){return Ok(serde_json::from_slice(&fs::read(cache)?)?);}
    let bin=home().join("speech");
    let tmpdir=dir.join("speech");fs::create_dir_all(&tmpdir)?;
    let prefix=tmpdir.join(nonce());
    let mut child=command(bin.join("whisper-cli.exe")).current_dir(&bin)
        .args(["-m","model.bin","-l","sv","-t","6","-oj","-ml","54","-sow","-of"]).arg(&prefix).arg("-f").arg(&path).spawn()?;
    let start=Instant::now();
    loop {
        if let Some(status)=child.try_wait()? {
            if !status.success(){return Err("Whisper failed. Enter the transcript manually.".into());}
            break;
        }
        if start.elapsed()>Duration::from_secs(240){let _=child.kill();let _=child.wait();return Err("Speech timeout".into());}
        std::thread::sleep(Duration::from_millis(100));
    }
    let output=prefix.with_extension("json");
    let bytes=fs::read(&output)?;
    fs::remove_file(output)?;
    let obj:Value=serde_json::from_slice(&bytes)?;
    let mut lines=Vec::new();
    for row in obj["transcription"].as_array().ok_or("Missing transcript")?{
        lines.push(format!("[{:.1}s] {}",row["offsets"]["from"].as_f64().unwrap_or_default()/1000.,row["text"].as_str().unwrap_or("").trim()));
    }
    let result=json!({"text":lines.join("\n")});
    fs::write(cache,serde_json::to_vec(&result)?)?;
    Ok(result)
}
fn listen(dir:PathBuf,ip:Ipv4Addr)->Result<String>{
    let server=Server::http((ip,0)).map_err(|e|e.to_string())?;
    let host=server.server_addr().to_string();
    let token=nonce();
    let url=format!("http://{host}/#{token}");
    let serial=SESSION.fetch_add(1,Ordering::SeqCst)+1;
    std::thread::spawn(move||{
        let deadline=Instant::now()+Duration::from_secs(600);
        let valid=|| SESSION.load(Ordering::SeqCst)==serial && Instant::now()<deadline;
        let mut count=0;
        while valid() && count<24 {
            let mut r=match server.recv_timeout(Duration::from_millis(300)){
                Ok(Some(r))=>r,Ok(None)=>continue,Err(_)=>break
            };
            let header=|k:&'static str|r.headers().iter().find(|h|h.field.equiv(k)).map(|h|h.value.as_str()).unwrap_or("");
            if header("Host")!=host || !valid(){let _=r.respond(Response::empty(403));continue;}
            if r.url()=="/" && r.method().as_str()=="GET"{
                let _=r.respond(Response::from_string(include_str!("../ui/capture.html"))
                   .with_header(Header::from_bytes("Content-Type","text/html; charset=utf-8").unwrap())
                   .with_header(Header::from_bytes("Cache-Control","no-store").unwrap())
                   .with_header(Header::from_bytes("X-Frame-Options","DENY").unwrap()));
                continue;
            }
            let video=r.url()=="/clip";
            if (!video && r.url()!="/photo") || r.method().as_str()!="POST" || header("X-Capture")!=token {
                let _=r.respond(Response::empty(403));continue;
            }
            let mut data=Vec::new();
            let ok=r.as_reader().take(MAX as u64+1).read_to_end(&mut data).is_ok() && data.len()<=MAX &&
              valid() && if video{clip(&dir,&data).is_ok()}else{serde_json::from_slice::<Value>(&data).ok().and_then(|v|store(&dir,&v).ok()).is_some()};
            if ok { count+=1; }
            let _=r.respond(Response::empty(if ok{201}else{400}));
        }
    });
    Ok(url)
}
pub fn api(dir:PathBuf,route:&str,v:Value)->Result<Vec<u8>>{
    let id=v["id"].as_str().unwrap_or("");
    Ok(serde_json::to_vec(&match route {
        "lab-pair"=>json!({"url":listen(dir,local()?)?}),
        "lab-stop"=>{close();json!({})},
        "lab-review"=>{
            let file=item(&dir,id)?.with_extension("review");
            if let Some(data)=v.get("data"){
                let bytes=serde_json::to_vec(data)?;
                if bytes.len()>100000{return Err("Review too large".into());}
                fs::write(file,bytes)?;
                json!({})
            }else if file.exists(){serde_json::from_slice(&fs::read(file)?)?}else{json!({})}
        },
        "lab-speech"=>transcribe(&dir,id)?,
        "lab-photo"=>read(&dir,id)?,
        "lab-save-photo"=>json!({"id":store(&dir,&v)?}),
        "lab-photos"=>{
            let mut entries=Vec::new();
            for entry in fs::read_dir(dir)?{
                let e=entry?;
                let p=e.path();
                if p.extension().and_then(|x|x.to_str())==Some("photo"){
                    entries.push((e.metadata()?.modified()?,p.file_stem().unwrap().to_string_lossy().to_string()));
                }
            }
            entries.sort();
            json!(entries.into_iter().map(|(_,id)|id).collect::<Vec<_>>())
        }
        _=>return Err("Unknown capture command".into())
    })?)
}

#[test]
fn transfer(){
    use std::{io::Write,net::TcpStream};
    let d=std::env::temp_dir().join(nonce());fs::create_dir(&d).unwrap();
    let u=listen(d.clone(),Ipv4Addr::LOCALHOST).unwrap();
    let (host,key)=u[7..].split_once("/#").unwrap();
    let send=|token:&str|{
        let mut c=TcpStream::connect(host).unwrap();
        let data="data:image/jpeg;base64,/9j/AA==";
        let b=json!({"clean":data,"marked":data,"thumb":data,"marks":[],"note":"10 mm"}).to_string();
        write!(c,"POST /photo HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\nX-Capture: {token}\r\nContent-Length: {}\r\n\r\n{b}",b.len()).unwrap();
        let mut s=String::new();c.read_to_string(&mut s).unwrap();s
    };
    assert!(send("wrong").contains("403"));
    assert!(send(key).contains("201"));
    assert_eq!(fs::read_dir(&d).unwrap().count(),1);
    assert!(item(&d,"../").is_err());
    close();fs::remove_dir_all(d).unwrap();
}

#[test]
fn clip_roundtrip(){
    let dir=std::env::temp_dir().join(nonce());
    fs::create_dir(&dir).unwrap();
    let jpeg="data:image/jpeg;base64,/9j/AA==";
    let header=serde_json::to_vec(&json!([{"time":0.4,"image":jpeg,"thumb":jpeg}])).unwrap();
    let mut packet=(header.len() as u32).to_le_bytes().to_vec();
    packet.extend(header);
    assert!(clip(&dir,&packet).is_err());
    packet.extend(vec![0u8;32000]);
    let id=clip(&dir,&packet).unwrap();
    let wav=fs::read(item(&dir,&id).unwrap().with_extension("wav")).unwrap();
    assert_eq!(wav.len(),32044);
    assert_eq!(&wav[36..40],b"data");
    assert_eq!(read(&dir,&id).unwrap()["frames"][0]["time"],0.4);
    fs::remove_dir_all(dir).unwrap();
}
