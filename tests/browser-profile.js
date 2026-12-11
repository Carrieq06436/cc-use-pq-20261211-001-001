function observers() {
  window.caseMetrics = { shifts: [], tasks: [], paint: [] };
  performance.setResourceTimingBufferSize(1200);
  for (const [type, key] of [
    ["layout-shift", "shifts"],
    ["longtask", "tasks"],
    ["paint", "paint"],
  ]) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
    new PerformanceObserver((list) => {
      for (const item of list.getEntries()) {
        if (type === "layout-shift" && item.hadRecentInput) continue;
        window.caseMetrics[key].push({
          time: item.startTime,
          value: item.value ?? item.duration,
          name: item.name,
        });
      }
    }).observe({ type, buffered: true });
  }
}
export function layoutScore(items) {
  let top = 0,
    current = 0,
    start = -Infinity,
    prior = -Infinity;
  for (const row of items.toSorted((a, b) => a.time - b.time)) {
    if (row.time - start > 5000 || row.time - prior > 1000) {
      start = row.time;
      current = 0;
    }
    current += row.value;
    top = Math.max(top, current);
    prior = row.time;
  }
  return top;
}
export function buckets(resources) {
  const groups = { scripts: [], api: [], other: [] };
  for (const row of resources) groups[row.path.startsWith("/js/") ? "scripts" : row.path.startsWith("/api/") ? "api" : "other"].push(row);
  return Object.fromEntries(
    Object.entries(groups).map(([key, rows]) => [
      key,
      {
        bytes: rows.reduce((n, x) => n + x.bytes, 0),
        wire: rows.reduce((n, x) => n + x.wire, 0),
        count: rows.length,
        rows,
      },
    ]),
  );
}
async function observe(page, start) {
  return page.evaluate(async (from) => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const take = (key) => window.caseMetrics[key].filter((row) => row.time >= from);
    return {
      elapsed: Math.round(performance.now() - from),
      overflow: document.documentElement.scrollWidth > innerWidth,
      shifts: take("shifts"),
      tasks: take("tasks"),
      paint: take("paint"),
      resources: performance
        .getEntriesByType("resource")
        .filter((row) => row.startTime >= from)
        .map((row) => ({
          path: new URL(row.name).pathname,
          bytes: row.encodedBodySize,
          wire: row.transferSize,
          start: Math.round(row.startTime),
          end: Math.round(row.responseEnd),
        })),
    };
  }, start);
}
export async function session(browser, mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: 1,
    acceptDownloads: true,
  });
  await context.addInitScript(observers);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Performance.enable");
  await cdp.send("Network.clearBrowserCache");
  if (mobile) {
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 85,
      downloadThroughput: 230000,
      uploadThroughput: 90000,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 3 });
  }
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  const errors = [],
    steps = [];
  page.on("pageerror", (error) => errors.push(error.message));
  async function step(title, action, navigation = false) {
    const start = navigation ? 0 : await page.evaluate(() => performance.now());
    let result;
    try {
      result = await action(page);
    } catch (error) {
      const text = await page
        .locator("main")
        .innerText()
        .catch(() => "");
      throw new Error(title + " · " + text.slice(0, 1000), { cause: error });
    }
    const data = await observe(page, start);
    steps.push({
      title,
      ms: data.elapsed,
      overflow: data.overflow,
      cls: layoutScore(data.shifts),
      long: data.tasks.map((row) => row.value),
      ...buckets(data.resources),
    });
    return result;
  }
  async function finish() {
    const coverage = (await page.coverage.stopJSCoverage())
      .filter((row) => new URL(row.url).pathname.startsWith("/js/"))
      .map((row) => ({
        path: new URL(row.url).pathname,
        functions: row.functions.length,
        used: row.functions.filter((fn) => fn.ranges[0]?.count > 0).length,
        unused: row.functions.flatMap((fn) => fn.ranges).filter((r) => !r.count).length,
      }));
    const perf = await cdp.send("Performance.getMetrics");
    return {
      steps,
      errors,
      coverage,
      runtime: perf.metrics.filter((row) => /^(TaskDuration|LayoutDuration|ScriptDuration|JSHeapUsedSize)$/.test(row.name)),
    };
  }
  return {
    page,
    step,
    finish,
    clear: () => cdp.send("Network.clearBrowserCache"),
    close: () => context.close(),
  };
}
