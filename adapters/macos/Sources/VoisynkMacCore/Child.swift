import Darwin
import Foundation

/// Runs `executable` with `arguments`, writes `input` to its stdin and closes it, and waits at most `seconds`: its exit
/// status and stdout, or nil if it hadn't ended (then it's killed: SIGTERM, then SIGKILL after 0.5 s). Throws when it
/// can't be started. Its stderr is this process's own, so what it says there reaches the same log.
///
/// Unlike `within`, a stuck child can be ended: on macOS 27 Vision's accurate pass has been seen never to return, and it
/// then holds up every later request in the same process, so the accurate pass runs in a child that can be killed.
public func runChild(_ executable: URL, _ arguments: [String], input: Data, within seconds: TimeInterval) throws
    -> (status: Int32, stdout: Data)?
{
    let process = Process()
    process.executableURL = executable
    process.arguments = arguments
    let stdin = Pipe()
    let stdout = Pipe()
    process.standardInput = stdin
    process.standardOutput = stdout
    let ended = DispatchSemaphore(value: 0)
    process.terminationHandler = { _ in ended.signal() }
    try process.run()

    // stdin and stdout each on a thread of their own: a child that reads its input only after writing (or never) can't
    // stall on a full pipe, and neither can this side.
    let writing = stdin.fileHandleForWriting
    let writer = writing.fileDescriptor
    // A child that exits without reading all of it would otherwise end this process with SIGPIPE.
    _ = fcntl(writer, F_SETNOSIGPIPE, 1)
    let written = DispatchSemaphore(value: 0)
    let writeThread = Thread {
        input.withUnsafeBytes { bytes in
            var offset = 0
            while offset < bytes.count {
                let count = write(writer, bytes.baseAddress! + offset, bytes.count - offset)
                if count > 0 {
                    offset += count
                } else if count < 0 && errno == EINTR {
                    continue
                } else {
                    break  // the child has gone, or closed its stdin
                }
            }
        }
        try? writing.close()
        written.signal()
    }
    writeThread.start()

    let output = DataBox()
    let read = DispatchSemaphore(value: 0)
    let readThread = Thread {
        output.set(stdout.fileHandleForReading.readDataToEndOfFile())
        read.signal()
    }
    readThread.start()

    let deadline = DispatchTime.now() + seconds
    guard ended.wait(timeout: deadline) == .success else {
        process.terminate()
        if ended.wait(timeout: .now() + 0.5) != .success {
            kill(process.processIdentifier, SIGKILL)
            _ = ended.wait(timeout: .now() + 0.5)
        }
        return nil
    }
    // It has ended, so its stdout closes now; a grandchild still holding it open would be the only reason to wait.
    guard read.wait(timeout: .now() + 1) == .success else { return nil }
    _ = written.wait(timeout: .now() + 1)
    return (process.terminationStatus, output.value)
}

/// This helper's own executable, for running a part of it in a child: the kernel's record of the file it was started
/// from (absolute, links resolved), so neither the way it was started nor where it sits matters. Not
/// `CommandLine.arguments[0]`, which is whatever the starter passed (a bare name found on PATH, or a path relative to
/// a working folder); not `Bundle.main`, whose executable is, by its documented meaning, the bundle's, and the helper
/// sits inside Voisynk.app beside the app's own executable. Nil if the kernel won't say: no guess, since a wrong one
/// could start the app instead.
public func ownExecutable() -> URL? {
    var buffer = [UInt8](repeating: 0, count: 4 * Int(MAXPATHLEN))
    let length = proc_pidpath(getpid(), &buffer, UInt32(buffer.count))
    guard length > 0 else { return nil }
    return URL(fileURLWithPath: String(decoding: buffer.prefix(Int(length)), as: UTF8.self))
}

/// Where the reading thread leaves the child's stdout. The lock makes the one write and the later read safe, which the
/// compiler can't see, hence `@unchecked`.
private final class DataBox: @unchecked Sendable {
    private let lock = NSLock()
    private var stored = Data()

    func set(_ data: Data) {
        lock.lock()
        stored = data
        lock.unlock()
    }

    var value: Data {
        lock.lock()
        defer { lock.unlock() }
        return stored
    }
}
