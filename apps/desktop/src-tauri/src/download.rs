//! Downloads an engine's files with the system curl. A download goes to `<file>.part` and continues where it stopped
//! (an HTTP Range request) after a failure or a quit; it takes the file's name only once its sha256 matches the
//! catalog's. Progress is the `.part` file's size, read while curl runs.

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use sha2::{Digest, Sha256};

use crate::catalog::FileEntry;

#[cfg(target_os = "macos")]
const CURL: &str = "/usr/bin/curl";
#[cfg(not(target_os = "macos"))]
const CURL: &str = "curl";

/// How often progress is reported and a cancel is noticed.
const POLL: Duration = Duration::from_millis(200);

/// How many times a download is retried after passing trouble, each time resuming from the `.part` file.
const RETRIES: u32 = 3;

/// The protocols curl may use, also after a redirect: https only (every catalog URL is). The tests' servers are plain
/// http on 127.0.0.1, and setup's tests fetch file:// URLs.
const PROTOCOLS: &str = if cfg!(test) { "=http,https,file" } else { RELEASE_PROTOCOLS };
const RELEASE_PROTOCOLS: &str = "=https";

/// How long to wait before a retry (short under test).
const RETRY_DELAY: Duration = if cfg!(test) { Duration::from_millis(20) } else { Duration::from_secs(2) };

/// Why a download (or setup) didn't finish.
#[derive(Debug, PartialEq)]
pub enum Stop {
    Cancelled,
    Failed(Failure),
    /// The internet couldn't be reached: setup waits for it, and tries again.
    Offline(Failure),
}

/// A failure: what the windows say, in plain words, and its details (curl's, uv's, a path, an os error) for the log.
#[derive(Clone, Debug, PartialEq)]
pub struct Failure {
    pub shown: String,
    pub detail: String,
}

impl Failure {
    pub fn new(shown: &str, detail: impl Into<String>) -> Failure {
        Failure { shown: shown.into(), detail: detail.into() }
    }

    /// For an io error `err`: `shown`, unless the disk is full, which the windows say instead.
    pub fn io(shown: &str, detail: impl Into<String>, err: &io::Error) -> Failure {
        Failure::new(if err.kind() == io::ErrorKind::StorageFull { DISK_FULL } else { shown }, detail)
    }
}

/// What the windows say when a file couldn't be downloaded for want of the internet.
pub const VOICE_OFFLINE: &str = "Couldn't download the voice. Check your internet connection.";
/// … and for any other reason.
pub const VOICE_FAILED: &str = "Couldn't download the voice. Try again.";
/// … and when the disk is full (here, or anywhere in setup).
pub const DISK_FULL: &str = "Your Mac's disk is full. Free some space, then try again.";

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
/// 200 ms; a cancelled download keeps its `.part` file for next time. Passing trouble (a dropped connection, a stall, a
/// 5xx) is retried up to 3 times in a row without progress, each resuming from the `.part` file. Only https, and never
/// more than the catalog's size: a longer body fails the download and deletes the `.part` file. curl is a separate process, so a caller that is
/// quitting must cancel and wait for `fetch` to return, or curl outlives the app.
pub fn fetch(file: &FileEntry, dest: &Path, on_progress: &mut dyn FnMut(u64), cancelled: &dyn Fn() -> bool) -> Result<(), Stop> {
    let part = part_path(dest);
    let couldnt_save = |err: io::Error| Stop::Failed(Failure::io(VOICE_FAILED, format!("Couldn't save {}: {err}", file.path), &err));
    let size = || fs::metadata(&part).map(|meta| meta.len()).unwrap_or(0);
    if let Some(dir) = dest.parent() {
        fs::create_dir_all(dir).map_err(couldnt_save)?;
    }
    if size() > file.size {
        fs::remove_file(&part).map_err(couldnt_save)?; // not this file: start over
    }
    let (mut retries, mut restarted) = (0, false);
    while size() < file.size {
        let before = size();
        match curl(file, &part, before > 0, on_progress, cancelled) {
            Ok(()) => break,
            // The server can't continue a download (it ignored the Range request): start over, once.
            Err(Curl::NoResume) if !restarted => {
                restarted = true;
                fs::remove_file(&part).map_err(couldnt_save)?;
            }
            // Not the catalog's file, however it ends: nothing of it is kept.
            Err(Curl::TooBig) => {
                let _ = fs::remove_file(&part);
                return Err(Curl::TooBig.stop(file));
            }
            Err(err) if err.is_passing() => {
                if size() > before {
                    retries = 0; // it got somewhere: the retries are for a link that's making no headway
                }
                if retries >= RETRIES {
                    return Err(err.stop(file));
                }
                retries += 1;
                pause(cancelled)?;
            }
            Err(err) => return Err(err.stop(file)),
        }
    }
    on_progress(size());
    if !is_present(&part, &file.sha256) {
        let _ = fs::remove_file(&part);
        return Err(Stop::Failed(Failure::new(VOICE_FAILED, format!("The download of {} was damaged (its checksum didn't match)", file.path))));
    }
    fs::rename(&part, dest).map_err(couldnt_save)
}

/// Wait `RETRY_DELAY`, noticing a cancel.
fn pause(cancelled: &dyn Fn() -> bool) -> Result<(), Stop> {
    let started = Instant::now();
    while started.elapsed() < RETRY_DELAY {
        if cancelled() {
            return Err(Stop::Cancelled);
        }
        thread::sleep(POLL.min(RETRY_DELAY - started.elapsed().min(RETRY_DELAY)));
    }
    Ok(())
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
    /// The server sent more than the catalog's size (curl refused it, or the `.part` file outgrew it).
    TooBig,
}

impl Curl {
    /// Whether trying again (resuming) may help: a dropped or stalled connection, or a server that's busy.
    fn is_passing(&self) -> bool {
        match self {
            Curl::Exit { code: 18 | 28 | 52 | 55 | 56, .. } => true,
            Curl::Exit { code: 22, status, .. } => matches!(status, 408 | 429 | 500..=599),
            _ => false,
        }
    }

    /// What the windows say (in plain words) and the log keeps (the host, the file, curl's words).
    fn stop(self, file: &FileEntry) -> Stop {
        let (host, path) = (host(&file.url), &file.path);
        let said = |message: &str| message.strip_prefix("curl: (").and_then(|rest| rest.split_once(") ")).map_or(message, |(_, text)| text).to_string();
        let offline = |detail: String| Stop::Offline(Failure::new(VOICE_OFFLINE, detail));
        let failed = |shown: &str, detail: String| Stop::Failed(Failure::new(shown, detail));
        match self {
            Curl::Cancelled => Stop::Cancelled,
            Curl::Exit { code: 6, .. } => offline(format!("Couldn't find {host} for {path}")),
            Curl::Exit { code: code @ (7 | 28 | 35 | 52 | 55 | 56), message, .. } => {
                offline(format!("Couldn't reach {host} for {path} (curl exit {code}: {})", said(&message)))
            }
            Curl::Exit { code: 18, .. } => offline(format!("The download of {path} from {host} stopped before the end")),
            Curl::NoResume => failed(VOICE_FAILED, format!("{host} couldn't continue the download of {path}")),
            Curl::Io(err) => Stop::Failed(Failure::io(VOICE_FAILED, format!("Couldn't run curl for {path}: {err}"), &err)),
            Curl::Exit { code: 22, status, .. } => failed(VOICE_FAILED, format!("{host} answered {status} for {path}")),
            Curl::Exit { code: 23, message, .. } => failed(DISK_FULL, format!("Couldn't save {path} (curl exit 23: {})", said(&message))),
            Curl::TooBig => failed(VOICE_FAILED, format!("{host} sent more than the {} bytes of {path}", file.size)),
            Curl::Exit { code, message, .. } => failed(VOICE_FAILED, format!("Couldn't download {path} (curl exit {code}: {})", said(&message))),
        }
    }
}

/// The host in `url`, for the log (and the engine's online check).
pub fn host(url: &str) -> &str {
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
        // Give up on a stalled connection (under 1 KB/s for a minute); `fetch` retries, resuming from the `.part` file
        // (curl's own --retry would start the file again).
        .args(["--speed-limit", "1024", "--speed-time", "60"])
        // https only, also after a redirect; and no more than the catalog's size, when the server announces it
        // (the poll below stops a body that doesn't).
        .args(["--proto", PROTOCOLS, "--proto-redir", PROTOCOLS])
        .args(["--max-filesize", &file.size.to_string()])
        .args(["--write-out", "%{http_code}", "--output"])
        .arg(part);
    if resume {
        command.args(["--continue-at", "-"]);
    }
    let mut child = command.arg(&file.url).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(Curl::Io)?;
    let (stdout, stderr) = (collect(child.stdout.take()), collect(child.stderr.take()));
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(Curl::Io(err));
            }
        }
        let on_disk = fs::metadata(part).map(|meta| meta.len()).unwrap_or(0);
        if on_disk > file.size {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Curl::TooBig);
        }
        on_progress(on_disk);
        if cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Curl::Cancelled);
        }
        thread::sleep(POLL);
    };
    let (stdout, stderr) = (stdout.join().unwrap_or_default(), stderr.join().unwrap_or_default());
    ended(status.code(), &stdout, &stderr)
}

/// How curl ended, from its exit code, what it wrote (`--write-out`: the HTTP status) and its last error line.
fn ended(code: Option<i32>, stdout: &str, stderr: &str) -> Result<(), Curl> {
    let message = stderr.lines().last().unwrap_or("").trim().to_string();
    match code {
        Some(0) => Ok(()),
        Some(33) => Err(Curl::NoResume),
        // Over the catalog's size (--max-filesize): exit 63 over HTTP/1.1; over HTTP/2 curl 8.7.1 says 56, which is
        // otherwise a dropped connection.
        Some(63) => Err(Curl::TooBig),
        Some(56) if message.contains("Maximum file size exceeded") || message.contains("maximum allowed file size") => Err(Curl::TooBig),
        code => Err(Curl::Exit { code: code.unwrap_or(-1), status: stdout.trim().parse().unwrap_or(0), message }),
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
        /// Honours Range, but every response stops after this many body bytes and hangs up.
        CutAfter(usize),
        /// Cuts the first connection after this many bytes; honours Range on every later one.
        CutFirst(usize),
        /// Cuts the first connection after this many bytes; every later one honours Range but sends nothing.
        CutThenNothing(usize),
        /// 503 to everything.
        Unavailable,
        /// 1 KB every 50 ms.
        Slow,
        /// The whole body with 200, announcing its real length: a file longer than the catalog says.
        Longer,
        /// 200 with no Content-Length, then 1 KB every 5 ms until the client hangs up: a body with no end.
        Endless,
        /// Honours Range with a 206 that has no Content-Length and no end, 1 KB every 5 ms.
        EndlessRange,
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
                let connection = {
                    let mut seen = seen.lock().unwrap();
                    seen.push(range.clone());
                    seen.len() - 1
                };
                let honours = matches!(mode, Mode::Ranges | Mode::CutAfter(_) | Mode::CutFirst(_) | Mode::CutThenNothing(_) | Mode::EndlessRange);
                let from = range.trim_end_matches('-').parse::<usize>().ok().filter(|_| honours);
                let start = from.unwrap_or(0);
                let end = match mode {
                    Mode::CutAfter(n) => (start + n).min(body.len()),
                    Mode::CutFirst(n) | Mode::CutThenNothing(n) if connection == 0 => n,
                    Mode::CutThenNothing(_) => start,
                    _ => body.len(),
                };
                let _ = match mode {
                    Mode::NotFound => stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"),
                    Mode::Unavailable => stream.write_all(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"),
                    Mode::Endless => stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n").and_then(|_| loop {
                        stream.write_all(&[7u8; 1024])?;
                        thread::sleep(Duration::from_millis(5));
                    }),
                    Mode::EndlessRange => {
                        let from = from.unwrap_or(0);
                        let head = format!("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {from}-{}/{}\r\nConnection: close\r\n\r\n", body.len() - 1, body.len());
                        stream.write_all(head.as_bytes()).and_then(|_| loop {
                            stream.write_all(&[7u8; 1024])?;
                            thread::sleep(Duration::from_millis(5));
                        })
                    }
                    _ => {
                        let head = match from {
                            Some(from) => format!(
                                "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {from}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                                body.len() - 1,
                                body.len(),
                                body.len() - from
                            ),
                            None => format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()),
                        };
                        stream.write_all(head.as_bytes()).and_then(|_| match mode {
                            Mode::Slow => body[start..end].chunks(1024).try_for_each(|chunk| {
                                thread::sleep(Duration::from_millis(50));
                                stream.write_all(chunk)
                            }),
                            _ => stream.write_all(&body[start..end]),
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
    fn refuses_a_file_longer_than_the_catalog_says() {
        let dir = scratch("longer");
        let dest = dir.join("voices/af_heart.pt");
        let body = body();
        let server = serve(body.clone(), Mode::Longer);
        let expected = entry(&server.url, &body[..1024]); // the catalog's size: 1 KB; the server sends 64 KB
        let err = fetch(&expected, &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed(Failure::new(VOICE_FAILED, "127.0.0.1 sent more than the 1024 bytes of voices/af_heart.pt")));
        assert!(!part_path(&dest).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn stops_a_resumed_download_that_runs_past_the_end() {
        let dir = scratch("endless-range");
        let dest = dir.join("voices/af_heart.pt");
        let body = body();
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        fs::write(part_path(&dest), &body[..32 * 1024]).unwrap();
        let server = serve(body.clone(), Mode::EndlessRange);
        // curl's own cap counts only this transfer, not the 32 KB already there: the poll is what stops it.
        let err = fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed(Failure::new(VOICE_FAILED, format!("127.0.0.1 sent more than the {} bytes of voices/af_heart.pt", body.len()))));
        assert_eq!(*server.ranges.lock().unwrap(), ["32768-"]);
        assert!(!part_path(&dest).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    // curl's own cap (exit 63) stops this one, after exactly the catalog's size.
    #[test]
    fn stops_a_download_that_never_ends() {
        let dir = scratch("endless");
        let dest = dir.join("voices/af_heart.pt");
        let body = body();
        let server = serve(body.clone(), Mode::Endless);
        let err = fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed(Failure::new(VOICE_FAILED, format!("127.0.0.1 sent more than the {} bytes of voices/af_heart.pt", body.len()))));
        assert!(!part_path(&dest).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn allows_https_only_outside_the_tests() {
        assert_eq!(RELEASE_PROTOCOLS, "=https");
        assert_eq!(PROTOCOLS, "=http,https,file"); // the tests' servers: plain http on 127.0.0.1, and file://
    }

    #[test]
    fn knows_curl_refused_a_file_too_big_over_http_2_too() {
        assert!(matches!(ended(Some(63), "200", "curl: (63) Maximum file size exceeded"), Err(Curl::TooBig)));
        assert!(matches!(ended(Some(56), "200", "curl: (56) Maximum file size exceeded"), Err(Curl::TooBig)));
        assert!(matches!(ended(Some(56), "200", "curl: (56) Exceeded the maximum allowed file size (65536) with 65536 bytes"), Err(Curl::TooBig)));
        // A dropped connection is still retried.
        assert!(ended(Some(56), "200", "curl: (56) Recv failure: Connection reset by peer").is_err_and(|err| err.is_passing()));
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
        // The first connection ends after 10 000 bytes and later ones send nothing: fetch tries 4 times, then gives up.
        let cut = serve(body.clone(), Mode::CutThenNothing(10_000));
        let stopped = fetch(&entry(&cut.url, &body), &dest, &mut |_| {}, &never).unwrap_err();
        assert_eq!(stopped, Stop::Offline(Failure::new(VOICE_OFFLINE, "The download of voices/af_heart.pt from 127.0.0.1 stopped before the end")));
        assert_eq!(*cut.ranges.lock().unwrap(), ["", "10000-", "10000-", "10000-"]);
        assert_eq!(fs::metadata(part_path(&dest)).unwrap().len(), 10_000);

        let server = serve(body.clone(), Mode::Ranges);
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert_eq!(*server.ranges.lock().unwrap(), ["10000-"]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn retries_a_dropped_connection_from_where_it_stopped() {
        let (body, dir) = (body(), scratch("retry"));
        let dest = dir.join("voices/af_heart.pt");
        let server = serve(body.clone(), Mode::CutFirst(10_000));
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert_eq!(*server.ranges.lock().unwrap(), ["", "10000-"]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn keeps_retrying_while_it_makes_progress() {
        let (body, dir) = (body(), scratch("progress"));
        let dest = dir.join("voices/af_heart.pt");
        let server = serve(body.clone(), Mode::CutAfter(10_000)); // every connection ends early, but adds 10 000 bytes
        fetch(&entry(&server.url, &body), &dest, &mut |_| {}, &never).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), body);
        assert_eq!(server.ranges.lock().unwrap().len(), 7);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn gives_up_after_three_retries() {
        let dir = scratch("unavailable");
        let server = serve(Vec::new(), Mode::Unavailable);
        let err = fetch(&entry(&server.url, b"x"), &dir.join("voices/af_heart.pt"), &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed(Failure::new(VOICE_FAILED, "127.0.0.1 answered 503 for voices/af_heart.pt")));
        assert_eq!(server.ranges.lock().unwrap().len(), 4);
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
        assert_eq!(err, Stop::Failed(Failure::new(VOICE_FAILED, "The download of voices/af_heart.pt was damaged (its checksum didn't match)")));
        assert!(!dest.exists() && !part_path(&dest).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn says_what_the_server_answered() {
        let dir = scratch("missing");
        let server = serve(Vec::new(), Mode::NotFound);
        let err = fetch(&entry(&server.url, b"x"), &dir.join("voices/af_heart.pt"), &mut |_| {}, &never).unwrap_err();
        assert_eq!(err, Stop::Failed(Failure::new(VOICE_FAILED, "127.0.0.1 answered 404 for voices/af_heart.pt")));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn says_when_the_host_cannot_be_reached() {
        let dir = scratch("unreachable");
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port(); // closed again at once
        let file = entry(&format!("http://127.0.0.1:{port}/config.json"), b"x");
        let err = fetch(&file, &dir.join("config.json"), &mut |_| {}, &never).unwrap_err();
        let Stop::Offline(failure) = err else { panic!("{err:?}") };
        assert_eq!(failure.shown, VOICE_OFFLINE);
        assert!(failure.detail.starts_with("Couldn't reach 127.0.0.1 for voices/af_heart.pt (curl exit 7: "), "{}", failure.detail);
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
    fn says_in_plain_words_what_went_wrong_and_keeps_curls_words_for_the_log() {
        let file = entry("https://huggingface.co/hexgrad/Kokoro-82M/resolve/x/voices/af_heart.pt", b"x");
        let exit = |code, status, message: &str| Curl::Exit { code, status, message: message.into() }.stop(&file);
        assert_eq!(exit(6, 0, "curl: (6) Could not resolve host: huggingface.co"), Stop::Offline(Failure::new(VOICE_OFFLINE, "Couldn't find huggingface.co for voices/af_heart.pt")));
        assert_eq!(
            exit(56, 0, "curl: (56) Recv failure: Connection reset by peer"),
            Stop::Offline(Failure::new(VOICE_OFFLINE, "Couldn't reach huggingface.co for voices/af_heart.pt (curl exit 56: Recv failure: Connection reset by peer)"))
        );
        assert_eq!(exit(23, 0, "curl: (23) Failure writing output to destination"), Stop::Failed(Failure::new(DISK_FULL, "Couldn't save voices/af_heart.pt (curl exit 23: Failure writing output to destination)")));
        assert_eq!(exit(60, 0, "curl: (60) SSL certificate problem"), Stop::Failed(Failure::new(VOICE_FAILED, "Couldn't download voices/af_heart.pt (curl exit 60: SSL certificate problem)")));
        assert_eq!(Curl::NoResume.stop(&file), Stop::Failed(Failure::new(VOICE_FAILED, "huggingface.co couldn't continue the download of voices/af_heart.pt")));
        let full = io::Error::from(io::ErrorKind::StorageFull);
        assert_eq!(Failure::io(VOICE_FAILED, "x", &full).shown, DISK_FULL);
        assert_eq!(Failure::io(VOICE_FAILED, "x", &io::Error::from(io::ErrorKind::PermissionDenied)).shown, VOICE_FAILED);
    }

    #[test]
    fn names_the_host_in_messages() {
        assert_eq!(host("https://huggingface.co/hexgrad/Kokoro-82M/resolve/x/config.json"), "huggingface.co");
        assert_eq!(host("http://127.0.0.1:8080/f"), "127.0.0.1");
    }
}
