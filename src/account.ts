// Account status bar item, sign-in and the tier prompts.
// izzy account / izzy login print sentences only today (Gaps: --json on account and login).
// The parsing here is a stopgap marked TODO(cli); replace it when the JSON lands.
import { spawn } from 'node:child_process';
import * as vscode from 'vscode';
import { CliError, Izzy, ListItem, resolveEnv } from './cli';

export type Plan = 'signedOut' | 'free' | 'preview' | 'pro' | 'ci' | 'unknown';

/** Pro features are open: a Pro plan, the Pro preview (a founding-price reservation, until Pro is on sale) or a CI key. */
export function hasPro(plan: Plan): boolean { return plan === 'pro' || plan === 'preview' || plan === 'ci'; }
/** Signed in on any plan. */
export function isSignedIn(plan: Plan): boolean { return plan === 'free' || plan === 'preview' || plan === 'pro' || plan === 'ci'; }

/** What the Pro preview badge's tooltip says, everywhere it shows. */
export const PREVIEW_TIP = 'Pro features are free while Pro is in preview. They need a Pro plan once it is on sale.';

export interface AccountState {
  plan: Plan;
  email?: string;
  offline?: boolean;
}

const PRICING = 'https://izzyblazor.com/pricing';
const ACCOUNT_PAGE = 'https://account.izzyblazor.com';

export class Account implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem('izzy.account', vscode.StatusBarAlignment.Left, 50);
  state: AccountState = { plan: 'unknown' };
  /** This izzy's `account` has no --json (checked once per session). */
  private noJson = false;
  private readonly changed = new vscode.EventEmitter<AccountState>();
  readonly onDidChange = this.changed.event;

  constructor(private readonly izzy: Izzy) {
    this.item.name = 'IzzyBlazor account';
    this.item.command = 'izzy.accountMenu';
  }

  async refresh() {
    const before = this.state.plan;
    this.state = await this.read();
    if (this.state.plan !== before) {
      const names: Record<Plan, string> = { signedOut: 'signed out', free: 'Free', preview: 'Pro preview', pro: 'Pro', ci: 'build key (IZZY_KEY)', unknown: 'unknown' };
      this.izzy.log.info(`Account: ${names[this.state.plan]}${this.state.email ? `, ${this.state.email}` : ''}`);
    }
    const labels: Record<Plan, string> = {
      signedOut: 'Signed out', free: 'Free', preview: 'Pro preview', pro: 'Pro', ci: 'Build key', unknown: '',
    };
    // The monogram (contributes.icons, an icon font) and the plan: "ib Free", "ib Pro".
    this.item.text = `$(izzy-logo) ${labels[this.state.plan] || 'IzzyBlazor'}`;
    this.item.tooltip = this.state.plan === 'preview' ? `Pro preview. ${PREVIEW_TIP}` : this.state.email ? `Signed in as ${this.state.email}` : 'IzzyBlazor account';
    this.item.show();
    await vscode.commands.executeCommand('setContext', 'izzy.signedIn', isSignedIn(this.state.plan));
    await vscode.commands.executeCommand('setContext', 'izzy.hasPro', hasPro(this.state.plan));
    this.changed.fire(this.state);
  }

  private async read(): Promise<AccountState> {
    if (process.env.IZZY_KEY) { return { plan: 'ci' }; }
    try {
      // TODO(cli): `izzy account --json` → { plan, email, renewsAt, offline }. Asked quietly, once per session
      // until a release has it, so an older izzy's "Unknown option" doesn't read like a fault in the log.
      if (!this.noJson) {
        const json = await this.izzy.run(['account', '--json'], { probe: true }).catch(() => undefined);
        if (json?.trim().startsWith('{')) {
          // alpha.28: { "signedIn": true, "plan": "free" | "preview" | "pro" | null, "email"?: ... }
          const a = JSON.parse(json.trim()) as { signedIn?: boolean; plan?: string | null; email?: string };
          if (!a.signedIn || !a.plan) { return { plan: 'signedOut' }; }
          const plan: Plan = a.plan === 'pro' ? 'pro' : a.plan === 'preview' ? 'preview' : 'free';
          return { plan, email: a.email };
        }
        this.noJson = true;
        this.izzy.log.info('izzy account has no --json yet; reading its text instead.');
      }
      const text = await this.izzy.run(['account']);
      if (/signed out|not signed in/i.test(text)) { return { plan: 'signedOut' }; }
      const email = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0];
      // Text from an izzy before alpha.28: only a plan line naming Pro counts, not a mention of Pro elsewhere.
      const planLine = text.split('\n').find((l) => /\bplan\b/i.test(l)) ?? '';
      return { plan: /\bpreview\b/i.test(planLine) ? 'preview' : /\bpro\b/i.test(planLine) ? 'pro' : 'free', email };
    } catch (e) {
      if (e instanceof CliError && e.needsAccount) { return { plan: 'signedOut' }; }
      return { plan: 'unknown' };
    }
  }

  /**
   * Device-flow sign-in. `izzy login --no-browser` prints "Your code: WDJB-MJHT" and "Open <address>",
   * then waits for the browser. We show the code and an "Open in Browser" button, then wait with a
   * cancellable progress notification. TODO(cli): switch to `login --json` when it exists.
   */
  async signIn(): Promise<boolean> {
    const inv = this.izzy.invocation();
    const child = spawn(inv.command, [...inv.prefix, 'login', '--no-browser'], { cwd: this.izzy.defaultCwd(), env: await resolveEnv() });
    let code: string | undefined, address: string | undefined, prompted = false;
    const done = new Promise<number>((resolve) => {
      child.on('close', (c) => resolve(c ?? -1));
      child.on('error', () => resolve(-1));
    });

    return vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Signing in to IzzyBlazor', cancellable: true },
      async (progress, token) => {
        token.onCancellationRequested(() => child.kill());
        child.stdout.on('data', (chunk: Buffer) => {
          const text = String(chunk);
          code ??= text.match(/Your code:\s*(\S+)/)?.[1];
          address ??= text.match(/Open\s+(https?:\/\/\S+)/)?.[1];
          if (code && address && !prompted) {
            prompted = true;
            progress.report({ message: `Check that the browser shows ${code}, then approve.` });
            void vscode.window
              .showInformationMessage(`Your sign-in code is ${code}.`, { detail: 'Compare it with the code in the browser.' }, 'Open in Browser', 'Copy Code')
              .then((choice) => {
                if (choice === 'Open in Browser') { void vscode.env.openExternal(vscode.Uri.parse(address!)); }
                if (choice === 'Copy Code') { void vscode.env.clipboard.writeText(code!); }
              });
          }
        });
        const exit = await done;
        await this.refresh();
        if (token.isCancellationRequested) { return false; }
        if (exit !== 0) {
          void vscode.window.showErrorMessage('Sign-in didn’t finish. The code may have expired; try again.');
          return false;
        }
        void vscode.window.showInformationMessage(`Signed in${this.state.email ? ` as ${this.state.email}` : ''}.`);
        return true;
      },
    );
  }

  async signOut() {
    await this.izzy.run(['logout']);
    await this.refresh();
  }

  async menu() {
    const signedIn = isSignedIn(this.state.plan) && this.state.plan !== 'ci';
    const picks: (vscode.QuickPickItem & { run: () => unknown })[] = [];
    if (!signedIn && this.state.plan !== 'ci') {
      picks.push({ label: '$(sign-in) Sign In', detail: 'A free account adds six shell starters, 15 blocks and the Izzy CRM kit.', run: () => this.signIn() });
    }
    if (this.state.plan === 'free') {
      picks.push({ label: '$(star-empty) Reserve the Founding Price', detail: 'Pro: live previews, quick fixes and upgrade reviews in your IDE.', run: () => vscode.env.openExternal(vscode.Uri.parse(PRICING)) });
    }
    if (this.state.plan === 'preview') {
      picks.push({ label: '$(feedback) Send Feedback', detail: 'Tell us what worked and what didn\u2019t while Pro is in preview.', run: () => vscode.commands.executeCommand('izzy.feedback') });
    }
    picks.push({ label: '$(link-external) Open Account Page', run: () => vscode.env.openExternal(vscode.Uri.parse(ACCOUNT_PAGE)) });
    if (signedIn) { picks.push({ label: '$(sign-out) Sign Out', run: () => this.signOut() }); }
    picks.push({ label: '$(output) Show Log', run: () => vscode.commands.executeCommand('izzy.showOutput') });
    const pick = await vscode.window.showQuickPick(picks, {
      title: this.state.email ? `IzzyBlazor · ${this.state.email}` : 'IzzyBlazor account',
    });
    await pick?.run();
  }

  dispose() { this.item.dispose(); this.changed.dispose(); }
}

/**
 * A gated action is shown and explained, never hidden. Call this when the CLI exits 3 or 4,
 * or before starting a form for an item the person's tier doesn't reach.
 * Returns true if the person signed in and the caller should try again.
 */
export async function showGate(account: Account, reason: 'account' | 'pro', item?: ListItem): Promise<boolean> {
  const what = item ? item.name : 'This';
  if (reason === 'account') {
    const choice = await vscode.window.showInformationMessage(
      `${what} needs a free IzzyBlazor account.`,
      { modal: true, detail: 'Signing in is free. It adds six shell starters, 15 blocks and the Izzy CRM kit, used offline after sign-in.' },
      'Sign In',
    );
    return choice === 'Sign In' && (await account.signIn());
  }
  const choice = await vscode.window.showInformationMessage(
    `${what} is part of IzzyBlazor Pro.`,
    { modal: true, detail: 'Pro is $299 a year, or $199 a year at the founding price.' },
    'Reserve the Founding Price',
  );
  if (choice) { await vscode.env.openExternal(vscode.Uri.parse(PRICING)); }
  return false;
}

/** Maps a CLI error to the right prompt or message. Returns true when the caller should retry. */
export async function handleCliError(account: Account, e: unknown, item?: ListItem): Promise<boolean> {
  if (e instanceof CliError) {
    if (e.needsAccount) { return showGate(account, 'account', item); }
    if (e.needsPro) { return showGate(account, 'pro', item); }
    // izzy or dotnet not found, or not starting: the setup check says which and offers the fix.
    const setup = e.code === -1 || /not (installed|found)|isn\u2019t installed|PATH/i.test(e.message);
    const choice = await vscode.window.showErrorMessage(e.message, ...(setup ? ['Check Setup'] : []), 'Show Log');
    if (choice === 'Check Setup') { void vscode.commands.executeCommand('izzy.checkSetup'); }
    else if (choice) { void vscode.commands.executeCommand('izzy.showOutput'); }
    return false;
  }
  void vscode.window.showErrorMessage(String(e));
  return false;
}
