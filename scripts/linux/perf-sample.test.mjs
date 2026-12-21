import { describe, expect, test } from "vitest";
import { appPids, cpuPercent, threadUsage, isAppProcess, parseStat, parseStatusRssKb } from "./perf-sample.mjs";

describe("parseStat", () => {
  test("reads pid, comm, CPU ticks and thread count", () => {
    const text = "4242 (WebKitWebProces) S 1 2 3 4 5 6 7 8 9 10 1500 300 0 0 20 0 37 0 100 200 300";
    expect(parseStat(text)).toEqual({ pid: 4242, ppid: 1, comm: "WebKitWebProces", utime: 1500, stime: 300, threads: 37 });
  });

  test("splits on the last parenthesis so a comm may contain ') ('", () => {
    const text = "7 (a) (b) S 1 2 3 4 5 6 7 8 9 10 11 12 0 0 20 0 2 0";
    expect(parseStat(text).comm).toBe("a) (b");
    expect(parseStat(text).utime).toBe(11);
  });
});

test("parseStatusRssKb reads VmRSS", () => {
  expect(parseStatusRssKb("Name:\tx\nVmRSS:\t  123456 kB\n")).toBe(123456);
  expect(parseStatusRssKb("Name:\tx\n")).toBe(0);
});

test("cpuPercent counts cores as 100 % each", () => {
  expect(cpuPercent(1000, 1600, 100, 2)).toBe(300);
});

test("isAppProcess matches the app and its WebKit helpers only", () => {
  expect(isAppProcess("sidekick")).toBe(true);
  expect(isAppProcess("WebKitWebProces")).toBe(true);
  expect(isAppProcess("WebKitNetworkPr")).toBe(true);
  expect(isAppProcess("WebKitGPUProces")).toBe(true);
  expect(isAppProcess("firefox")).toBe(false);
});

test("appPids keeps WebKit helpers only under a sidekick process", () => {
  const procs = [
    { pid: 10, ppid: 1, comm: "sidekick" },
    { pid: 11, ppid: 10, comm: "WebKitWebProces" },
    { pid: 12, ppid: 10, comm: "WebKitNetworkPr" },
    { pid: 20, ppid: 1, comm: "other-app" },
    { pid: 21, ppid: 20, comm: "WebKitWebProces" },
  ];
  expect([...appPids(procs)].sort()).toEqual([10, 11, 12]);
});

test("threadUsage groups threads by name and sorts by CPU", () => {
  const before = new Map([
    [1, { comm: "sidekick", ticks: 100 }],
    [2, { comm: "tokio-runtime-w", ticks: 10 }],
    [3, { comm: "tokio-runtime-w", ticks: 10 }],
    [4, { comm: "mpv/vo", ticks: 0 }],
  ]);
  const after = new Map([
    [1, { comm: "sidekick", ticks: 300 }],
    [2, { comm: "tokio-runtime-w", ticks: 60 }],
    [3, { comm: "tokio-runtime-w", ticks: 110 }],
    [4, { comm: "mpv/vo", ticks: 20 }],
    [5, { comm: "new", ticks: 5 }],
  ]);
  expect(threadUsage(before, after, 100, 2, 2)).toEqual([
    { comm: "sidekick", cpuPct: 100, count: 1 },
    { comm: "tokio-runtime-w", cpuPct: 75, count: 2 },
  ]);
});
