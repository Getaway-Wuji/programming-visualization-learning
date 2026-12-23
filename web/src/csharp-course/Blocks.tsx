import { setTeachingBlocklyLocale } from '../blocks/definitions';
import { useEffect, useRef, useState } from 'react';
import * as Blockly from 'blockly/core';
import { withoutWorkspaceAudio } from '../blocks/workspace';
import { csharpPositions, type CsharpResponse } from '../engine/csharp-protocol';

setTeachingBlocklyLocale();
const types = ['declare', 'assign', 'invoke', 'if', 'ifElse', 'while', 'block'] as const;
const captions = ['声明', '赋值', '调用', '如果', '如果 / 否则', '当条件成立', '语句组'];
const defaults = [
  'int n = 2;',
  'n = n + 1;',
  'Console.WriteLine(n);',
  'n > 0',
  'n > 0',
  'n > 0',
  '',
];
for (const [i, type] of types.entries()) {
  Blockly.Blocks['cs_' + type] = {
    init(this: Blockly.Block) {
      const label = this.appendDummyInput().appendField(captions[i]);
      if (type !== 'block') label.appendField(new Blockly.FieldTextInput(defaults[i]), 'VALUE');
      if (i >= 3) this.appendStatementInput('BODY');
      if (type === 'ifElse') this.appendStatementInput('ELSE').appendField('否则');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(i < 3 ? 166 : 213);
    },
  };
}
Blockly.Blocks.cs_entry = {
  init(this: Blockly.Block) {
    this.appendDummyInput().appendField('程序入口');
    this.appendStatementInput('BODY');
    this.setDeletable(false);
    this.setColour(166);
  },
};
function makeBlocks(view: Blockly.WorkspaceSvg, source: string, analysis: CsharpResponse) {
  const nodes = analysis.nodeMap,
    offsets = csharpPositions(source);
  const text = (index: number) => offsets.get(index)!.offset;
  const children = (id: number) => nodes.filter((n) => n.parentId === id);
  const root = nodes.find((n) => n.kind === 'block')!;
  const main = analysis.edit!.entry === 'Main';
  const start = text(root.byteRange.start) + (main ? 1 : 0),
    end = text(root.byteRange.end) - (main ? 1 : 0);
  function create(type: string) {
    const block = view.newBlock('cs_' + type);
    block.initSvg();
    return block;
  }
  const entry = create('entry');
  entry.moveBy(18, 18);
  const fields = new Map<string, { from: number; to: number }>();
  function bind(block: Blockly.Block, range: typeof root.byteRange) {
    const from = text(range.start),
      to = text(range.end);
    fields.set(block.id, { from, to });
    block.setFieldValue(source.slice(from, to), 'VALUE');
  }
  function append(parent: Blockly.Block, name: string, id: number) {
    let conn = parent.getInput(name)!.connection!;
    for (const node of children(id)) {
      const nested = children(node.id);
      const type = node.kind === 'if' && nested.length === 3 ? 'ifElse' : node.kind;
      const b = create(type);
      if (type === 'block') append(b, 'BODY', node.id);
      else if (type === 'if' || type === 'ifElse' || type === 'while') {
        const range = nested[0].byteRange;
        bind(b, range);
        append(b, 'BODY', nested[1].id);
        if (nested[2]) append(b, 'ELSE', nested[2].id);
      } else bind(b, node.byteRange);
      conn.connect(b.previousConnection!);
      conn = b.nextConnection!;
    }
  }
  append(entry, 'BODY', root.id);
  view.render();
  function print(parent: Blockly.Block, name: string): string {
    const lines = [];
    for (let b = parent.getInputTargetBlock(name); b; b = b.getNextBlock()) {
      const v = String(b.getFieldValue('VALUE'));
      if (b.getInput('BODY')) {
        const head =
          b.type === 'cs_block' ? '' : (b.type === 'cs_while' ? 'while' : 'if') + ' (' + v + ') ';
        lines.push(
          head +
            '{\n' +
            print(b, 'BODY') +
            '\n}' +
            (b.getInput('ELSE') ? ' else {\n' + print(b, 'ELSE') + '\n}' : ''),
        );
      } else lines.push(v);
    }
    return lines.join('\n');
  }
  // For field-only edits splice just the changed spans, retaining comments and indentation.
  const shape = () =>
    JSON.stringify(
      view
        .getAllBlocks(false)
        .map((b) => [
          b.id,
          b.getNextBlock()?.id,
          b.getInputTargetBlock('BODY')?.id,
          b.getInputTargetBlock('ELSE')?.id,
        ]),
    );
  const initialShape = shape();
  const original = print(entry, 'BODY');
  return () => {
    if (view.getTopBlocks(false).length !== 1) throw Error('请把所有积木接到入口。');
    if (shape() === initialShape) {
      let code = source;
      for (const [id, { from, to }] of [...fields].sort((a, b) => b[1].from - a[1].from)) {
        code = code.slice(0, from) + view.getBlockById(id)!.getFieldValue('VALUE') + code.slice(to);
      }
      return code;
    }
    const body = print(entry, 'BODY');
    return body === original ? source : source.slice(0, start) + body + source.slice(end);
  };
}
export default function Blocks({
  source,
  analysis,
  apply,
  dirty,
  close,
  busy,
}: {
  source: string;
  analysis: CsharpResponse;
  apply: (code: string) => Promise<void>;
  dirty: (dirty: boolean) => void;
  close: () => void;
  busy: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const workspace = useRef<{ view: Blockly.WorkspaceSvg; read: () => string } | null>(null);
  const [message, show] = useState('');
  useEffect(() => {
    const view = withoutWorkspaceAudio(() =>
      Blockly.inject(host.current!, {
        sounds: false,
        media: import.meta.env.BASE_URL + 'blockly/13.4.0/media/',
        trashcan: true,
        toolbox: {
          kind: 'flyoutToolbox',
          contents: types.map((type) => ({ kind: 'block', type: 'cs_' + type })),
        },
        zoom: { controls: true, startScale: 0.8, maxScale: 1.3, minScale: 0.3 },
        move: { scrollbars: true, drag: true },
      }),
    );
    Blockly.Events.disable();
    try {
      workspace.current = { view, read: makeBlocks(view, source, analysis) };
    } finally {
      Blockly.Events.enable();
    }
    view.addChangeListener((e) => {
      if (!e.isUiEvent && e.type !== Blockly.Events.FINISHED_LOADING) dirty(true);
    });
    const observer = new ResizeObserver(() => Blockly.svgResize(view));
    observer.observe(host.current!);
    return () => {
      observer.disconnect();
      view.dispose();
      workspace.current = null;
    };
  }, [source, analysis, dirty]);
  return (
    <section>
      <p>
        {analysis.edit?.entry === 'Main' ? 'Main 方法' : '顶层语句'} ·
        拖动语句调整顺序，点积木里的代码改表达式。
      </p>
      <div ref={host} aria-label="C# 积木画布" style={{ height: 370, position: 'relative' }} />
      <div className="cs-tools">
        <button
          className="button button-primary"
          disabled={busy}
          onClick={() => {
            try {
              void apply(workspace.current!.read());
            } catch {
              show('请把所有积木接到入口。');
            }
          }}
        >
          应用积木到代码
        </button>
        <button className="text-link" onClick={() => workspace.current?.view.undo(false)}>
          撤销
        </button>
        <button className="text-link" onClick={() => workspace.current?.view.undo(true)}>
          重做
        </button>
        <button className="text-link" onClick={close}>
          保留原代码
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
