import type { C6State, C6Result } from '../../engine/c6-types';
import { c6ValueText } from '../presentation';
export function RecordRows({ state, packet }: { state: C6State; packet: C6Result }) {
  return (
    <>
      {state.objects
        .filter((o) => o.alive)
        .map((obj) => {
          const element = packet.types.find((t) => t.name === obj.typeName)?.elementType;
          const record = packet.types.find((t) => t.name === element && t.kind === 'struct');
          if (!record) return null;
          return (
            <div className="project-table" key={obj.id}>
              <table>
                <caption>{obj.name} · 当前记录</caption>
                <thead>
                  <tr>
                    <th>下标</th>
                    {record.fields.map((f) => (
                      <th key={f.name}>{f.name}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.min(obj.length, 4) }, (_, i) => (
                    <tr key={i}>
                      <th>{i}</th>
                      {record.fields.map((f) => {
                        const cell = obj.cells.find(
                          (c) => c.byteOffset === i * record.byteSize + f.byteOffset,
                        );
                        return (
                          <td key={f.name}>
                            {cell ? c6ValueText(cell.value, state.objects) : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {obj.length > 4 && <small>只显示前 4 条</small>}
            </div>
          );
        })}
    </>
  );
}
