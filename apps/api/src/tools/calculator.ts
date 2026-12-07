/**
 * Small recursive-descent evaluator. It intentionally supports a fixed
 * grammar instead of using eval/Function so agent-supplied input cannot reach
 * arbitrary JavaScript.
 */

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string };

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  min: Math.min,
  max: Math.max,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  log: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  pow: Math.pow,
};

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < input.length) {
    const char = input[index]!;
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (/[0-9.]/.test(char)) {
      let end = index;
      while (end < input.length && /[0-9._]/.test(input[end]!)) end += 1;
      const raw = input.slice(index, end).replaceAll('_', '');
      if (!/^\d*\.?\d+$/.test(raw)) throw new Error(`Invalid number: ${raw}`);
      tokens.push({ type: 'number', value: Number(raw) });
      index = end;
      continue;
    }
    if (/[a-zA-Z]/.test(char)) {
      let end = index;
      while (end < input.length && /[a-zA-Z0-9_]/.test(input[end]!)) end += 1;
      tokens.push({ type: 'ident', value: input.slice(index, end).toLowerCase() });
      index = end;
      continue;
    }
    if ('+-*/%^(),'.includes(char)) {
      tokens.push({ type: 'op', value: char });
      index += 1;
      continue;
    }
    throw new Error(`Unexpected character: ${char}`);
  }
  return tokens;
}

class Parser {
  private position = 0;

  constructor(private readonly tokens: Token[]) {}

  parse(): number {
    const value = this.expression();
    if (this.position !== this.tokens.length) {
      throw new Error('Unexpected trailing input');
    }
    return value;
  }

  private peek(): Token | undefined {
    return this.tokens[this.position];
  }

  private consume(value?: string): Token {
    const token = this.tokens[this.position];
    if (!token) throw new Error('Unexpected end of expression');
    if (value !== undefined && !(token.type === 'op' && token.value === value)) {
      throw new Error(`Expected "${value}"`);
    }
    this.position += 1;
    return token;
  }

  private expression(): number {
    let value = this.term();
    while (this.peek()?.type === 'op' && ['+', '-'].includes((this.peek() as { value: string }).value)) {
      const op = (this.consume() as { value: string }).value;
      const right = this.term();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  }

  private term(): number {
    let value = this.power();
    while (this.peek()?.type === 'op' && ['*', '/', '%'].includes((this.peek() as { value: string }).value)) {
      const op = (this.consume() as { value: string }).value;
      const right = this.power();
      if (op === '*') value *= right;
      else if (op === '/') value /= right;
      else value %= right;
    }
    return value;
  }

  private power(): number {
    const base = this.unary();
    if (this.peek()?.type === 'op' && (this.peek() as { value: string }).value === '^') {
      this.consume('^');
      return Math.pow(base, this.power());
    }
    return base;
  }

  private unary(): number {
    const token = this.peek();
    if (token?.type === 'op' && (token.value === '+' || token.value === '-')) {
      const op = (this.consume() as { value: string }).value;
      const value = this.unary();
      return op === '-' ? -value : value;
    }
    return this.primary();
  }

  private primary(): number {
    const token = this.peek();
    if (!token) throw new Error('Unexpected end of expression');
    if (token.type === 'number') {
      this.consume();
      return token.value;
    }
    if (token.type === 'op' && token.value === '(') {
      this.consume('(');
      const value = this.expression();
      this.consume(')');
      return value;
    }
    if (token.type === 'ident') {
      this.consume();
      const name = token.value;
      if (this.peek()?.type === 'op' && (this.peek() as { value: string }).value === '(') {
        const fn = FUNCTIONS[name];
        if (!fn) throw new Error(`Unknown function: ${name}`);
        this.consume('(');
        const args: number[] = [];
        if (!(this.peek()?.type === 'op' && (this.peek() as { value: string }).value === ')')) {
          args.push(this.expression());
          while (this.peek()?.type === 'op' && (this.peek() as { value: string }).value === ',') {
            this.consume(',');
            args.push(this.expression());
          }
        }
        this.consume(')');
        return fn(...args);
      }
      const constant = CONSTANTS[name];
      if (constant === undefined) throw new Error(`Unknown constant: ${name}`);
      return constant;
    }
    throw new Error('Unexpected token');
  }
}

export function evaluateExpression(input: string): number {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('Expression is empty');
  if (trimmed.length > 500) throw new Error('Expression is too long');
  if ((trimmed.match(/\(/g)?.length ?? 0) > 50) throw new Error('Expression is too deeply nested');
  const value = new Parser(tokenize(trimmed)).parse();
  if (!Number.isFinite(value)) throw new Error('Expression did not produce a finite number');
  return value;
}
