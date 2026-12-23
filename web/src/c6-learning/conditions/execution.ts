import {
  acceptedC6Proof,
  acceptedC6Request,
  c6RunRequest,
  C6ExecutionClient,
} from '../../engine/c6-client';
import { c6Equal } from '../../engine/c6-player';
import type { C6Result } from '../../engine/c6-types';
import { engineBuild } from '../../generated/c6-teaching/engine-build';
import { outputsMatch, recordedOutput } from '../../practice/output-policy';
import { documentId, submissionTests, validInput, type Task } from './lesson';

export interface FixedActivity {
  id: string;
  node: string;
  start: string;
  stdin?: string;
  practice?: {
    initial: string;
    cases: readonly (readonly [string, string])[];
  };
  expected: string | null;
}

export interface Check {
  input: string;
  expected: string | null;
  actual: string;
  packet: C6Result;
  requestHash: string;
  resultHash: string;
}
export interface Attempt {
  id: string;
  documentId: string;
  checks: Check[];
  verdict: 'trial' | 'comparison' | 'passed' | 'failed';
}

// Supplementary tasks have no JUDGE2 profile. Only the production EXEC client can
// supply the frozen, schema-checked packets used here. Never issue textbook facts.
export class LessonRunner {
  private readonly engine = new C6ExecutionClient();
  private current = 0;
  private failedAmount?: number;

  invalidate() {
    this.current++;
    this.engine.invalidate();
  }

  async run(
    task: Task | FixedActivity,
    source: string,
    revision: string,
    trial: string | null,
  ): Promise<Attempt> {
    this.invalidate();
    const token = this.current,
      started = performance.now();
    const guard = () => {
      if (token !== this.current) throw Error('E_CANCELLED');
      if (performance.now() - started >= 1000) throw Error('E_DEADLINE');
    };
    const checks: Check[] = [];
    const fixed = typeof task !== 'string';
    const targets = fixed
      ? task.practice
        ? trial === null
          ? task.practice.cases.map(([input, expected]) => ({
              input,
              expected: task.expected === null ? null : expected,
            }))
          : [{ input: trial, expected: null }]
        : [{ input: task.stdin ?? '', expected: trial === null ? task.expected : null }]
      : trial === null
        ? submissionTests(task, this.failedAmount).map(([input, expected]) => ({
            input: String(input),
            expected: String(expected) + '\n',
          }))
        : [{ input: trial, expected: null }];
    if (!targets.length) throw Error('E_ACTIVITY');
    let fuel = 0,
      steps = 0,
      objects = 0,
      outputBytes = 0,
      bytes = 0;
    const attempt = {
      id: crypto.randomUUID(),
      documentId: fixed ? task.id : documentId(task),
      checks,
    };
    for (const { input, expected } of targets) {
      if (!fixed && !validInput(task, input)) throw Error('E_INPUT');
      const request = await c6RunRequest(
        source,
        fixed && (!task.practice || !input) ? input : input + '\n',
        revision,
      );
      guard();
      const packet = await this.engine.execute(request, { started });
      guard();
      const proof = acceptedC6Proof(packet);
      if (
        !('terminal' in packet) ||
        !proof ||
        proof.judge !== null ||
        proof.engineBuildSha256 !== engineBuild.wasmSha256 ||
        !c6Equal(acceptedC6Request(packet), request)
      )
        throw Error('E_PROTOCOL_INVALID');
      const actual = recordedOutput(packet.trace);
      if (trial === null) {
        fuel += packet.stats.fuelUsed;
        steps += packet.terminal.cursor;
        for (const step of packet.trace?.steps ?? [])
          for (const change of step.changes)
            if (change.op === 'record' && change.table === 'objects' && !change.before) objects++;
        const encoder = new TextEncoder();
        outputBytes += encoder.encode(actual).length;
        bytes += encoder.encode(JSON.stringify(packet)).length;
        if (
          fuel > 1000000 ||
          steps > 20000 ||
          objects > 4096 ||
          outputBytes > 16384 ||
          bytes > 16777216
        )
          throw Error('E_GROUP_LIMIT');
      }
      checks.push({
        input,
        expected,
        actual,
        packet,
        requestHash: proof.requestSha256,
        resultHash: proof.resultSha256,
      });
      const failed =
        expected !== null &&
        (packet.trace?.completeness !== 'complete' ||
          packet.terminal.status !== 'completed' ||
          packet.terminal.returnValue !== 0 ||
          (task !== 'score' &&
            (expected === '' ? actual !== '' : !outputsMatch(actual, expected))));
      guard();
      if (failed) {
        if (task === 'cash' && packet.terminal.status === 'completed')
          this.failedAmount = Number(input);
        return { ...attempt, verdict: 'failed' };
      }
    }
    return {
      ...attempt,
      verdict:
        trial !== null
          ? 'trial'
          : task === 'score' || (fixed && task.expected === null)
            ? 'comparison'
            : 'passed',
    };
  }
}
