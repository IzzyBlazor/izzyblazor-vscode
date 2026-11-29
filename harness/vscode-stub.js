// A stand-in for the `vscode` module: real files, scripted answers to messages, a record of what was shown.
// Load it before the compiled extension: require('./vscode-stub').install({ answers, root }).
const fs = require('fs');
const path = require('path');
const Module = require('module');

const shown = [];
let answers = [];
const config = {};

class Uri {
  constructor(fsPath, scheme = 'file') { this.fsPath = fsPath; this.scheme = scheme; this.path = fsPath.split(path.sep).join('/'); }
  static file(p) { return new Uri(path.resolve(p)); }
  static joinPath(u, ...parts) { return new Uri(path.join(u.fsPath, ...parts)); }
  static from({ scheme, path: p }) { return new Uri(p, scheme); }
  static parse(s) { return new Uri(s, 'https'); }
  toString() { return `${this.scheme}://${this.path}`; }
}

const disposable = { dispose() {} };
const event = () => disposable;

/** The next scripted answer for a message: a string, or a function of (message, buttons). */
function answer(kind, message, items) {
  const buttons = items.filter((i) => typeof i === 'string');
  shown.push({ kind, message, buttons, detail: items.find((i) => i && typeof i === 'object' && i.detail)?.detail });
  const a = answers.shift();
  const r = typeof a === 'function' ? a(message, buttons) : a;
  return Promise.resolve(r === undefined ? undefined : r);
}

const vscode = {
  Uri,
  EventEmitter: class { constructor() { this.event = event; } fire() {} dispose() {} },
  Disposable: class { constructor(f) { this.dispose = f; } static from() { return disposable; } },
  CancellationTokenSource: class { constructor() { this.token = { isCancellationRequested: false, onCancellationRequested: event }; } cancel() {} dispose() {} },
  ProgressLocation: { Notification: 15, Window: 10 },
  ViewColumn: { Active: -1, One: 1, Beside: -2 },
  TaskScope: { Global: 1, Workspace: 2 },
  QuickPickItemKind: { Separator: -1 },
  RelativePattern: class { constructor(base, pattern) { this.base = base; this.pattern = pattern; } },
  Range: class { constructor(s, e) { this.start = s; this.end = e; } },
  Position: class { constructor(l, c) { this.line = l; this.character = c; } },
  WorkspaceEdit: class { createFile() {} replace() {} },
  TabInputText: class {},
  TabInputTextDiff: class {},
  Task: class {},
  ShellExecution: class {},
  workspace: {
    workspaceFolders: [],
    textDocuments: [],
    getConfiguration: () => ({ get: (k) => config[k] }),
    registerTextDocumentContentProvider: () => disposable,
    onDidChangeConfiguration: event,
    saveAll: async () => true,
    openTextDocument: async (uri) => {
      const text = fs.readFileSync(uri.fsPath, 'utf8');
      return { uri, getText: () => text, isDirty: false, positionAt: (o) => o, save: async () => true };
    },
    findFiles: async (pattern) => {
      const base = pattern.base?.fsPath; if (!base) { return []; }
      const ext = String(pattern.pattern).replace('*', '');
      return fs.readdirSync(base).filter((f) => f.endsWith(ext)).map((f) => Uri.file(path.join(base, f)));
    },
    fs: {
      readFile: async (u) => fs.readFileSync(u.fsPath),
      writeFile: async (u, b) => { fs.mkdirSync(path.dirname(u.fsPath), { recursive: true }); fs.writeFileSync(u.fsPath, b); },
      // Like VS Code's: an empty folder can be deleted without `recursive`.
      delete: async (u, o) => (fs.statSync(u.fsPath).isDirectory() && !o?.recursive ? fs.rmdirSync(u.fsPath) : fs.rmSync(u.fsPath, { recursive: !!o?.recursive })),
      stat: async (u) => { const s = fs.statSync(u.fsPath); return { type: s.isDirectory() ? 2 : 1 }; },
      readDirectory: async (u) => fs.readdirSync(u.fsPath).map((n) => [n, 1]),
    },
  },
  window: {
    showInformationMessage: (m, ...i) => answer('info', m, i),
    showWarningMessage: (m, ...i) => answer('warning', m, i),
    showErrorMessage: (m, ...i) => answer('error', m, i),
    showTextDocument: async () => ({}),
    withProgress: (_o, f) => f({ report() {} }, new vscode.CancellationTokenSource().token),
    tabGroups: { all: [], onDidChangeTabs: event, close: async () => true },
    createOutputChannel: () => ({ info: (...a) => console.log('[log]', ...a), warn: console.warn, error: console.error, appendLine: console.log, show() {} }),
  },
  commands: { executeCommand: async () => undefined, registerCommand: () => disposable },
  tasks: { executeTask: async () => ({}), onDidEndTask: event },
  env: { openExternal: async () => true },
};

exports.vscode = vscode;
exports.shown = shown;
exports.config = config;
/** Scripted answers, used in order: each message the extension shows takes the next one. */
exports.answer = (...a) => { answers.push(...a); };
/** Forgets unused answers and what was shown, between cases. */
exports.reset = () => { answers = []; shown.length = 0; };
exports.install = () => {
  const load = Module._load;
  Module._load = function (request, ...rest) { return request === 'vscode' ? vscode : load.call(this, request, ...rest); };
};
