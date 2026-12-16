import { execFile } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

export const PTY_JOB_ENV = "ROVE_PTY_JOB"
export const PTY_JOB_OWNER_ENV = "ROVE_PTY_JOB_OWNER"

export const PTY_JOB_LAUNCHER_CS = `
using System;
using System.Runtime.InteropServices;
using System.Text;
static class RovePtyJob {
  [StructLayout(LayoutKind.Sequential)] struct BASIC { public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags; public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit; public UIntPtr Affinity; public uint PriorityClass, SchedulingClass; }
  [StructLayout(LayoutKind.Sequential)] struct IO { public ulong R, W, O, RB, WB, OB; }
  [StructLayout(LayoutKind.Sequential)] struct EXT { public BASIC Basic; public IO Io; public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed; }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct SI { public int cb; public string lpReserved, lpDesktop, lpTitle; public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  delegate bool CtrlHandler(uint type);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr sa, string name);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int cls, ref EXT info, int len);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr GetCommandLine();
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref SI si, out PI pi);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll")] static extern bool SetConsoleCtrlHandler(CtrlHandler h, bool add);
  [DllImport("kernel32.dll")] static extern bool SetProcessWorkingSetSize(IntPtr p, IntPtr min, IntPtr max);
  static CtrlHandler keep;
  static int SkipToken(string s, int i) {
    if (i < s.Length && s[i] == '"') { int end = s.IndexOf('"', i + 1); return end < 0 ? s.Length : end + 1; }
    while (i < s.Length && s[i] != ' ' && s[i] != '\\t') i++;
    return i;
  }
  static int SkipSpace(string s, int i) { while (i < s.Length && (s[i] == ' ' || s[i] == '\\t')) i++; return i; }
  static int Main() {
    string raw = Marshal.PtrToStringUni(GetCommandLine());
    string rest = raw.Substring(SkipSpace(raw, SkipToken(raw, 0)));
    if (rest.Length == 0) { Console.Error.WriteLine("rove-pty-job: usage: <command line> (job name in ${PTY_JOB_ENV})"); return 2; }
    string name = Environment.GetEnvironmentVariable("${PTY_JOB_ENV}");
    IntPtr job = String.IsNullOrEmpty(name) ? IntPtr.Zero : CreateJobObject(IntPtr.Zero, name);
    if (job != IntPtr.Zero) {
      EXT info = new EXT();
      info.Basic.LimitFlags = 0x2000; // KILL_ON_JOB_CLOSE; no BREAKAWAY_OK (see module doc)
      SetInformationJobObject(job, 9, ref info, Marshal.SizeOf(typeof(EXT)));
      AssignProcessToJobObject(job, GetCurrentProcess());
    }
    keep = delegate (uint type) { return type <= 1; }; // CTRL_C, CTRL_BREAK: the shell's to handle
    SetConsoleCtrlHandler(keep, true);
    SI si = new SI(); si.cb = Marshal.SizeOf(typeof(SI));
    PI pi;
    if (!CreateProcess(null, new StringBuilder(rest), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref si, out pi)) {
      Console.Error.WriteLine("rove-pty-job: could not start " + rest + " (error " + Marshal.GetLastWin32Error() + ")");
      return 1;
    }
    // From here it only waits: hand its pages back (14 MB resident → 2 MB per tab, measured).
    SetProcessWorkingSetSize(GetCurrentProcess(), (IntPtr)(-1), (IntPtr)(-1));
    WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
    uint code;
    GetExitCodeProcess(pi.hProcess, out code);
    GC.KeepAlive(keep);
    return (int)code;
  }
}
`

const COMPILE_TIMEOUT_MS = 30_000
const SELF_TEST_TIMEOUT_MS = 10_000
const SELF_TEST_EXIT_CODE = 7

function run(
  file: string,
  args: readonly string[],
  timeout: number,
  env?: NodeJS.ProcessEnv,
): Promise<{ code: number | null; output: string }> {
  return new Promise((done) => {
    try {
      const child = execFile(file, [...args], { windowsHide: true, timeout, env }, (err, stdout, stderr) => {
        const output = `${stdout}${stderr}`.trim() || err?.message || ""
        done({ code: child.exitCode, output })
      })
    } catch (err) {
      done({ code: null, output: (err as Error).message })
    }
  })
}

export function findCsc(env: NodeJS.ProcessEnv = process.env): string | null {
  const root = env.SystemRoot || env.windir || "C:\\Windows"
  for (const framework of ["Framework64", "Framework"]) {
    const csc = join(root, "Microsoft.NET", framework, "v4.0.30319", "csc.exe")
    if (existsSync(csc)) return csc
  }
  return null
}

export function launcherFileName(source: string = PTY_JOB_LAUNCHER_CS): string {
  return `rove-pty-job-${createHash("sha256").update(source).digest("hex").slice(0, 12)}.exe`
}

export function newPtyJobName(): string {
  return `Local\\rove-pty-${randomUUID()}`
}

export type PtyJobLauncher =
  | { readonly path: string; readonly reason?: undefined }
  | { readonly path: null; readonly reason: string }

async function compileLauncher(binDir: string, exe: string): Promise<string | null> {
  const csc = findCsc()
  if (!csc) return "no .NET Framework csc.exe"
  mkdirSync(binDir, { recursive: true })
  const tag = `${process.pid}-${randomUUID().slice(0, 8)}`
  const src = join(binDir, `rove-pty-job-${tag}.cs`)
  const tmp = join(binDir, `rove-pty-job-${tag}.exe`)
  try {
    writeFileSync(src, PTY_JOB_LAUNCHER_CS)
    const built = await run(csc, ["/nologo", "/target:exe", "/optimize+", `/out:${tmp}`, src], COMPILE_TIMEOUT_MS)
    if (built.code !== 0 || !existsSync(tmp)) return `csc failed: ${built.output}`
    try {
      renameSync(tmp, exe)
    } catch (err) {
      if (!existsSync(exe)) return `could not place ${exe}: ${(err as Error).message}`
    }
    return null
  } finally {
    rmSync(src, { force: true })
    rmSync(tmp, { force: true })
  }
}

async function selfTest(exe: string): Promise<string | null> {
  const comspec = process.env.ComSpec || "cmd.exe"
  const probe = await run(exe, [comspec, "/d", "/c", `exit ${SELF_TEST_EXIT_CODE}`], SELF_TEST_TIMEOUT_MS, {
    ...process.env,
    [PTY_JOB_ENV]: newPtyJobName(),
  })
  return probe.code === SELF_TEST_EXIT_CODE ? null : `self-test exited ${probe.code}: ${probe.output}`
}

export async function ensurePtyJobLauncher(binDir: string): Promise<PtyJobLauncher> {
  try {
    const exe = join(binDir, launcherFileName())
    let cachedFailure: string | null = null
    if (existsSync(exe)) {
      cachedFailure = await selfTest(exe)
      if (cachedFailure === null) return { path: exe }
      rmSync(exe, { force: true })
    }
    const compileFailure = await compileLauncher(binDir, exe)
    if (compileFailure) return { path: null, reason: compileFailure }
    const failure = await selfTest(exe)
    if (failure === null) return { path: exe }
    return { path: null, reason: cachedFailure ? `${failure} (rebuilt after: ${cachedFailure})` : failure }
  } catch (err) {
    return { path: null, reason: `launcher setup failed: ${(err as Error).message}` }
  }
}

function sameSocket(a: string, b: string): boolean {
  const norm = (p: string) => resolve(p.replace(/\//g, "\\")).toLowerCase()
  return norm(a) === norm(b)
}

export interface PtyJobLaunch {
  readonly job: string
  readonly mode: "escape" | "join"
}

export function withoutPtyJob(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env }
  delete out[PTY_JOB_ENV]
  delete out[PTY_JOB_OWNER_ENV]
  return out
}

export function ptyJobLaunch(env: NodeJS.ProcessEnv, ownDaemonSocket: string): PtyJobLaunch | null {
  const job = env[PTY_JOB_ENV]
  const owner = env[PTY_JOB_OWNER_ENV]
  if (!job || !owner) return null
  return { job, mode: sameSocket(owner, ownDaemonSocket) ? "escape" : "join" }
}
