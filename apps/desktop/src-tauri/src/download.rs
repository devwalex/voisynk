//! Downloads an engine's files with the system curl. A download goes to `<file>.part` and continues where it stopped
//! (an HTTP Range request) after a failure or a quit; it takes the file's name only once its sha256 matches the
//! catalog's. Progress is the `.part` file's size, read while curl runs.

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::Duration;

use sha2::{Digest, Sha256};

use crate::catalog::FileEntry;

#[cfg(target_os = "macos")]
const CURL: &str = "/usr/bin/curl";
#[cfg(not(target_os = "macos"))]
const CURL: &str = "curl";

/// How often progress is reported and a cancel is noticed.
const POLL: Duration = Duration::from_millis(200);

/// Why a download didn't finish.
#[derive(Debug, PartialEq)]
pub enum Stop {
    Cancelled,
    /// A message for the user.
    Failed(String),
}

/// Whether `path` holds the file whose sha256 is `sha256`.
pub fn is_present(path: &Path, sha256: &str) -> bool {
    sha256_file(path).is_ok_and(|hash| hash == sha256)
}

/// The sha256 of the file at `path`, in lowercase hex.
pub fn sha256_file(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 1 << 16];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hex(&hasher.finalize()))
}

/// Lowercase hex of `bytes`.
pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Download `file` to `dest`, calling `on_progress` with the bytes of it on disk so far. `cancelled` is asked every
/// 200 ms; a cancelled download keeps its `.part` file for next time.
pub fn fetch(file: &FileEntry, dest: &Path, on_progress: &mut dyn FnMut(u64), cancelled: &dyn Fn() -> bool) -> Result<(), Stop> {
    let part = part_path(dest);
    let couldnt_save = |err: io::Error| Stop::Failed(format!("Couldn't save {}: {err}", file.path));
    if let Some(dir) = dest.parent() {
        fs::create_dir_all(dir).map_err(couldnt_save)?;
    }
    let mut have = fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0);
    if have > file.size {
        fs::remove_file(&part).map_err(couldnt_save)?; // not this file: start over
        have = 0;
    }
    if have < file.size {
        match curl(file, &part, have > 0, on_progress, cancelled) {
            // The server can't continue a download (it ignored the Range request): start over, once.
            Err(Curl::NoResume) => {
                fs::remove_file(&part).map_err(couldnt_save)?;
                curl(file, &part, false, on_progress, cancelled).map_err(|err| err.stop(file))?;
            }
            other => other.map_err(|err| err.stop(file))?,
        }
    }
    on_progress(fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0));
    if !is_present(&part, &file.sha256) {
        let _ = fs::remove_file(&part);
        return Err(Stop::Failed(format!("The download of {} was damaged (its checksum didn't match). Try again.", file.path)));
    }
    fs::rename(&part, dest).map_err(couldnt_save)
}

/// `<dest>.part`.
fn part_path(dest: &Path) -> PathBuf {
    let mut name = dest.as_os_str().to_owned();
    name.push(".part");
    PathBuf::from(name)
}

/// How a curl run ended, short of success.
enum Curl {
    Cancelled,
    /// Asked to continue, the server sent the whole file again (curl's exit 33).
    NoResume,
    /// curl's exit code, the HTTP status it saw (0 if none), and the last line it printed.
    Exit { code: i32, status: u16, message: String },
    Io(io::Error),
}

impl Curl {
    fn stop(self, file: &FileEntry) -> Stop {
        let host = host(&file.url);
        let message = match self {
            Curl::Cancelled => return Stop::Cancelled,
            Curl::NoResume => format!("{host} couldn't continue the download of {}. Try again.", file.path),
            Curl::Io(err) => format!("Couldn't download {}: {err}", file.path),
            Curl::Exit { code: 22, status, .. } => format!("{host} answered {status} for {}.", file.path),
            Curl::Exit { code: 6, .. } => format!("Couldn't find {host}: check your internet connection."),
            Curl::Exit { code: 7 | 28 | 35 | 52 | 55 | 56, .. } => format!("Couldn't reach {host}: check your internet connection."),
            Curl::Exit { code: 18, .. } => format!("The download of {} stopped before the end: check your internet connection.", file.path),
            Curl::Exit { code, message, .. } => format!("Couldn't download {} (curl exit {code}: {message}).", file.path),
        };
        Stop::Failed(message)
    }
}

/// The host in `url`, for messages.
fn host(url: &str) -> &str {
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    rest.split(['/', ':']).next().unwrap_or(rest)
}

/// Run curl for `file` into `part`, continuing it if `resume`.
fn curl(file: &FileEntry, part: &Path, resume: bool, on_progress: &mut dyn FnMut(u64), cancelled: &dyn Fn() -> bool) -> Result<(), Curl> {
    if cancelled() {
        return Err(Curl::Cancelled);
    }
    let mut command = Command::new(CURL);
    command
        .args(["--location", "--fail", "--silent", "--show-error", "--connect-timeout", "20"])
        // Give up on a stalled connection (under 1 KB/s for a minute), and retry what curl counts as passing trouble.
        .args(["--speed-limit", "1024", "--speed-time", "60", "--retry", "3", "--retry-delay", "2"])
        .args(["--write-out", "%{http_code}", "--output"])
        .arg(part);
    if resume {
        command.args(["--continue-at", "-"]);
    }
    let mut child = command.arg(&file.url).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(Curl::Io)?;
    let (stdout, stderr) = (collect(child.stdout.take()), collect(child.stderr.take()));
    let status = loop {
        if let Some(status) = child.try_wait().map_err(Curl::Io)? {
            break status;
        }
        on_progress(fs::metadata(part).map(|meta| meta.len()).unwrap_or(0));
        if cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Curl::Cancelled);
        }
        thread::sleep(POLL);
    };
    let (stdout, stderr) = (stdout.join().unwrap_or_default(), stderr.join().unwrap_or_default());
    match status.code() {
        Some(0) => Ok(()),
        Some(33) => Err(Curl::NoResume),
        code => Err(Curl::Exit {
            code: code.unwrap_or(-1),
            status: stdout.trim().parse().unwrap_or(0),
            message: stderr.lines().last().unwrap_or("").trim().to_string(),
        }),
    }
}

/// Read all of a child's output on a thread of its own, so a full pipe never blocks it.
fn collect(pipe: Option<impl Read + Send + 'static>) -> thread::JoinHandle<String> {
    thread::spawn(move || {
        let mut text = String::new();
        if let Some(mut pipe) = pipe {
            let _ = pipe.read_to_string(&mut text);
        }
        text
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    /// How the test server answers.
    #[derive(Clone, Copy)]
    enum Mode {
        /// 206 for "Range: bytes=N-", else 200.
        Ranges,
        /// Always the whole body with 200.
        IgnoresRanges,
        /// Promises the whole body, sends this many bytes, and hangs up.
        CutAfter(usize),
        /// 1 KB every 50 ms.
        Slow,
        NotFound,
    }

    /// A one-file HTTP server on 127.0.0.1; `ranges` records each request's Range header ("" for none).
    struct Server {
        url: String,
        ranges: Arc<Mutex<Vec<String>>>,
    }

    fn serve(body: Vec<u8>, mode: Mode) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/voices/af_heart.pt", listener.local_addr().unwrap());
        let ranges = Arc::new(Mutex::new(Vec::new()));
        let seen = ranges.clone();
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut range = String::new();
                for line in BufReader::new(stream.try_clone().unwrap()).lines().map_while(Result::ok) {
                    if line.is_empty() {
                        break;
                    }
                    if let Some(value) = line.strip_prefix("Range: bytes=") {
                        range = value.to_string();
                    }
                }
                seen.lock().unwrap().push(range.clone());
                let from = range.trim_end_matches('-').parse::<usize>().ok().filter(|_| matches!(mode, Mode::Ranges));
                let _ = match (mode, from) {
                    (Mode::NotFound, _) => stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"),
                    (_, Some(from)) => {
                        let head = format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {from}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len() - 1,
                            body.len(),
                            body.len() - from
                        );
                        stream.write_all(head.as_bytes()).and_then(|_| stream.write_all(&body[from..]))
                    }
                    (_, None) => {
                        let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                        let sent = match mode {
                            Mode::CutAfter(n) => &body[..n],
                            _ => &body[..],
                        };
                        stream.write_all(head.as_bytes()).and_then(|_| match mode {
                            Mode::Slow => sent.chunks(1024).try_for_each(|chunk| {
                                thread::sleep(Duration::from_millis(50));
                                stream.write_all(chunk)
                            }),
                            _ => stream.write_all(sent),
                        })
                    }
                };
            }
        });
        Server { url, ranges }
    }

    fn body() -> Vec<u8> {
        (0..64 * 1024).map(|n| (n % 251) as u8).collect()
    }

    fn entry(url: &str, body: &[u8]) -> FileEntry {
        FileEntry { url: url.into(), path: "voices/af_heart.pt".into(), size: body.len() as u64, sha256: hex(&Sha256::digest(body)) }
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("voisynk-download-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn never() -> bool {
        false
    }

    #[test]
    fn downloads_a_file_and_checks_it() {
        let (body, dir) = (body(), scratch("whole"));
        let server = serve(body.clone(), Mode::Ranges);
        let dest = dir.join("voices/af_heart.pt");
        let mut seen = Vec::new();
        fetch(&entry(&server.url, &body), &dest, &mut |bytes| seen.push(bytes), &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert!(!part_path(&dest).exists());
        assert_eq!(seen.last(), Some(&(body.len() as u64)));
        assert!(is_present(&dest, &entry(&server.url, &body).sha256));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn continues_a_download_that_stopped() {
        let (body, dir) = (body(), scratch("resume"));
        let dest = dir.join("voices/af_heart.pt");
        let cut = serve(body.clone(), Mode::CutAfter(10_000));
        let stopped = fetch(&entry(&cut.url, &body), &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(stopped, Stop::Failed("The download of voices/af_heart.pt stopped before the end: check your internet connection.".into()));
        assert_eq!(fs::metadata(part_path(&dest)).unwrap().len(), 10_000);

        let server = serve(body.clone(), Mode::Ranges);
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert_eq!(*server.ranges.lock().unwrap(), ["10000-"]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn starts_over_when_the_server_cannot_continue() {
        let (body, dir) = (body(), scratch("no-resume"));
        let dest = dir.join("voices/af_heart.pt");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(part_path(&dest), &body[..10_000]).unwrap();
        let server = serve(body.clone(), Mode::IgnoresRanges);
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert_eq!(*server.ranges.lock().unwrap(), ["10000-", ""]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn finishes_a_complete_part_file_without_asking_again() {
        let (body, dir) = (body(), scratch("complete"));
        let dest = dir.join("voices/af_heart.pt");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(part_path(&dest), &body).unwrap();
        let server = serve(body.clone(), Mode::Ranges);
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert!(server.ranges.lock().unwrap().is_empty());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn starts_over_when_the_part_file_is_too_big() {
        let (body, dir) = (body(), scratch("too-big"));
        let dest = dir.join("voices/af_heart.pt");
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let mut too_big = body.clone();
        too_big.extend_from_slice(&[7; 500]);
        fs::write(part_path(&dest), &too_big).unwrap();
        let server = serve(body.clone(), Mode::Ranges);
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert_eq!(*server.ranges.lock().unwrap(), [""]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn throws_away_a_damaged_download() {
        let (body, dir) = (body(), scratch("damaged"));
        let dest = dir.join("voices/af_heart.pt");
        let server = serve(body.clone(), Mode::Ranges);
        let mut wrong = entry(&server.url, &body);
        wrong.sha256 = "0".repeat(64);
        let err = fetch(&wrong, &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed("The download of voices/af_heart.pt was damaged (its checksum didn't match). Try again.".into()));
        assert!(!dest.exists() && !part_path(&dest).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn says_what_the_server_answered() {
        let dir = scratch("missing");
        let server = serve(Vec::new(), Mode::NotFound);
        let err = fetch(&entry(&server.url, b"x"), &dir.join("voices/af_heart.pt"), &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed("127.0.0.1 answered 404 for voices/af_heart.pt.".into()));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn says_when_the_host_cannot_be_reached() {
        let dir = scratch("unreachable");
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port(); // closed again at once
        let file = entry(&format!("http://127.0.0.1:{port}/config.json"), b"x");
        let err = fetch(&file, &dir.join("config.json"), &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed("Couldn't reach 127.0.0.1: check your internet connection.".into()));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn stops_when_cancelled_and_keeps_what_it_has() {
        let (body, dir) = (body(), scratch("cancel"));
        let dest = dir.join("voices/af_heart.pt");
        let server = serve(body.clone(), Mode::Slow);
        let started = std::time::Instant::now();
        let cancel = || started.elapsed() > Duration::from_millis(600);
        assert_eq!(fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &cancel), Err(Stop::Cancelled));
        let kept = fs::metadata(part_path(&dest)).map(|meta| meta.len()).unwrap_or(0);
        assert!(kept > 0 && kept < body.len() as u64, "kept {kept}");
        assert!(!dest.exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn names_the_host_in_messages() {
        assert_eq!(host("https://huggingface.co/hexgrad/Kokoro-82M/resolve/x/config.json"), "huggingface.co");
        assert_eq!(host("http://127.0.0.1:8080/f"), "127.0.0.1");
    }
}
