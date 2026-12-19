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
            if r.url()!="/photo" || r.method().as_str()!="POST" || header("X-Capture")!=token {
                let _=r.respond(Response::empty(403));continue;
            }
            let mut data=Vec::new();
            let ok=r.as_reader().take(MAX as u64+1).read_to_end(&mut data).is_ok() && data.len()<=MAX &&
              valid() && serde_json::from_slice::<Value>(&data).ok().and_then(|v|store(&dir,&v).ok()).is_some();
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
