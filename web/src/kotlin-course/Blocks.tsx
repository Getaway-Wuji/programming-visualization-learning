import { kotlinPositions } from './positions';
import { setTeachingBlocklyLocale } from '../blocks/definitions';
import { useEffect, useRef, useState } from 'react';
import * as Blockly from 'blockly/core';
import { withoutWorkspaceAudio } from '../blocks/workspace';
import { type Response as KotlinResult } from '../engine/kotlin-protocol';

setTeachingBlocklyLocale();
const types = ['declare', 'output', 'condition', 'value'] as const;
const captions = ['声明', '输出', '判断', '表达式'];
const defaults = [
  'val s = readlnOrNull()',
  'println(s?.length ?: -1)',
  'if (s == null) println(0)',
  'println(1)',
];
types.forEach((type, i) => {
  Blockly.Blocks['kotlin_' + type] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField(captions[i])
        .appendField(new Blockly.FieldTextInput(defaults[i]), 'VALUE');
      this.setPreviousStatement(true);
      this.setNextStatement(true);
      this.setColour(i === 2 ? 214 : 165);
    },
  };
});
Blockly.Blocks.kotlin_entry = {
  init(this: Blockly.Block) {
    this.appendDummyInput().appendField('主函数 main');
    this.appendStatementInput('BODY');
    this.setDeletable(false);
    this.setColour(165);
  },
};
function kotlinToBlocks(view: Blockly.WorkspaceSvg, source: string, analysis: KotlinResult) {
  const entry = view.newBlock('kotlin_entry');
  entry.initSvg();
  entry.render();
  entry.moveBy(16, 16);
  const pos = kotlinPositions(source),
    nodes = analysis.nodeMap;
  const root = nodes.find((n) => n.kind === 'fun')!;
  const body = nodes.find((n) => n.parentId === root.id && n.kind === 'block')!;
  const original: string[] = [];
  let tail = entry.getInput('BODY')!.connection!;
  for (const n of nodes
    .filter((x) => x.parentId === body.id)
    .sort((a, b) => a.byteRange.start - b.byteRange.start)) {
    const part = source.slice(pos.get(n.byteRange.start)!.offset, pos.get(n.byteRange.end)!.offset);
    const type =
      n.kind === 'val' || n.kind === 'var'
        ? 'declare'
        : n.kind === 'if'
          ? 'condition'
          : n.kind === 'call'
            ? 'output'
            : 'value';
    const block = view.newBlock('kotlin_' + type);
    block.setFieldValue(part, 'VALUE');
    block.initSvg();
    block.render();
    tail.connect(block.previousConnection!);
    tail = block.nextConnection!;
    original.push(block.getFieldValue('VALUE'));
  }
  return () => {
    if (view.getTopBlocks(false).length !== 1) throw Error();
    const lines: string[] = [];
    for (let b = entry.getInputTargetBlock('BODY'); b; b = b.getNextBlock())
      lines.push(b.getFieldValue('VALUE'));
    if (lines.length === original.length && lines.every((line, i) => line === original[i]))
      return source;
    return 'fun main() {\n' + lines.map((line) => '    ' + line).join('\n') + '\n}\n';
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
  analysis: KotlinResult;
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
          contents: types.map((type) => ({ kind: 'block', type: 'kotlin_' + type })),
        },
        zoom: { controls: true, startScale: 0.8, maxScale: 1.3, minScale: 0.3 },
        move: { scrollbars: true, drag: true },
      }),
    );
    Blockly.Events.disable();
    try {
      workspace.current = { view, read: kotlinToBlocks(view, source, analysis) };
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
      <p>main 函数 · 拖动语句调整顺序，点积木里的代码改表达式。</p>
      <div ref={host} aria-label="Kotlin 积木画布" style={{ height: 370, position: 'relative' }} />
      <div className="kotlin-tools">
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
