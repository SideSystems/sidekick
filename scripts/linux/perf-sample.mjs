#!/usr/bin/env node
// CPU and memory of SideKick and its WebKit helper processes, read from /proc (Linux).
//
//   node scripts/linux/perf-sample.mjs --seconds 120 --label B-baseline [--out docs/perf/samples.jsonl]
//
// Samples every process whose name is one of the app's at the start and at the end of the window (RSS every 5 s too),
// prints a table, and appends one JSON line to --out when given. Keep the app window visible and unoccluded while it runs:
// WebKit throttles hidden windows and the numbers would mean nothing.

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const APP_COMMS = new Set(["sidekick", "WebKitWebProces", "WebKitNetworkPr", "WebKitGPUProces"]);

/** `/proc/<pid>/stat`: the comm is in parentheses and may itself contain them, so split on the last `)`. */
export function parseStat(text) {
  const open = text.indexOf("(");
  const close = text.lastIndexOf(")");
  const pid = Number(text.slice(0, open).trim());
  const comm = text.slice(open + 1, close);
  const rest = text.slice(close + 2).split(" ");
  return { pid, ppid: Number(rest[1]), comm, utime: Number(rest[11]), stime: Number(rest[12]), threads: Number(rest[17]) };
}

/** `VmRSS` from `/proc/<pid>/status`, in kB; 0 when missing (kernel threads, exited processes). */
export function parseStatusRssKb(text) {
  const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(text);
  return match ? Number(match[1]) : 0;
}

/** CPU use between two tick counts, 100 % per fully used core. */
export function cpuPercent(prevTicks, nextTicks, clkTck, elapsedS) {
  return ((nextTicks - prevTicks) / clkTck / elapsedS) * 100;
}

/**
 * CPU per thread name between two `tid → {comm, ticks}` maps, threads of the same name summed (tokio and WebKit run
 * pools), heaviest first, at most `n`. A thread born in between counts from zero.
 */
export function threadUsage(before, after, clkTck, elapsedS, n) {
  const byName = new Map();
  for (const [tid, t] of after) {
    const ticks = t.ticks - (before.get(tid)?.ticks ?? 0);
    const entry = byName.get(t.comm) ?? { comm: t.comm, ticks: 0, count: 0 };
    entry.ticks += ticks;
    entry.count++;
    byName.set(t.comm, entry);
  }
  return [...byName.values()]
    .sort((a, b) => b.ticks - a.ticks)
    .slice(0, n)
    .map((e) => ({ comm: e.comm, cpuPct: Math.round(cpuPercent(0, e.ticks, clkTck, elapsedS) * 10) / 10, count: e.count }));
}

export function isAppProcess(comm) {
  return APP_COMMS.has(comm);
}

/** The pids of every `sidekick` and of the app-named helpers descended from one (other apps run WebKit too). */
export function appPids(procs) {
  const parent = new Map(procs.map((p) => [p.pid, p.ppid]));
  const roots = new Set(procs.filter((p) => p.comm === "sidekick").map((p) => p.pid));
  const out = new Set();
  for (const p of procs) {
    if (!isAppProcess(p.comm)) continue;
    for (let pid = p.pid, hops = 0; pid > 1 && hops < 64; pid = parent.get(pid) ?? 0, hops++) {
      if (roots.has(pid)) {
        out.add(p.pid);
        break;
      }
    }
  }
  return out;
}

function read(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function clockTicks() {
  try {
    return Number(execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }).trim()) || 100;
  } catch {
    return 100;
  }
}

function imageDecoderThreads(pid) {
  let count = 0;
  try {
    for (const tid of readdirSync(`/proc/${pid}/task`)) {
      if (read(`/proc/${pid}/task/${tid}/comm`)?.trim() === "ImageDecoder") count++;
    }
  } catch {
    // exited
  }
  return count;
}

function threads(pid) {
  const out = new Map();
  try {
    for (const tid of readdirSync(`/proc/${pid}/task`)) {
      const stat = read(`/proc/${pid}/task/${tid}/stat`);
      if (!stat) continue;
      const t = parseStat(stat);
      out.set(t.pid, { comm: t.comm, ticks: t.utime + t.stime });
    }
  } catch {
    // exited
  }
  return out;
}

function snapshot() {
  const all = [];
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    const stat = read(`/proc/${name}/stat`);
    if (stat) all.push(parseStat(stat));
  }
  const keep = appPids(all);
  const out = new Map();
  for (const p of all) {
    if (keep.has(p.pid)) {
      out.set(p.pid, { ...p, rssKb: parseStatusRssKb(read(`/proc/${p.pid}/status`) ?? ""), tasks: threads(p.pid) });
    }
  }
  return out;
}

function args(argv) {
  const opts = { seconds: 60, label: "sample", out: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--seconds") opts.seconds = Number(argv[++i]);
    else if (argv[i] === "--label") opts.label = argv[++i];
    else if (argv[i] === "--out") opts.out = argv[++i];
  }
  return opts;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const opts = args(process.argv.slice(2));
  const clkTck = clockTicks();
  const start = snapshot();
  if (start.size === 0) {
    console.error("no SideKick processes found");
    process.exit(1);
  }
  const startedAt = performance.now();
  const peakRss = new Map([...start].map(([pid, p]) => [pid, p.rssKb]));
  const endAt = startedAt + opts.seconds * 1000;
  while (performance.now() < endAt) {
    await sleep(Math.min(5000, endAt - performance.now()));
    for (const [pid, p] of snapshot()) peakRss.set(pid, Math.max(peakRss.get(pid) ?? 0, p.rssKb));
  }
  const end = snapshot();
  const elapsedS = (performance.now() - startedAt) / 1000;
  const processes = [];
  for (const [pid, a] of start) {
    const b = end.get(pid);
    if (!b) continue;
    processes.push({
      comm: a.comm,
      pid,
      cpuPct: Math.round(cpuPercent(a.utime + a.stime, b.utime + b.stime, clkTck, elapsedS) * 10) / 10,
      rssMb: Math.round(a.rssKb / 1024),
      rssMbEnd: Math.round(b.rssKb / 1024),
      rssMbPeak: Math.round((peakRss.get(pid) ?? 0) / 1024),
      threads: b.threads,
      imageDecoderThreads: imageDecoderThreads(pid),
      topThreads: threadUsage(a.tasks, b.tasks, clkTck, elapsedS, 8),
    });
  }
  processes.sort((x, y) => y.cpuPct - x.cpuPct);
  const totalCpuPct = Math.round(processes.reduce((sum, p) => sum + p.cpuPct, 0) * 10) / 10;
  const record = { label: opts.label, at: new Date().toISOString(), seconds: Math.round(elapsedS), processes, totalCpuPct };
  console.table(processes.map(({ topThreads, ...p }) => p));
  for (const p of processes) {
    if (p.cpuPct < 1) continue;
    console.log(
      `${p.comm} (${p.pid}) busiest threads: ${p.topThreads.map((t) => `${t.comm}${t.count > 1 ? `×${t.count}` : ""} ${t.cpuPct} %`).join(", ")}`,
    );
  }
  console.log(`${opts.label}: total CPU ${totalCpuPct} % over ${record.seconds} s`);
  if (opts.out) appendFileSync(opts.out, `${JSON.stringify(record)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
