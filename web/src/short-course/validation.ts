import { validationInternals } from '../storage/validation';
import { studioStep, type Experiment } from './catalog';
const check: typeof validationInternals.requireRule = validationInternals.requireRule;
const bytes = (s: string) => new TextEncoder().encode(s).length;
export function validateExperiment(language: string, id: string, value?: Experiment) {
  const step = studioStep(language, id);
  if (!step) {
    check(value === undefined);
    return 0;
  }
  validationInternals.row(value, ['input', 'prediction', 'help', 'result', 'failedCase']);
  check(value !== undefined);
  const { input, prediction, help, result, failedCase } = value;
  check(
    typeof input === 'string' &&
      typeof prediction === 'string' &&
      !/[\uD800-\uDFFF\r]/u.test(input + prediction) &&
      bytes(input) <= 8192 &&
      prediction.length <= 256 &&
      (!prediction || step.level === 1),
  );
  check(
    Number.isInteger(help) &&
      help >= 0 &&
      help <= 4 &&
      ['none', 'passed', 'failed', 'changed'].includes(result),
  );
  check(
    Number.isInteger(failedCase) &&
      failedCase >= 0 &&
      failedCase <= 16 &&
      (step.level === 1 ? failedCase === 0 : result !== 'failed' || failedCase > 0),
  );
  return bytes(input) + bytes(prediction);
}
