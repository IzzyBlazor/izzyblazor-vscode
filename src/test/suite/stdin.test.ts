// The editor's text through --stdin when it has characters outside ASCII (hand-off item 35): izzy 0.1.0-alpha.31
// counted a "·" as two characters, so Properties put an attribute after the tag's ">". Against the real izzy.
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import { APP, extension, file as inApp, reset } from './helpers';
import { asAscii, restoreCopied } from '../../stdinText';

suite('Text with characters outside ASCII', () => {
  suiteSetup(async function () { this.timeout(300_000); await extension(); });
  setup(async () => { await reset(); fs.writeFileSync(inApp(file), page); });
  teardown(() => reset());

  const page = '@page "/stdin-test"\n<p>Café · 5 my_var</p>\n<div>\n    <Button Href="/x" StartIcon="Lucide.Pencil">Edit “deal”</Button>\n</div>\n';
  const file = 'Components/Pages/StdinTest.razor';

  test('the stand-ins keep offsets, and copied text gets its characters back', () => {
    const ascii = asAscii(page);
    assert.strictEqual(ascii.length, page.length);
    assert.strictEqual(restoreCopied('<Card>\n    <p>Caf_ _ 5 my_var</p>\n</Card>', page, ascii), '<Card>\n    <p>Café · 5 my_var</p>\n</Card>');
    assert.strictEqual(restoreCopied('Edit _deal_', page, ascii), 'Edit “deal”');
    assert.strictEqual(restoreCopied('x_y', page, ascii), 'x_y', 'izzy’s own "_" stays');
  });

  test('Set puts the attribute inside the tag, and inspect finds the tag where it is', async () => {
    const { izzy } = await extension();
    const tag = page.indexOf('<Button');
    const inspection = await izzy.inspect(file, 4, 6, page, APP);
    assert.strictEqual(inspection.start, tag);
    const cs = await izzy.set(file, 4, 6, ['--accent', 'Accent.Neutral'], page, APP);
    const ins = cs.inserts.find((i) => i.text.includes('Accent'));
    assert.ok(ins, JSON.stringify(cs));
    const after = page.slice(0, ins.offset) + ins.text + page.slice(ins.offset + ins.length);
    assert.match(after, /<Button Href="\/x" StartIcon="Lucide\.Pencil" Accent="Accent\.Neutral">Edit “deal”<\/Button>/);
  });

  test('Wrap keeps the page’s characters', async () => {
    const { izzy } = await extension();
    const cs = await izzy.json<{ inserts: { offset: number; length: number; text: string }[] }>(
      ['wrap', `${file}:2:1`, '--with', 'Card', '--stdin', '--dry-run'], { cwd: APP, input: page });
    const text = cs.inserts.map((i) => i.text).join('\n');
    assert.match(text, /<p>Café · 5 my_var<\/p>/, text);
  });
});
