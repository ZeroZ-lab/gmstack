"""Build the replay command. Never retry an unavailable sandbox on the host."""
import json
import shutil
import sys
from pathlib import Path


def sandbox(work, scratch, command, tools=()):
    work, scratch = work.resolve(), scratch.resolve()
    if sys.platform == "darwin":
        policy = ('(version 1)(allow default)(deny network*)'
                  f'(deny file-write* (require-all (require-not (subpath {json.dumps(str(scratch), ensure_ascii=False)})) '
                  '(require-not (literal "/dev/null"))))')
        return ["sandbox-exec", "-p", policy, *command]
    if sys.platform != "linux" or not shutil.which("bwrap"):
        raise RuntimeError("Replay requires macOS sandbox-exec or Linux bubblewrap with user namespaces")
    # Mount the runner and standard tools, leaving host home directories and
    # socket directories outside the sandbox. Python venv links need both roots.
    args = ["bwrap", "--unshare-all", "--die-with-parent", "--new-session",
            "--cap-drop", "ALL", "--proc", "/proc", "--dev", "/dev"]
    for path in ["/usr", "/bin", "/lib", "/lib64", "/etc"]:
        args.extend(["--ro-bind-try", path, path])
    executables = []
    prefixes = {}
    for name in [command[0], *tools]:
        tool = shutil.which(name)
        if not tool:
            raise RuntimeError(f"Missing replay tool: {name}")
        path = Path(tool).absolute()
        executables.append(path)
        for location in (path, path.resolve()):
            # Tools in bin/ may need their installation's libraries and data.
            # For a standalone executable, bind just the file, never its grandparent.
            prefix = location.parent.parent if location.parent.name in ("bin", "sbin") else location
            prefixes[prefix] = None
    for prefix in prefixes:
        if prefix == Path("/"):
            continue
        if not prefix.is_relative_to("/usr"):
            args.extend(["--ro-bind", str(prefix), str(prefix)])
    # Grid permits writes to its disposable project. Other suites keep the
    # project read-only and provide a separate writable temporary directory.
    if not work.is_relative_to(scratch):
        args.extend(["--ro-bind", str(work), str(work)])
    return [*args, "--bind", str(scratch), str(scratch), "--remount-ro", "/",
            "--chdir", str(work), "--", str(executables[0]), *command[1:]]
