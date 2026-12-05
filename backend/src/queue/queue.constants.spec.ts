import { workerConcurrency } from './queue.constants';

describe('workerConcurrency', () => {
  it('uses the default for missing, non-numeric, or fractional values', () => {
    expect(workerConcurrency(undefined)).toBe(25);
    expect(workerConcurrency('many')).toBe(25);
    expect(workerConcurrency('4.5')).toBe(25);
  });

  it('bounds configured concurrency to a safe process range', () => {
    expect(workerConcurrency('0')).toBe(1);
    expect(workerConcurrency('-10')).toBe(1);
    expect(workerConcurrency('40')).toBe(40);
    expect(workerConcurrency('1000')).toBe(100);
  });
});
