import { z } from 'zod';

/**
 * The words for a rule with no message of its own. Zod 4's own ("Too small: expected string to have >=3 characters")
 * read badly in a form, so these stay what people have seen since the first version. Set once, when shared loads.
 */
z.config({
  // No generated code: the website's content policy forbids eval, and even trying it is reported in the browser.
  jitless: true,
  customError: (issue) => {
    switch (issue.code) {
      case 'invalid_type': {
        if (issue.input === undefined) return 'Required';
        const expected = issue.expected === 'int' ? 'integer' : issue.expected;
        return `Expected ${expected}, received ${issue.expected === 'int' ? 'float' : received(issue.input)}`;
      }
      case 'invalid_value':
        if (issue.input === undefined) return 'Required';
        return typeof issue.input === 'string' ? `Invalid enum value. Expected ${options(issue.values)}, received '${issue.input}'` : `Expected ${options(issue.values)}, received ${received(issue.input)}`;
      case 'too_small':
        return size(issue.origin, issue.exact ? 'exactly' : 'at least', issue.exact ? 'exactly equal to' : issue.inclusive ? 'greater than or equal to' : 'greater than', issue.minimum);
      case 'too_big':
        return size(issue.origin, issue.exact ? 'exactly' : 'at most', issue.exact ? 'exactly' : issue.inclusive ? 'less than or equal to' : 'less than', issue.maximum);
      case 'invalid_format':
        return issue.format === 'regex' ? 'Invalid' : `Invalid ${issue.format}`;
      default:
        return undefined;
    }
  },
});

function size(origin: string, count: string, compare: string, limit: number | bigint) {
  if (origin === 'string') return `String must contain ${count} ${limit} character(s)`;
  if (origin === 'array') return `Array must contain ${count} ${limit} element(s)`;
  return `Number must be ${compare} ${limit}`;
}

const options = (values: unknown[]) => values.map((v) => (typeof v === 'string' ? `'${v}'` : String(v))).join(' | ');

function received(input: unknown) {
  if (input === null) return 'null';
  if (Array.isArray(input)) return 'array';
  return typeof input === 'number' && !Number.isFinite(input) ? (Number.isNaN(input) ? 'nan' : 'infinity') : typeof input;
}
