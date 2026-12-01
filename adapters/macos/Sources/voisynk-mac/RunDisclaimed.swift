@preconcurrency import Darwin
import VoisynkMacCore

/// libSystem's `responsibility_spawnattrs_setdisclaim`, not in the public headers: whether a process spawned with
/// `attrs` is responsible for itself, rather than counted as part of the app that started it, so it doesn't get that
/// app's Accessibility and Screen Recording. Looked up when needed, so a macOS without it only stops this mode, not
/// the whole helper. It returns an error code (0 for success) and doesn't set errno.
private typealias SetDisclaim = @convention(c) (UnsafeMutablePointer<posix_spawnattr_t?>, Int32) -> Int32

/// Become `command` (`posix_spawn` with POSIX_SPAWN_SETEXEC: the same process, its environment, folder and process
/// group), responsible for itself. The app starts the engine's Python and uv this way: they run from the data
/// folder, which any program of the user's can write to, so they mustn't get Voisynk's permissions. They start as a
/// fresh process would, with no signal blocked and every signal's default action. Open files: only the standard
/// three. Returns only if that failed.
func runDisclaimed(_ args: [String]) throws -> Never {
    let command = try disclaimedCommand(args)
    func check(_ code: Int32, _ step: String) throws {
        if code != 0 { throw Failure("Couldn't start \(command[0]) (\(step)): \(String(cString: strerror(code)))") }
    }
    guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "responsibility_spawnattrs_setdisclaim") else {
        throw Failure("Couldn't start \(command[0]) on its own: this macOS can't")
    }
    let setDisclaim = unsafeBitCast(symbol, to: SetDisclaim.self)

    var attrs: posix_spawnattr_t?
    try check(posix_spawnattr_init(&attrs), "attributes")
    defer { posix_spawnattr_destroy(&attrs) }
    try check(setDisclaim(&attrs, 1), "on its own")
    var none = sigset_t(), all = sigset_t()
    sigemptyset(&none)
    sigfillset(&all)
    try check(posix_spawnattr_setsigmask(&attrs, &none), "signal mask")
    try check(posix_spawnattr_setsigdefault(&attrs, &all), "signals")
    let flags = POSIX_SPAWN_SETEXEC | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_CLOEXEC_DEFAULT
    try check(posix_spawnattr_setflags(&attrs, Int16(flags)), "flags")

    var actions: posix_spawn_file_actions_t?
    try check(posix_spawn_file_actions_init(&actions), "files")
    defer { posix_spawn_file_actions_destroy(&actions) }
    for descriptor: Int32 in 0...2 {
        try check(posix_spawn_file_actions_addinherit_np(&actions, descriptor), "files")
    }

    var argv = command.map { strdup($0) } + [nil]
    let status = posix_spawn(nil, command[0], &actions, &attrs, &argv, environ)
    // With POSIX_SPAWN_SETEXEC a success never returns, so any return is a failure.
    if status == 0 { throw Failure("Couldn't become \(command[0])") }
    throw Failure("Couldn't start \(command[0]): \(String(cString: strerror(status)))")
}
