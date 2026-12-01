/// The program and arguments of `voisynk-mac run-disclaimed <program> [arguments…]`: the program by its absolute path
/// (never looked up on PATH), then its arguments as given.
public func disclaimedCommand(_ args: [String]) throws -> [String] {
    guard let program = args.first, program.hasPrefix("/") else {
        throw Failure("Usage: voisynk-mac run-disclaimed /path/to/program [arguments…]")
    }
    return args
}
