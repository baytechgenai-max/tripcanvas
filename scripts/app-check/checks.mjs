// The protocol half of `npm run check:app`: everything a host sees of an MCP App before anything
// is drawn. Takes a connected MCP `Client`, so tests can hand it an in-memory server and the CLI
// a stdio or HTTP one. Each finding: { id, level: 'pass'|'warn'|'fail'|'skip', title, detail, fix }.
import { gzipSync } from 'node:zlib';
import {
  MCP_APP_MIME,
  declaredDomains,
  displayModeProblems,
  entrypointProblems,
  isDeclared,
  isModelVisible,
  legacyUriProblem,
  limitGaps,
  overLimitArgs,
  sampleArgs,
  textOf,
  uiUriOf,
  viewReferences,
} from './rules.mjs';

/** Views over this size (bytes, uncompressed) are flagged: every chat turn that shows one loads it. */
export const VIEW_SIZE_WARN = 1_500_000;
/** A refusal should come back fast and small: it should not echo a flood back to the model. */
export const REFUSAL_MAX_MS = 1000;
export const REFUSAL_MAX_BYTES = 4096;

const FIX = {
  ui: 'Point the tool at its view: `_meta: { ui: { resourceUri: "ui://<app>/view.html" } }` (registerAppTool from @modelcontextprotocol/ext-apps/server does this).',
  mime: `Serve the view with mimeType "${MCP_APP_MIME}" (RESOURCE_MIME_TYPE from @modelcontextprotocol/ext-apps/server).`,
  listed: 'Register the view with registerAppResource so it appears in resources/list; some hosts prefetch views from the list.',
  relative: 'A ui:// resource has no origin, so relative script/style/image paths load nothing. Build the view into one self-contained HTML file (vite-plugin-singlefile, or inline at build time).',
  csp: 'The host\'s Content-Security-Policy blocks outside origins unless the resource declares them: add `_meta: { ui: { csp: { resourceDomains: [...], connectDomains: [...] } } }` to the resource contents, or inline the asset.',
  size: 'Inline less: drop unused dependencies, tree-shake, compress data. A minimal view is about 230 kB, almost all of it the ext-apps protocol code.',
  annotations: 'Declare `annotations: { readOnlyHint: true }` (Python SDK: `annotations=ToolAnnotations(readOnlyHint=True)`), or destructiveHint / openWorldHint, so hosts can decide whether to ask the user before a call.',
  description: 'Give every tool a description: it is what the model reads to decide when to call it.',
  limits: 'Bound every string and list in the input schema (zod: .max(n); Pydantic: Field(max_length=n), for lists too). Hosts and models see the limits, and oversized input is refused at validation instead of reaching your code.',
  text: 'Return a readable summary in `content` as well as `structuredContent`: hosts without MCP Apps show only the text, and it is what the model reasons over.',
  structured: 'Return the data the view draws in `structuredContent`, so the view does not parse text meant for the model.',
  entrypoints: 'Declare `_meta.ui.entrypoints` as a list of `{ type: "global" }` or `{ type: "thread" }` on a tool with a UI, and make the tool answer `{}`: that is how a host opens it from its own UI (ext-apps 2.2.0).',
  legacyUri: 'Move the view to `_meta: { ui: { resourceUri: "ui://<app>/view.html" } }`: `_meta["ui/resourceUri"]` is deprecated in ext-apps 2.2.0 and due to be removed, and a host that reads only the new key shows no view. registerAppTool from @modelcontextprotocol/ext-apps/server writes both keys, which is fine.',
  displayModes: 'List the modes the view supports in the resource\'s `_meta.ui.availableDisplayModes` ("inline", "fullscreen", "pip"), and put `preferredDisplayMode` among them (ext-apps 2.2.0).',
  oversized: 'Add a limit (.max(n)) to the field so validation refuses it, and keep the error short; never echo the input back.',
  coverage: {
    destructive: 'give real arguments in --calls (with the server pointed at throwaway data), or pass --allow-destructive to have the check call with generated arguments',
  },
  call: 'Pass real arguments with --call <tool>=\'{"...":...}\' (or --calls file.json), or give the field an example in its input schema (zod: .meta({ examples: [...] }), or "for example ..." in its description): the check and the model both read it.',
};

function finding(id, level, title, detail = '', fix = '') {
  return { id, level, title, detail, fix: level === 'pass' || level === 'skip' ? '' : fix };
}

/** One finding for a list of problems: the worst level, every problem in the detail. */
function worst(id, problems, passTitle, fix, subject) {
  if (!problems.length) return finding(id, 'pass', passTitle);
  const level = problems.some((p) => p.level === 'fail') ? 'fail' : 'warn';
  const head = problems.find((p) => p.level === level).text;
  const title = subject ? `${subject}: ${head}` : head;
  return finding(id, level, title.length > 140 ? `${title.slice(0, 137)}...` : title, problems.map((p) => p.text).join('; '), fix);
}

/** Only the explicit hint counts; a name like delete_all is not guessed at. */
/** Why a tool was not called, as `coverage.notCalled[].reason` says it. */
export const NOT_CALLED = {
  destructive: 'it declares destructiveHint: true',
  'app-only': 'only the view calls it (visibility: ["app"])',
  'no-view': 'it has no view; the check calls only UI tools',
};

/**
 * Entries of `calls` that name no listed tool, and entries for tools the check does not call.
 * `sources` maps a tool name to where its arguments came from (`--call`, a file name).
 */
function callsProblems(calls, tools, sources = {}) {
  const findings = [];
  const names = tools.map((t) => t.name);
  const byName = new Map(tools.map((t) => [t.name, t]));
  const listing = names.length ? `the server's tools are: ${names.slice(0, 25).join(', ')}${names.length > 25 ? `, and ${names.length - 25} more` : ''}` : 'the server lists no tools';
  for (const name of Object.keys(calls)) {
    const from = sources[name] ?? '--calls';
    const tool = byName.get(name);
    if (!tool) {
      // Same name but for case, '-' or '_': most likely a rename.
      const key = (s) => s.toLowerCase().replace(/[-_]/g, '');
      const near = names.find((n) => key(n) === key(name));
      findings.push(finding('calls-unknown-tool', 'warn', `${from} gives arguments for ${name}, a tool the server does not list`,
        'its arguments are not used, so no tool is tested with them',
        `No tool named ${name}; ${listing}: ${near ? `rename the entry to ${near}` : 'rename the entry to the tool\'s current name'} or remove it.`));
    } else if ((!uiUriOf(tool) || !isModelVisible(tool)) && !entrypointProblems(tool)) {
      findings.push(finding('calls-unused', 'skip', `${from} gives arguments for ${name}, which the check does not call: ${NOT_CALLED[uiUriOf(tool) ? 'app-only' : 'no-view']}`));
    }
  }
  return findings;
}

/** Only the explicit hint counts; a name like delete_all is not guessed at. */
export function isDestructive(tool) {
  return tool.annotations?.destructiveHint === true;
}

function bytes(value) {
  return Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value ?? null));
}

/**
 * Run the protocol checks. `calls` maps a tool name to the arguments to call it with; tools not in
 * it are called with arguments generated from their schema (scripts/app-check/args.mjs), first the
 * required fields, then, if the tool refuses those, every field. `now` fixes the clock for dates.
 * A tool that declares `destructiveHint: true` is not called (nor probed with oversized input)
 * unless `calls` names it or `allowDestructive` is set: the check must not change or delete the
 * developer's data with made-up arguments. Returns { findings, tools, views, results, coverage }
 * so the render step can reuse what was fetched. `coverage` is { tools, called, notCalled:
 * [{ tool, reason, view }] } (reasons in NOT_CALLED); a UI tool the model can call that was not
 * called is a `coverage` warning, since its result and its view went untested. `callSources`
 * names where each `calls` entry came from, for the warning on an entry that names no tool.
 */
export async function protocolChecks(client, { calls = {}, callSources = {}, allowDestructive = false, timeoutMs = 15_000, now = new Date() } = {}) {
  const findings = [];
  const notCalled = [];
  /** Tools called only by the entrypoints step (with {}), e.g. an app-only tool a host can open. */
  const calledWithEmpty = new Set();
  /** Not called at all: destructive, not named in `calls`, and no --allow-destructive. */
  const spared = (tool) => isDestructive(tool) && !allowDestructive && !Object.hasOwn(calls, tool.name);
  const { tools } = await client.listTools();
  const uiTools = tools.filter((t) => uiUriOf(t));
  const modelUiTools = uiTools.filter(isModelVisible);
  const coverageOf = () => {
    const skipped = new Set(notCalled.map((n) => n.tool));
    for (const t of tools) {
      if (modelUiTools.includes(t) || skipped.has(t.name) || calledWithEmpty.has(t.name)) continue;
      notCalled.push({ tool: t.name, reason: uiUriOf(t) ? 'app-only' : 'no-view', view: !!uiUriOf(t) });
    }
    return { tools: tools.length, called: tools.length - notCalled.length, notCalled };
  };
  const unknownCalls = callsProblems(calls, tools, callSources);

  if (!uiTools.length) {
    findings.push(finding('ui-tool', 'fail', 'No tool declares a UI', `${tools.length} tool(s), none with _meta.ui.resourceUri`, FIX.ui));
    findings.push(...unknownCalls);
    return { findings, tools, views: new Map(), results: new Map(), coverage: coverageOf() };
  }
  findings.push(finding('ui-tool', 'pass', `${uiTools.length} of ${tools.length} tool(s) declare a UI`, uiTools.map((t) => `${t.name} -> ${uiUriOf(t)}`).join(', ')));
  // The deprecated flat key: a line only when a tool relies on it (or it disagrees with the new key).
  const legacy = tools.map(legacyUriProblem).filter(Boolean);
  if (legacy.length) {
    const head = legacy.length === 1 ? legacy[0].text : `${legacy.length} tools use the deprecated _meta["ui/resourceUri"] without a matching _meta.ui.resourceUri`;
    findings.push(finding('ui-legacy-key', 'warn', head.length > 140 ? `${head.slice(0, 137)}...` : head, legacy.map((p) => p.text).join('; '), FIX.legacyUri));
  }

  // The views: readable, the right MIME type, listed, self-contained, a sane size.
  let listed = new Set();
  const listedMeta = new Map();
  try {
    const { resources } = await client.listResources();
    listed = new Set(resources.map((r) => r.uri));
    for (const r of resources) listedMeta.set(r.uri, r._meta);
  } catch {
    // A server without resources/list: reported below as "not listed".
  }
  const views = new Map();
  for (const uri of new Set(uiTools.map(uiUriOf))) {
    let content;
    try {
      const { contents } = await client.readResource({ uri });
      content = contents.find((c) => c.uri === uri) ?? contents[0];
    } catch (e) {
      findings.push(finding('view-read', 'fail', `${uri} cannot be read`, String(e?.message ?? e).slice(0, 200), FIX.ui));
      continue;
    }
    const html = typeof content?.text === 'string' ? content.text : content?.blob ? Buffer.from(content.blob, 'base64').toString('utf8') : '';
    // Hosts read _meta.ui from the resources/read content item, the resources/list entry as fallback.
    const uiMeta = content?._meta?.ui ?? listedMeta.get(uri)?.ui;
    views.set(uri, { html, content, uiMeta });
    findings.push(
      content?.mimeType === MCP_APP_MIME
        ? finding('view-mime', 'pass', `${uri} is served as ${MCP_APP_MIME}`)
        : finding('view-mime', 'fail', `${uri} has mimeType ${JSON.stringify(content?.mimeType)}`, `hosts render only ${MCP_APP_MIME}`, FIX.mime),
    );
    findings.push(
      listed.has(uri)
        ? finding('view-listed', 'pass', `${uri} is in resources/list`)
        : finding('view-listed', 'warn', `${uri} is not in resources/list`, 'reading it works, listing it does not', FIX.listed),
    );
    const refs = viewReferences(html);
    const domains = declaredDomains(content);
    const undeclared = refs.absolute.filter((u) => !isDeclared(u, domains));
    if (refs.relative.length) {
      findings.push(finding('view-self-contained', 'fail', `${uri} loads ${refs.relative.length} relative path(s)`, refs.relative.slice(0, 5).join(', '), FIX.relative));
    } else if (undeclared.length) {
      findings.push(finding('view-self-contained', 'fail', `${uri} loads ${undeclared.length} outside URL(s) its CSP does not declare`, undeclared.slice(0, 5).join(', '), FIX.csp));
    } else if (refs.absolute.length) {
      findings.push(finding('view-self-contained', 'pass', `${uri} loads ${refs.absolute.length} outside URL(s), all declared in _meta.ui.csp`, refs.absolute.slice(0, 5).join(', ')));
    } else {
      findings.push(finding('view-self-contained', 'pass', `${uri} is one self-contained file (no outside references in its markup)`));
    }
    const size = bytes(html);
    const gz = gzipSync(html).length;
    const sizeText = `${(size / 1000).toFixed(1)} kB (${(gz / 1000).toFixed(1)} kB gzip)`;
    const modes = displayModeProblems(uiMeta);
    if (modes) findings.push(worst('display-modes', modes.problems, `${uri} declares display modes ${modes.modes.join(', ') || '(none)'}${modes.preferred ? `, preferring ${modes.preferred}` : ''}`, FIX.displayModes, uri));
    findings.push(
      size > VIEW_SIZE_WARN
        ? finding('view-size', 'warn', `${uri} is ${sizeText}`, `over ${VIEW_SIZE_WARN / 1e6} MB`, FIX.size)
        : finding('view-size', 'pass', `${uri} is ${sizeText}`),
    );
  }

  // The tools: descriptions, annotations and input limits, for every tool the model can call.
  const modelTools = tools.filter(isModelVisible);
  const noDesc = modelTools.filter((t) => !t.description?.trim());
  findings.push(
    noDesc.length
      ? finding('tool-description', 'warn', `${noDesc.length} tool(s) have no description`, noDesc.map((t) => t.name).join(', '), FIX.description)
      : finding('tool-description', 'pass', 'Every tool has a description'),
  );
  const noHints = modelTools.filter((t) => t.annotations?.readOnlyHint === undefined && t.annotations?.destructiveHint === undefined);
  findings.push(
    noHints.length
      ? finding('tool-annotations', 'warn', `${noHints.length} of ${modelTools.length} tool(s) say neither readOnlyHint nor destructiveHint`, noHints.map((t) => t.name).join(', '), FIX.annotations)
      : finding('tool-annotations', 'pass', 'Every tool declares readOnlyHint or destructiveHint'),
  );
  const gaps = modelTools.flatMap((t) => limitGaps(t.inputSchema).map((g) => `${t.name}.${g}`));
  findings.push(
    gaps.length
      ? finding('input-limits', 'warn', `${gaps.length} input field(s) have no size limit`, gaps.slice(0, 8).join('; ') + (gaps.length > 8 ? '; ...' : ''), FIX.limits)
      : finding('input-limits', 'pass', 'Every string and list in every input schema has a size limit'),
  );

  // Call each UI tool the model can call: text for the model and the host, data for the view.
  const results = new Map();
  for (const tool of modelUiTools) {
    if (spared(tool)) {
      notCalled.push({ tool: tool.name, reason: 'destructive', view: true });
      findings.push(finding('tool-call', 'skip', `${tool.name} not called: it declares destructiveHint: true`,
        `pass --call ${tool.name}=<json> (or --calls) to test it with arguments you choose, or --allow-destructive to let the check call it with generated ones`));
      continue;
    }
    const given = calls[tool.name];
    let args = given ?? sampleArgs(tool.inputSchema, { now });
    let how = given ? 'given arguments' : `generated arguments ${JSON.stringify(args).slice(0, 120)}`;
    let result;
    let t0 = performance.now();
    try {
      result = await client.callTool({ name: tool.name, arguments: args }, { timeout: timeoutMs });
      // Refused with the required fields only: some tools need one of several optional fields
      // ("give an id or a name"). Try once more with every field filled, unless the tool says it
      // is destructive.
      if (result.isError && !given && tool.annotations?.destructiveHint !== true) {
        const full = sampleArgs(tool.inputSchema, { mode: 'full', now });
        if (JSON.stringify(full) !== JSON.stringify(args)) {
          const t1 = performance.now();
          const second = await client.callTool({ name: tool.name, arguments: full }, { timeout: timeoutMs });
          if (!second.isError) {
            [args, result, t0] = [full, second, t1];
            how = `generated arguments with every optional field ${JSON.stringify(full).slice(0, 120)}`;
          } else how = `generated arguments ${JSON.stringify(args).slice(0, 120)}, and with every optional field filled`;
        }
      }
    } catch (e) {
      findings.push(finding('tool-call', 'fail', `${tool.name} threw a protocol error`, `${how}: ${String(e?.message ?? e).slice(0, 200)}`, FIX.call));
      continue;
    }
    const ms = performance.now() - t0;
    results.set(tool.name, { args, result, ms });
    if (result.isError) {
      findings.push(finding('tool-call', 'warn', `${tool.name} returned an error with ${how}`, textOf(result).slice(0, 200), FIX.call));
      continue;
    }
    findings.push(finding('tool-call', 'pass', `${tool.name} answered in ${ms.toFixed(0)} ms (${(bytes(result) / 1000).toFixed(1)} kB)`, how));
    findings.push(
      textOf(result)
        ? finding('text-fallback', 'pass', `${tool.name} returns text for the model and for hosts without MCP Apps`, textOf(result).split('\n')[0].slice(0, 100))
        : finding('text-fallback', 'fail', `${tool.name} returns no text content`, 'a host without MCP Apps shows nothing, and the model sees nothing', FIX.text),
    );
    findings.push(
      result.structuredContent && typeof result.structuredContent === 'object'
        ? finding('structured-content', 'pass', `${tool.name} returns structuredContent for the view`)
        : finding('structured-content', 'warn', `${tool.name} returns no structuredContent`, 'the view has to parse text written for the model', FIX.structured),
    );
  }

  // Entrypoints (ext-apps 2.2.0): the user opens the view from the host's own UI, and the host
  // calls the tool with {}. Checked only on tools that declare them.
  for (const tool of tools) {
    const ep = entrypointProblems(tool);
    if (!ep) continue;
    const problems = [...ep.problems];
    const types = ep.entries.map((e) => e.type).join(', ');
    if (spared(tool) && !problems.length) {
      findings.push(finding('entrypoints', 'skip', `${tool.name} declares entrypoints (${types}); not called with {}: it declares destructiveHint: true`,
        'pass --call or --allow-destructive to test that it answers {}'));
      continue;
    }
    if (ep.entries.length && uiUriOf(tool) && !spared(tool) && !problems.some((p) => p.level === 'fail')) {
      const earlier = results.get(tool.name);
      let r = earlier && JSON.stringify(earlier.args) === '{}' ? earlier.result : undefined;
      try {
        calledWithEmpty.add(tool.name);
        r ??= await client.callTool({ name: tool.name, arguments: {} }, { timeout: timeoutMs });
        if (r.isError) problems.push({ level: 'fail', text: `called with {} as a host opens it, it returned an error: ${textOf(r).slice(0, 160)}` });
      } catch (e) {
        problems.push({ level: 'fail', text: `called with {} as a host opens it, it threw: ${String(e?.message ?? e).slice(0, 160)}` });
      }
    }
    findings.push(worst('entrypoints', problems, `${tool.name} can be opened from the host's UI (${types}) and answers {}`, FIX.entrypoints, tool.name));
  }

  // One field over its limit is refused, quickly, without echoing the flood back.
  // Never on a destructive tool (unless --allow-destructive): an unenforced limit would run it.
  const probe = modelUiTools.filter((t) => allowDestructive || !isDestructive(t)).map((t) => ({ tool: t, over: overLimitArgs(t.inputSchema, results.get(t.name)?.args ?? calls[t.name] ?? sampleArgs(t.inputSchema, { now })) })).find((p) => p.over);
  if (!probe) {
    const destructive = !allowDestructive && modelUiTools.some(isDestructive);
    findings.push(finding('oversized-input', 'skip', `Oversized input not probed: no top-level string in a${destructive ? ' non-destructive' : ''} UI tool has a maxLength`));
  } else {
    const { tool, over } = probe;
    const t0 = performance.now();
    let refused;
    let size = 0;
    try {
      const r = await client.callTool({ name: tool.name, arguments: over.args }, { timeout: timeoutMs });
      refused = r.isError === true;
      size = bytes(r);
    } catch (e) {
      refused = true; // a JSON-RPC error is a refusal too
      size = bytes(String(e?.message ?? e));
    }
    const ms = performance.now() - t0;
    const what = `${tool.name}.${over.field} at ${over.limit + 1} characters (limit ${over.limit})`;
    if (!refused) findings.push(finding('oversized-input', 'fail', `${what} was accepted`, 'the published limit is not enforced', FIX.oversized));
    else if (ms > REFUSAL_MAX_MS || size > REFUSAL_MAX_BYTES) {
      findings.push(finding('oversized-input', 'warn', `${what} refused, but slowly or at length`, `${ms.toFixed(0)} ms, ${size} bytes back`, FIX.oversized));
    } else findings.push(finding('oversized-input', 'pass', `${what} refused in ${ms.toFixed(0)} ms, ${size} bytes back`));
  }

  // Coverage: a UI tool the model can call and the check did not is untested, result and view.
  const coverage = coverageOf();
  const untested = coverage.notCalled.filter((n) => n.reason === 'destructive');
  if (untested.length) {
    const reasons = [...new Set(untested.map((n) => n.reason))];
    const names = (r) => untested.filter((n) => n.reason === r).map((n) => n.tool);
    const fix = `For ${reasons.map((r) => `${names(r).join(', ')}: ${FIX.coverage[r]}`).join('; for ')}.`;
    findings.push(finding('coverage', 'warn', `${untested.length} of ${modelUiTools.length} UI tool(s) never called: their results and views went untested`,
      untested.map((n) => `${n.tool} (${NOT_CALLED[n.reason]})`).join(', '), fix));
  }
  findings.push(...unknownCalls);
  return { findings, tools, views, results, coverage };
}
