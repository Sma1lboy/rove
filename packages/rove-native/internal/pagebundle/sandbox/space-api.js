(function spacePageForms() {
  const sender = (one) => (one instanceof HTMLButtonElement || one instanceof HTMLInputElement) && /^(submit|image)$/.test(one.type) ? one : null, oneLine = (one) => one instanceof HTMLInputElement && /^(text|search|tel|url|email|password|number|date|month|week|time|datetime-local)$/.test(one.type) ? one : null, sending = new WeakSet, submit = (form, submitter) => {
    if (sending.has(form) || !form.isConnected)
      return;
    sending.add(form);
    try {
      if (!form.noValidate && !submitter?.formNoValidate && !form.reportValidity())
        return;
      if (form.dispatchEvent(new SubmitEvent("submit", { bubbles: !0, cancelable: !0, submitter })) && (submitter?.getAttribute("formmethod") ?? form.method) === "dialog")
        form.closest("dialog")?.close(submitter?.value);
    } finally {
      sending.delete(form);
    }
  };
  HTMLFormElement.prototype.requestSubmit = function(submitter) {
    submit(this, submitter ?? null);
  };
  const once = (name, act) => {
    const seen = new WeakSet, take = (event) => {
      if (seen.has(event) || event.defaultPrevented)
        return;
      seen.add(event);
      const go = act(event);
      if (!go)
        return;
      event.preventDefault();
      go();
    };
    window.addEventListener(name, (event) => void setTimeout(() => take(event)), !0);
    window.addEventListener(name, take);
  };
  once("click", ({ target }) => {
    const pressed = target instanceof Element ? sender(target.closest("button, input")) : null, form = pressed?.form;
    return form ? () => submit(form, pressed) : null;
  });
  once("keydown", (event) => {
    const { key, isComposing, target } = event, form = key === "Enter" && !isComposing && target instanceof Element ? oneLine(target)?.form : null;
    if (!form)
      return null;
    const parts = [...form.elements];
    return parts.some(sender) || parts.filter(oneLine).length > 1 ? null : () => submit(form, null);
  });
})();(function spacePageApi(port) {
  const rows = new Map, waiting = new Map, onData = new Set, onSessions = new Set, onRuns = new Set, onTheme = new Set;
  let me = { id: "", name: "", role: "view" }, sessions = [], runs = [], jobs = [], look = { mode: "light", colors: {} }, started = !1, asked = 0, typedAt = 0, begin = () => {};
  const ready = new Promise((resolve) => {
    begin = resolve;
  }), ask = (message) => new Promise((resolve, reject) => {
    const id = ++asked;
    waiting.set(id, { resolve, reject });
    port.postMessage({ ...message, id });
  }), list = (prefix = "") => [...rows.values()].filter((row) => row.key.startsWith(prefix)).sort((a, b) => a.key < b.key ? -1 : 1), call = (hear) => {
    try {
      hear();
    } catch (err) {
      reportError(err);
    }
  }, each = (listeners, value) => {
    for (const hear of listeners)
      call(() => hear(value));
  }, heard = (listeners, now) => {
    return (hear) => {
      const mine = (value) => hear(value);
      listeners.add(mine);
      if (started)
        call(() => hear(now()));
      return () => void listeners.delete(mine);
    };
  }, tellRows = (moved) => {
    for (const { prefix, hear } of [...onData])
      if (!moved || moved.some(({ key }) => key.startsWith(prefix)))
        call(() => hear(list(prefix)));
  }, wear = (theme) => {
    look = theme;
    const { style } = document.documentElement;
    style.setProperty("--rove-mode", theme.mode);
    if (theme.colors.paper)
      style.setProperty("--rove-paper", theme.colors.paper);
  }, newestRuns = () => [...runs].sort((a, b) => b.at - a.at), write = async (one, ifRev) => {
    return (await ask({
      type: "write",
      writes: [ifRev === void 0 ? one : { ...one, ifRev }]
    })).changes;
  }, set = async (key, value, options) => {
    const plain = JSON.parse(JSON.stringify(value) ?? "");
    return (await write({ key, value: plain }, options?.ifRev)).find((change) => change.key === key) ?? rows.get(key);
  }, api = {
    ready,
    get me() {
      return me;
    },
    data: {
      get: (key) => rows.get(key),
      list,
      set,
      remove: async (key, options) => void await write({ key, remove: !0 }, options?.ifRev),
      update: async (key, change) => {
        let row = rows.get(key);
        for (let tries = 1;; tries++)
          try {
            return await set(key, await change(row?.value), { ifRev: row?.rev ?? 0 });
          } catch (err) {
            const { code, data } = err;
            if (code !== "SPACE_CONFLICT" || tries === 20)
              throw err;
            row = data?.rows?.find((one) => one.key === key);
          }
      },
      on(prefix, hear) {
        const mine = { prefix, hear };
        onData.add(mine);
        if (started)
          call(() => hear(list(prefix)));
        return () => void onData.delete(mine);
      }
    },
    sessions: { list: () => sessions, on: heard(onSessions, () => sessions) },
    get jobs() {
      return jobs;
    },
    run: (job, params = {}) => ask({ type: "run", job, params }),
    runs: { on: heard(onRuns, newestRuns) },
    open: (target) => ask({ type: "open", target }),
    theme: {
      get mode() {
        return look.mode;
      },
      get colors() {
        return look.colors;
      },
      on: heard(onTheme, () => look)
    }
  };
  Object.defineProperty(window, "rove", { value: api });
  port.onmessage = ({ data: said }) => {
    switch (said.type) {
      case "start":
        me = said.me;
        for (const row of said.rows)
          rows.set(row.key, row);
        sessions = said.sessions;
        runs = said.runs;
        jobs = said.jobs;
        wear(said.theme);
        started = !0;
        begin();
        tellRows();
        each(onSessions, sessions);
        each(onRuns, newestRuns());
        each(onTheme, look);
        return;
      case "changes":
        for (const change of said.changes)
          if ("removed" in change)
            rows.delete(change.key);
          else
            rows.set(change.key, change);
        return tellRows(said.changes);
      case "rows":
        rows.clear();
        for (const row of said.rows)
          rows.set(row.key, row);
        return tellRows();
      case "sessions":
        sessions = said.sessions;
        return each(onSessions, sessions);
      case "run":
        runs = [...runs.filter((run) => run.id !== said.run.id), said.run];
        return each(onRuns, newestRuns());
      case "theme":
        wear(said.theme);
        return each(onTheme, look);
      case "reply": {
        const asker = waiting.get(said.id);
        waiting.delete(said.id);
        if (said.ok)
          asker?.resolve(said.result);
        else
          asker?.reject(Object.assign(Error(said.message), { code: said.code, data: said.data }));
      }
    }
  };
  const failed = (message) => port.postMessage({ type: "error", message: `${message}`.slice(0, 500) });
  window.addEventListener("error", (event) => {
    const { target, message } = event;
    if (target instanceof HTMLScriptElement)
      failed(`a script could not be loaded: ${target.src.slice(0, 200)}`);
    else if (message)
      failed(message);
  }, !0);
  window.addEventListener("unhandledrejection", ({ reason }) => failed(reason?.message ?? reason));
  window.addEventListener("load", () => port.postMessage({ type: "loaded" }));
  const typing = () => {
    const now = Date.now();
    if (now - typedAt < 500)
      return;
    typedAt = now;
    port.postMessage({ type: "typing" });
  };
  for (const name of ["input", "keydown", "dragover"])
    window.addEventListener(name, typing, !0);
  window.addEventListener("pointermove", (event) => event.buttons > 0 && typing(), !0);
})(port)
