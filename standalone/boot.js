/* Sphere Desk 1.1.0 corporate boot. ES5 on purpose so it can report a parser failure in the planner script. */
(function () {
  var APP_VERSION = "1.1.0";
  var MAX_EVENTS = 40;
  var tests = [];
  var events = [];

  function textOf(error) {
    if (!error) return "Error";
    var name = error.name || "Error";
    return error.message ? name + ": " + error.message : name;
  }

  function explainDirective(directive, sample) {
    var d = String(directive || "");
    var s = String(sample || "");
    if (/(^|[^A-Za-z])eval([^A-Za-z]|$)/.test(s)) return "Rule against dynamic code execution (eval).";
    if (d === "script-src" || d === "script-src-elem" || d === "script-src-attr") {
      return "Script policy: the browser blocked JavaScript code due to a security rule.";
    }
    if (d === "style-src" || d === "style-src-elem" || d === "style-src-attr") {
      return "Style policy: the browser blocked embedded or external CSS.";
    }
    if (d === "connect-src") return "Connection policy: network communication was blocked (fetch, API, or WebSocket).";
    if (d === "img-src") return "Image policy: external image blocked.";
    if (d === "font-src") return "Font policy: external font blocked.";
    if (d === "frame-src" || d === "child-src") return "Embedded content policy: iframe blocked.";
    if (d === "worker-src") return "Worker policy: the browser blocked a web worker.";
    if (d === "object-src") return "Plugin policy: the browser blocked an embedded object.";
    if (d === "media-src") return "Media policy: the browser blocked audio or video.";
    if (d === "base-uri") return "Base policy: the browser blocked a base URL change.";
    if (d === "form-action") return "Form policy: the browser blocked a form submission.";
    if (d === "default-src") return "General security rule: resource not allowed.";
    if (!d) return "";
    return "Security rule: " + d + ".";
  }

  function bannerNodes() {
    return {
      box: document.getElementById("security-banner"),
      what: document.getElementById("security-what"),
      rule: document.getElementById("security-rule"),
      details: document.getElementById("security-details"),
    };
  }

  function fillDiagnostics() {
    var list = document.getElementById("diagnostics-list");
    if (!list) return;
    while (list.firstChild) list.removeChild(list.firstChild);
    tests.forEach(function (item) {
      var li = document.createElement("li");
      li.textContent = item.name + ": " + item.status + (item.errorName ? " (" + item.errorName + ")" : "");
      list.appendChild(li);
    });
    if (!events.length) {
      var empty = document.createElement("li");
      empty.textContent = "No security events recorded.";
      list.appendChild(empty);
      return;
    }
    events.forEach(function (item) {
      var row = document.createElement("li");
      row.textContent = "Blocked: " + item.what + " — " + (item.rule || "No specific rule was identified.");
      list.appendChild(row);
    });
  }

  function paintBanner() {
    var nodes = bannerNodes();
    if (!nodes.box) return;
    var latest = events[events.length - 1];
    if (!latest) return;
    nodes.box.hidden = false;
    if (nodes.what) nodes.what.textContent = "What was blocked: " + latest.what;
    if (nodes.rule) {
      nodes.rule.textContent = latest.rule
        ? "Rule: " + latest.rule
        : "No specific rule was identified. The block may have been caused by antivirus, a proxy, or a DLP tool. Check with IT.";
    }
    if (nodes.details) {
      nodes.details.textContent = events
        .map(function (item) {
          return item.what + "\n" + (item.rule || "No specific rule was identified.") + (item.detail ? "\n" + item.detail : "");
        })
        .join("\n\n");
    }
    var panel = document.getElementById("diagnostics-panel");
    if (panel && !panel.hidden) fillDiagnostics();
  }

  function report(entry) {
    var what = entry && entry.what ? String(entry.what) : "Part of Sphere Desk";
    var rule = entry && entry.rule ? String(entry.rule) : "";
    var detail = entry && entry.detail ? String(entry.detail) : "";
    var key = what + "|" + rule + "|" + detail.slice(0, 180);
    for (var i = 0; i < events.length; i += 1) {
      var prev = events[i];
      if (prev.what + "|" + prev.rule + "|" + String(prev.detail || "").slice(0, 180) === key) return;
    }
    events.push({ what: what, rule: rule, detail: detail });
    if (events.length > MAX_EVENTS) events.shift();
    try {
      console.error("Sphere Desk security: " + what + " — " + (rule || "unidentified") + (detail ? " (" + detail + ")" : ""));
    } catch (ignore) {
      /* console can be sealed */
    }
    paintBanner();
  }

  function policyKind(name, message) {
    var blob = String(name || "") + " " + String(message || "");
    if (name === "QuotaExceededError" || /quota/i.test(blob)) return "quota";
    if (name === "SyntaxError" || /Unexpected token|unexpected token/i.test(message || "")) return "syntax";
    if (name === "SecurityError") return "security";
    if (/Content Security Policy/i.test(blob) && /blocked|refused|violat/i.test(blob)) return "security";
    if (/localStorage|sessionStorage/i.test(blob) && /denied|not allowed|insecure|blocked|access/i.test(blob)) return "security";
    if (/clipboard/i.test(blob) && /denied|not allowed|blocked|permission/i.test(blob)) return "clipboard";
    return "";
  }

  document.addEventListener("securitypolicyviolation", function (event) {
    var directive = event.violatedDirective || "";
    var blocked = event.blockedURI ? String(event.blockedURI) : "inline code";
    var rule = explainDirective(directive, event.sample || "");
    report({
      what: (directive || "Security policy") + " blocked " + blocked,
      rule: rule || "No specific rule was identified. The block may have been caused by antivirus, a proxy, or a DLP tool. Check with IT.",
      detail:
        "violatedDirective=" +
        directive +
        "; effectiveDirective=" +
        (event.effectiveDirective || "") +
        "; disposition=" +
        (event.disposition || "") +
        "; blockedURI=" +
        blocked +
        "; originalPolicy=" +
        (event.originalPolicy || "") +
        "; sample=" +
        (event.sample || ""),
    });
  });

  function onRuntimeError(name, message, error) {
    var kind = policyKind(name, message);
    if (!kind) return;
    if (kind === "syntax") {
      var notice = document.getElementById("initial-notice");
      if (notice) {
        notice.hidden = false;
        var paragraph = notice.querySelector("p");
        if (paragraph) {
          paragraph.textContent =
            "Sphere Desk did not start because this browser cannot parse the program (ES2015 or newer is required). This is not a computer security policy.";
        }
      }
      report({
        what: "Planner script",
        rule: "Unsupported browser. The planner needs ES2015. This is not a security policy.",
        detail: message || name,
      });
      return;
    }
    if (kind === "quota") {
      report({
        what: "Browser storage",
        rule: "Storage is full (quota). This is not a security block. Free site data or use Save.",
        detail: message || name,
      });
      return;
    }
    var rule = "";
    if (/localStorage|sessionStorage/i.test(message || "")) rule = "Storage policy: the browser blocked web storage.";
    else if (kind === "clipboard" || /clipboard/i.test(message || "")) rule = "Clipboard policy: the browser blocked clipboard access.";
    else if (/download|createObjectURL/i.test(message || "")) rule = "Download policy: the browser blocked saving a file.";
    else if (/fetch|XMLHttpRequest|WebSocket|NetworkError/i.test(message || "") && /blocked|failed|refused/i.test(message || "")) {
      rule = "Connection policy: network communication was blocked (fetch, API, or WebSocket).";
    }
    report({
      what: message || name || "Script error",
      rule: rule,
      detail: textOf(error) || message || name,
    });
  }

  window.addEventListener(
    "error",
    function (event) {
      var error = event.error;
      var name = error && error.name ? error.name : "";
      var message = event.message || (error && error.message) || "";
      if (!name && /SyntaxError/i.test(message)) name = "SyntaxError";
      onRuntimeError(name, message, error);
    },
    true,
  );

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    var name = reason && reason.name ? reason.name : "";
    var message = reason && reason.message ? reason.message : String(reason || "");
    onRuntimeError(name, message, reason);
  });

  function probeStorage(kind) {
    var label = kind === "local" ? "localStorage" : "sessionStorage";
    try {
      var store = kind === "local" ? window.localStorage : window.sessionStorage;
      var key = "__sphere_probe__";
      store.setItem(key, "1");
      store.removeItem(key);
      return { name: label, status: "available", errorName: "" };
    } catch (error) {
      var errorName = error && error.name ? error.name : "Error";
      if (errorName === "QuotaExceededError") return { name: label, status: "full", errorName: errorName };
      return { name: label, status: "blocked", errorName: errorName };
    }
  }

  tests.push(probeStorage("local"));
  tests.push(probeStorage("session"));

  var secure = false;
  try {
    secure = window.isSecureContext === true;
  } catch (ignoreSecure) {
    secure = false;
  }
  tests.push({ name: "secure context", status: secure ? "available" : "not a secure context", errorName: secure ? "" : location.protocol });

  try {
    var clip = navigator.clipboard;
    if (!secure) {
      tests.push({
        name: "navigator.clipboard",
        status: "unavailable",
        errorName: "Clipboard API requires a secure context (HTTPS or file:// in some browsers)",
      });
    } else if (clip && typeof clip.writeText === "function") {
      tests.push({ name: "navigator.clipboard", status: "present", errorName: "write is checked only when you press Copy report" });
    } else {
      tests.push({ name: "navigator.clipboard", status: "unavailable", errorName: "writeText missing" });
    }
  } catch (error) {
    tests.push({ name: "navigator.clipboard", status: "blocked", errorName: error && error.name ? error.name : "Error" });
  }

  try {
    var blob = new Blob(["sphere"], { type: "text/plain" });
    tests.push({ name: "Blob", status: blob && blob.size === 6 ? "available" : "blocked", errorName: blob && blob.size === 6 ? "" : "Unexpected size" });
  } catch (error) {
    tests.push({ name: "Blob", status: "blocked", errorName: error && error.name ? error.name : "Error" });
  }

  try {
    var canUrl = typeof URL !== "undefined" && typeof URL.createObjectURL === "function" && typeof URL.revokeObjectURL === "function";
    tests.push({ name: "URL.createObjectURL", status: canUrl ? "available" : "blocked", errorName: canUrl ? "" : "Missing" });
  } catch (error) {
    tests.push({ name: "URL.createObjectURL", status: "blocked", errorName: error && error.name ? error.name : "Error" });
  }

  try {
    var anchor = document.createElement("a");
    var downloadAttr = "download" in anchor;
    tests.push({ name: "a[download]", status: downloadAttr ? "available" : "unavailable", errorName: downloadAttr ? "" : "No download attribute" });
  } catch (error) {
    tests.push({ name: "a[download]", status: "blocked", errorName: error && error.name ? error.name : "Error" });
  }

  try {
    var readerOk = typeof FileReader === "function";
    tests.push({ name: "FileReader", status: readerOk ? "available" : "unavailable", errorName: readerOk ? "" : "Missing" });
  } catch (error) {
    tests.push({ name: "FileReader", status: "blocked", errorName: error && error.name ? error.name : "Error" });
  }

  var es2015 =
    typeof Promise === "function" &&
    typeof Map === "function" &&
    typeof Symbol === "function" &&
    typeof Object.assign === "function" &&
    typeof Array.prototype.find === "function";
  tests.push({ name: "ES2015 runtime", status: es2015 ? "available" : "unsupported", errorName: es2015 ? "" : navigator.userAgent });

  function contextLines() {
    var w = 0;
    var h = 0;
    var ratio = 1;
    try {
      w = window.innerWidth || 0;
      h = window.innerHeight || 0;
      ratio = window.devicePixelRatio || 1;
    } catch (ignoreSize) {
      /* ignore */
    }
    return [
      "version: " + APP_VERSION,
      "protocol: " + (location && location.protocol ? location.protocol : "unknown"),
      "secureContext: " + (secure ? "yes" : "no"),
      "userAgent: " + (navigator && navigator.userAgent ? navigator.userAgent : "unknown"),
      "viewport: " + w + "x" + h + " @ " + ratio + "x",
    ];
  }

  function reportText() {
    var lines = ["Sphere Desk diagnostics"].concat(contextLines());
    tests.forEach(function (item) {
      lines.push(item.name + ": " + item.status + (item.errorName ? " (" + item.errorName + ")" : ""));
    });
    if (!events.length) lines.push("No security events recorded.");
    events.forEach(function (item) {
      lines.push("Blocked: " + item.what);
      lines.push("Rule: " + (item.rule || "No specific rule was identified. The block may have been caused by antivirus, a proxy, or a DLP tool. Check with IT."));
      if (item.detail) lines.push("Detail: " + item.detail);
    });
    lines.push("Write down this message and send it to the IT team.");
    return lines.join("\n");
  }

  function logReport(body) {
    try {
      if (events.length === 0) console.info(body);
      else console.error(body);
    } catch (ignoreLog) {
      /* ignore */
    }
  }

  try {
    Object.freeze(tests);
  } catch (ignoreTests) {
    /* ignore */
  }
  var api = { tests: tests, report: report, text: reportText, version: APP_VERSION };
  try {
    Object.freeze(api);
  } catch (ignoreFreeze) {
    /* ignore */
  }
  try {
    Object.defineProperty(window, "__sphereSecurity", { value: api, writable: false, configurable: false });
  } catch (ignoreDefine) {
    window.__sphereSecurity = api;
  }

  if (!es2015) {
    var old = document.querySelector("#initial-notice p");
    if (old) {
      old.textContent =
        "Sphere Desk did not start because this browser is too old (ES2015 is required). This is not a computer security policy.";
    }
    report({
      what: "JavaScript language support",
      rule: "Unsupported browser. The planner needs ES2015. This is not a security policy.",
      detail: navigator.userAgent,
    });
  }

  tests.forEach(function (item) {
    if (item.status !== "blocked" && item.status !== "full") return;
    if (item.name !== "localStorage" && item.name !== "sessionStorage") return;
    if (item.status === "full") {
      report({
        what: item.name,
        rule: "Storage is full (quota). This is not a security block. Free site data or use Save.",
        detail: item.errorName,
      });
      return;
    }
    report({
      what: item.name,
      rule: "Storage policy: the browser blocked web storage.",
      detail: item.errorName,
    });
  });

  function setExpanded(open) {
    var button = document.getElementById("diagnostics-open");
    if (button) button.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function closePanel() {
    var panel = document.getElementById("diagnostics-panel");
    if (panel) panel.hidden = true;
    setExpanded(false);
    var opener = document.getElementById("diagnostics-open");
    if (opener && typeof opener.focus === "function") opener.focus();
  }

  var openButton = document.getElementById("diagnostics-open");
  var panelNode = document.getElementById("diagnostics-panel");
  if (openButton && panelNode) {
    openButton.addEventListener("click", function () {
      panelNode.hidden = !panelNode.hidden;
      setExpanded(!panelNode.hidden);
      if (!panelNode.hidden) {
        fillDiagnostics();
        logReport(reportText());
      }
    });
  }

  var closeButton = document.getElementById("diagnostics-close");
  if (closeButton) closeButton.addEventListener("click", closePanel);

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    var panel = document.getElementById("diagnostics-panel");
    if (!panel || panel.hidden) return;
    event.preventDefault();
    closePanel();
  });

  var copyButton = document.getElementById("diagnostics-copy");
  if (copyButton) {
    copyButton.addEventListener("click", function () {
      var reportBody = reportText();
      logReport(reportBody);
      var area = document.getElementById("diagnostics-report");
      function showBox() {
        if (!area) return;
        area.hidden = false;
        area.value = reportBody;
        if (typeof area.focus === "function") area.focus();
        if (typeof area.select === "function") area.select();
      }
      function markCopied() {
        copyButton.textContent = "Copied";
        window.setTimeout(function () {
          copyButton.textContent = "Copy report";
        }, 1600);
        if (area) area.hidden = true;
      }
      try {
        var clipboard = secure ? navigator.clipboard : null;
        if (clipboard && typeof clipboard.writeText === "function") {
          clipboard.writeText(reportBody).then(markCopied, function () {
            if (!legacyCopy(reportBody)) showBox();
            else markCopied();
          });
          return;
        }
      } catch (ignoreClip) {
        /* fall through */
      }
      if (legacyCopy(reportBody)) markCopied();
      else showBox();
    });
  }

  function legacyCopy(text) {
    try {
      var area = document.getElementById("diagnostics-report");
      if (!area) return false;
      area.hidden = false;
      area.value = text;
      area.focus();
      area.select();
      var ok = document.execCommand("copy");
      if (ok) area.hidden = true;
      return ok;
    } catch (ignoreExec) {
      return false;
    }
  }
})();
