@preconcurrency import Darwin
import VoisynkMacCore

/// libSystem's, not in the public headers: whether a process spawned with `attrs` is responsible for itself, rather
/// than counted as part of the app that started it, so it doesn't get that app's Accessibility and Screen Recording.
@_silgen_name("responsibility_spawnattrs_setdisclaim")
private func responsibility_spawnattrs_setdisclaim(_ attrs: UnsafeMutablePointer<posix_spawnattr_t?>, _ disclaim: Int32) -> Int32

/// Become `command` (`posix_spawn` with POSIX_SPAWN_SETEXEC: the same process, its files, environment, folder and
/// process group), responsible for itself. The app starts the engine's Python and uv this way: they run from the data
/// folder, which any program of the user's can write to, so they mustn't get Voisynk's permissions. They start as a
/// fresh process would, with no signal blocked and every signal's default action. Returns only if that failed.
func runDisclaimed(_ args: [String]) throws -> Never {
    let command = try disclaimedCommand(args)
    var attrs: posix_spawnattr_t?
    posix_spawnattr_init(&attrs)
    defer { posix_spawnattr_destroy(&attrs) }
    guard responsibility_spawnattrs_setdisclaim(&attrs, 1) == 0 else {
        throw Failure("Couldn't start \(command[0]) on its own: \(String(cString: strerror(errno)))")
    }
    var none = sigset_t(), all = sigset_t()
    sigemptyset(&none)
    sigfillset(&all)
    posix_spawnattr_setsigmask(&attrs, &none)
    posix_spawnattr_setsigdefault(&attrs, &all)
    posix_spawnattr_setflags(&attrs, Int16(POSIX_SPAWN_SETEXEC | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF))
    var argv = command.map { strdup($0) } + [nil]
    let status = posix_spawn(nil, command[0], nil, &attrs, &argv, environ)
    throw Failure("Couldn't start \(command[0]): \(String(cString: strerror(status)))")
}
